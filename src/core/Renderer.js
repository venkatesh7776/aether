import * as THREE from 'three';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RENDER } from '../config/aether.js';

// Frame pipeline (HDR, linear until the output pass):
//   scene  → sceneRT (MSAA, half float, depth texture)
//   clouds → cloud RT at reduced resolution, marched against the scene depth
//   composite (scene · transmittance + cloud) → postRT
//   bloom (in place) → output pass (ACES-style neutral tone map + sRGB) → screen

const COMPOSITE_FS = /* glsl */`
uniform sampler2D tScene;
uniform sampler2D tCloud;
uniform sampler2D tDepth;
uniform vec2 uCloudSize;
uniform float uNear, uFar;
uniform float uCloudOn;
uniform vec2 uTexel;
uniform float uSharpen;
varying vec2 vUv;
float lin(float d) { float z = d * 2.0 - 1.0; return 2.0 * uNear * uFar / (uFar + uNear - z * (uFar - uNear)); }
void main() {
  vec4 s = texture2D(tScene, vUv);
  // Light contrast-adaptive sharpening of the scene (restores crispness lost to MSAA resolve
  // and the soft upsampled clouds); clamped to the local range, so no halos.
  vec3 cN = texture2D(tScene, vUv + vec2(0.0, uTexel.y)).rgb, cS = texture2D(tScene, vUv - vec2(0.0, uTexel.y)).rgb;
  vec3 cE = texture2D(tScene, vUv + vec2(uTexel.x, 0.0)).rgb, cW = texture2D(tScene, vUv - vec2(uTexel.x, 0.0)).rgb;
  vec3 mn = min(s.rgb, min(min(cN, cS), min(cE, cW))), mx = max(s.rgb, max(max(cN, cS), max(cE, cW)));
  s.rgb = clamp(s.rgb + uSharpen * (4.0 * s.rgb - cN - cS - cE - cW), mn, mx);
  if (uCloudOn < 0.5) { gl_FragColor = s; return; }
  // Depth-aware upsampling of the reduced-resolution clouds: low-res texels whose scene depth
  // differs from this pixel's (e.g. sky behind the aircraft's edge) are ignored, so silhouettes
  // stay crisp instead of picking up a soft cloud halo.
  float dHi = lin(texture2D(tDepth, vUv).r);
  vec2 px = vUv * uCloudSize - 0.5;
  vec2 f = fract(px);
  vec2 base = (floor(px) + 0.5) / uCloudSize;
  vec4 acc = vec4(0.0);
  float wsum = 0.0, best = 1e9;
  vec4 nearest = vec4(0.0, 0.0, 0.0, 1.0);
  for (int j = 0; j < 2; j++) for (int i = 0; i < 2; i++) {
    vec2 uv = base + vec2(float(i), float(j)) / uCloudSize;
    float dLo = lin(texture2D(tDepth, uv).r);
    float bil = (i == 0 ? 1.0 - f.x : f.x) * (j == 0 ? 1.0 - f.y : f.y);
    float diff = abs(dLo - dHi) / max(dHi, 1.0);
    float w = bil * exp(-diff * 40.0) + 1e-5 * bil;
    vec4 c = texture2D(tCloud, uv);
    acc += c * w; wsum += w;
    if (diff < best) { best = diff; nearest = c; }
  }
  vec4 c = best > 0.08 && wsum < 0.05 ? nearest : acc / wsum;
  gl_FragColor = vec4(s.rgb * c.a + c.rgb, 1.0);
}`;
const FULL_VS = /* glsl */`
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

export class AetherRenderer {
  constructor(container) {
    const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance', stencil: false });
    renderer.setSize(container.clientWidth, container.clientHeight);
    renderer.toneMapping = THREE.NeutralToneMapping;
    renderer.toneMappingExposure = RENDER.exposure;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.info.autoReset = false;
    container.appendChild(renderer.domElement);
    this.renderer = renderer;
    this.container = container;
    this.clouds = null;

    this.composite = new THREE.ShaderMaterial({
      vertexShader: FULL_VS,
      fragmentShader: COMPOSITE_FS,
      uniforms: { tScene: { value: null }, tCloud: { value: null }, tDepth: { value: null }, uCloudSize: { value: new THREE.Vector2(1, 1) }, uNear: { value: 1 }, uFar: { value: 30000 }, uCloudOn: { value: 0 }, uTexel: { value: new THREE.Vector2() }, uSharpen: { value: 0.22 } },
      depthTest: false,
      depthWrite: false,
    });
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.composite);
    this.quad.frustumCulled = false;
    this.quadCam = new THREE.Camera();
    this.output = new OutputPass();
    this.output.renderToScreen = true;
    this.bloom = null;
    this.sceneRT = null;
    this.postRT = null;
  }

  get size() {
    return { w: this.container.clientWidth, h: this.container.clientHeight };
  }

  setQuality(name) {
    const q = RENDER.qualities[name];
    this.quality = name;
    this.q = q;
    const r = this.renderer;
    r.setPixelRatio(Math.min(window.devicePixelRatio, q.pixelRatio));
    this.clouds?.setQuality(q);
    this._buildTargets();
  }

  _buildTargets() {
    const { w, h } = this.size;
    const pr = this.renderer.getPixelRatio();
    const W = Math.round(w * pr), H = Math.round(h * pr);
    this.sceneRT?.dispose();
    this.postRT?.dispose();
    const depthTexture = new THREE.DepthTexture(W, H);
    depthTexture.type = THREE.FloatType;
    this.sceneRT = new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, samples: this.q.msaa, depthTexture });
    this.postRT = new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, depthBuffer: false });
    // One bloom pass for the page's life, resized in place: rebuilding it would recompile its
    // shaders (a visible stall) on every quality change or window resize.
    if (this.q.bloom && !this.bloom) this.bloom = new UnrealBloomPass(new THREE.Vector2(W, H), 0.12, 0.4, 2.6);
    else this.bloom?.setSize(W, H);
    this.output.setSize(W, H);
    this.clouds?.setSize(W, H);
  }

  attachClouds(clouds) {
    this.clouds = clouds;
    clouds.setQuality(this.q);
    clouds.setSize(this.sceneRT.width, this.sceneRT.height);
  }

  resize(camera) {
    const { w, h } = this.size;
    this.renderer.setSize(w, h);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    this._buildTargets();
  }

  render(scene, camera, env, dt) {
    const r = this.renderer;
    r.info.reset();
    r.setRenderTarget(this.sceneRT);
    r.render(scene, camera);

    const cloudsOn = !!(this.clouds && this.clouds.visibleFrom(camera) && env.cloudsVisible);
    if (cloudsOn) {
      this.clouds.update(dt);
      const ct = this.clouds.render(camera, this.sceneRT.depthTexture, env);
      const u = this.composite.uniforms;
      u.tCloud.value = ct;
      u.tDepth.value = this.sceneRT.depthTexture;
      u.uCloudSize.value.set(ct.image.width, ct.image.height);
      u.uNear.value = camera.near; u.uFar.value = camera.far;
    }
    this.composite.uniforms.uCloudOn.value = cloudsOn ? 1 : 0;
    this.composite.uniforms.tScene.value = this.sceneRT.texture;
    this.composite.uniforms.uTexel.value.set(1 / this.sceneRT.width, 1 / this.sceneRT.height);
    r.setRenderTarget(this.postRT);
    r.render(this.quad, this.quadCam);

    if (this.bloom && this.q.bloom) this.bloom.render(r, null, this.postRT, dt, false);
    r.setRenderTarget(null);
    this.output.render(r, null, this.postRT);
  }

  dispose() {
    this.sceneRT?.dispose();
    this.postRT?.dispose();
    this.bloom?.dispose();
    this.output.dispose();
    this.composite.dispose();
    this.renderer.dispose();
  }
}
