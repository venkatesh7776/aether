import * as THREE from 'three';
import { CLOUDS } from '../config/aether.js';

// Volumetric cumulus deck, raymarched in screen space at reduced resolution.
//
//   1. At load, two tileable 3D noise volumes are rendered on the GPU (one layer per draw):
//        shape  (128³): R = Perlin-Worley, G/B/A = Worley fBm at 3 frequencies
//        detail  (32³): R/G/B = Worley fBm used to erode the edges
//   2. Each frame a full-screen pass marches the camera ray through the slab
//      [CLOUDS.base, CLOUDS.top], stopping at the scene depth, with a few light samples
//      toward the sun (Beer–Lambert + powder, dual-lobe Henyey-Greenstein phase).
//   3. The result (premultiplied colour + transmittance) is composited over the scene before
//      bloom and tone mapping.
//
// All buildings stay below the cloud base (Burj Khalifa spire 828 m < base 980 m).

const NOISE_VS = /* glsl */`
out vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

const NOISE_COMMON = /* glsl */`
precision highp float;
in vec2 vUv;
uniform float uLayer;
uniform float uSize;
out vec4 outColor;

vec3 hash33(vec3 p) {
  p = fract(p * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yxz + 33.33);
  return fract((p.xxy + p.yxx) * p.zyx);
}
// Tileable Worley: distance to the nearest feature point, period = freq cells.
float worley(vec3 p, float freq) {
  vec3 id = floor(p * freq);
  vec3 f = fract(p * freq);
  float d = 1.0;
  for (int x = -1; x <= 1; x++)
  for (int y = -1; y <= 1; y++)
  for (int z = -1; z <= 1; z++) {
    vec3 o = vec3(x, y, z);
    vec3 cell = mod(id + o, vec3(freq));
    vec3 h = hash33(cell * 17.13 + 3.7) + o;
    vec3 r = h - f;
    d = min(d, dot(r, r));
  }
  return 1.0 - sqrt(d);
}
float worleyFbm(vec3 p, float freq) {
  return worley(p, freq) * 0.625 + worley(p, freq * 2.0) * 0.25 + worley(p, freq * 4.0) * 0.125;
}
// Tileable gradient noise.
vec3 grad(vec3 cell, float period) {
  return normalize(hash33(mod(cell, vec3(period)) * 7.31 + 1.3) * 2.0 - 1.0);
}
float perlin(vec3 p, float period) {
  vec3 i = floor(p), f = fract(p);
  vec3 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  float n000 = dot(grad(i, period), f);
  float n100 = dot(grad(i + vec3(1,0,0), period), f - vec3(1,0,0));
  float n010 = dot(grad(i + vec3(0,1,0), period), f - vec3(0,1,0));
  float n110 = dot(grad(i + vec3(1,1,0), period), f - vec3(1,1,0));
  float n001 = dot(grad(i + vec3(0,0,1), period), f - vec3(0,0,1));
  float n101 = dot(grad(i + vec3(1,0,1), period), f - vec3(1,0,1));
  float n011 = dot(grad(i + vec3(0,1,1), period), f - vec3(0,1,1));
  float n111 = dot(grad(i + vec3(1,1,1), period), f - vec3(1,1,1));
  return mix(mix(mix(n000, n100, u.x), mix(n010, n110, u.x), u.y),
             mix(mix(n001, n101, u.x), mix(n011, n111, u.x), u.y), u.z);
}
float perlinFbm(vec3 p, float freq) {
  float s = 0.0, a = 0.5, f = freq;
  for (int i = 0; i < 5; i++) { s += a * perlin(p * f, f); a *= 0.5; f *= 2.0; }
  return s * 0.5 + 0.5;
}
float remap(float v, float a, float b, float c, float d) { return c + (v - a) / (b - a) * (d - c); }
vec3 voxel() { return vec3(vUv, (uLayer + 0.5) / uSize); }
`;

const SHAPE_FS = NOISE_COMMON + /* glsl */`
void main() {
  vec3 p = voxel();
  float pf = perlinFbm(p, 4.0);
  float w = worleyFbm(p, 4.0);
  float pw = remap(pf, 0.0, 1.0, w, 1.0);         // Perlin-Worley: billowy, connected
  outColor = vec4(clamp(pw, 0.0, 1.0), worleyFbm(p, 4.0), worleyFbm(p, 8.0), worleyFbm(p, 16.0));
}`;

const DETAIL_FS = NOISE_COMMON + /* glsl */`
void main() {
  vec3 p = voxel();
  outColor = vec4(worleyFbm(p, 2.0), worleyFbm(p, 4.0), worleyFbm(p, 8.0), 1.0);
}`;

function bakeVolume(renderer, size, fragmentShader) {
  const rt = new THREE.WebGL3DRenderTarget(size, size, size, { type: THREE.UnsignedByteType, depthBuffer: false });
  const tex = rt.texture;
  tex.format = THREE.RGBAFormat;
  tex.wrapS = tex.wrapT = tex.wrapR = THREE.RepeatWrapping;
  tex.minFilter = tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  const mat = new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: NOISE_VS.replace('out vec2 vUv;', 'in vec3 position;\nin vec2 uv;\nout vec2 vUv;'),
    fragmentShader,
    uniforms: { uLayer: { value: 0 }, uSize: { value: size } },
    depthTest: false,
    depthWrite: false,
  });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
  const cam = new THREE.Camera();
  const prev = renderer.getRenderTarget();
  for (let layer = 0; layer < size; layer++) {
    mat.uniforms.uLayer.value = layer;
    renderer.setRenderTarget(rt, layer);
    renderer.render(quad, cam);
  }
  renderer.setRenderTarget(prev);
  mat.dispose();
  quad.geometry.dispose();
  return rt;
}

const MARCH_FS = /* glsl */`
precision highp float;
precision highp sampler3D;
varying vec2 vUv;
uniform sampler2D tDepth;
uniform sampler3D tShape;
uniform sampler3D tDetail;
uniform mat4 uInvProj;
uniform mat4 uCamWorld;
uniform vec3 uCamPos;
uniform float uNear, uFar;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uSkyTop, uSkyBottom;
uniform vec3 uFogColor;
uniform float uFogDensity;
uniform float uBase, uTop, uExtent;
uniform vec2 uCenter;
uniform float uCoverage, uDensity;
uniform vec4 uBoost;            // (x, z, radius, amount): denser deck under the hero shot
uniform vec3 uWindOffset;
uniform float uSteps, uLightSteps;
uniform vec2 uResolution;
uniform float uFrame;

float remap(float v, float a, float b, float c, float d) { return c + (v - a) / (b - a) * (d - c); }
float linearDepth(float d) {
  // perspective depth [0,1] → distance along -Z (view space)
  float z = d * 2.0 - 1.0;
  return (2.0 * uNear * uFar) / (uFar + uNear - z * (uFar - uNear));
}
float hgPhase(float c, float g) { float g2 = g * g; return (1.0 - g2) / (4.0 * 3.14159265 * pow(1.0 + g2 - 2.0 * g * c, 1.5)); }

// Large-scale coverage: patches of cloud with clear gaps (so the city shows through when descending).
float weather(vec2 xz) {
  vec3 p = vec3(xz / 26000.0, 0.37);
  float a = texture(tShape, p).g;
  float b = texture(tShape, vec3(xz / 9000.0, 0.71)).r;
  vec2 bd = (xz - uBoost.xy) / uBoost.z;
  float cov = uCoverage + uBoost.w * exp(-dot(bd, bd));
  return clamp(remap(a * 0.65 + b * 0.35, 1.0 - cov, 1.0, 0.0, 1.0), 0.0, 1.0);
}

float density(vec3 p, bool cheap) {
  // Cloud height follows the weather map: dense cells tower, thin ones stay low, so even a
  // near-solid deck has domes and valleys instead of a flat lid.
  float w = weather((p + uWindOffset).xz);
  if (w <= 0.0) return 0.0;
  float localTop = (uTop - uBase) * (0.38 + 0.62 * w);
  float h = (p.y - uBase) / localTop;
  if (h >= 1.0 || h <= 0.0) return 0.0;
  // Cumulus vertical profile: flat-ish base, rounded tops.
  float profile = smoothstep(0.0, 0.06, h) * smoothstep(1.0, 0.62, h) * (0.75 + 0.25 * smoothstep(0.0, 0.3, h));
  vec3 q = p + uWindOffset + vec3(0.0, 0.0, h * 220.0);   // slight shear with height
  vec4 s = texture(tShape, q / 2900.0);
  float fbm = s.g * 0.625 + s.b * 0.25 + s.a * 0.125;
  float base = remap(s.r, -(1.0 - fbm), 1.0, 0.0, 1.0);
  base = remap(base * profile, 1.0 - w * (0.75 + 0.25 * (1.0 - h)), 1.0, 0.0, 1.0);
  if (base <= 0.0) return 0.0;
  if (!cheap) {
    vec3 d = texture(tDetail, q / 340.0).rgb;
    float dfbm = d.r * 0.625 + d.g * 0.25 + d.b * 0.125;
    // Wispy at the base, billowy (inverted) toward the tops.
    float mod = mix(dfbm, 1.0 - dfbm, clamp(h * 5.0, 0.0, 1.0));
    base = remap(base, mod * 0.42, 1.0, 0.0, 1.0);
  }
  // Fade out toward the edge of the cloud field.
  vec2 rel = p.xz - uCenter;
  float edge = 1.0 - smoothstep(uExtent * 0.7, uExtent, max(abs(rel.x), abs(rel.y)));
  return max(base, 0.0) * uDensity * edge;
}

float ign(vec2 px) { return fract(52.9829189 * fract(dot(px, vec2(0.06711056, 0.00583715)))); }

void main() {
  vec4 ndc = vec4(vUv * 2.0 - 1.0, 1.0, 1.0);
  vec4 view = uInvProj * ndc;
  vec3 vdir = normalize(view.xyz / view.w);
  vec3 dir = normalize((uCamWorld * vec4(vdir, 0.0)).xyz);

  float sceneZ = linearDepth(texture2D(tDepth, vUv).r);
  float sceneDist = sceneZ / max(-vdir.z, 1e-4);
  if (texture2D(tDepth, vUv).r >= 0.99999) sceneDist = 1e9;

  // Ray / slab intersection.
  float t0, t1;
  if (abs(dir.y) < 1e-5) {
    if (uCamPos.y < uBase || uCamPos.y > uTop) { gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0); return; }
    t0 = 0.0; t1 = 60000.0;
  } else {
    float ta = (uBase - uCamPos.y) / dir.y;
    float tb = (uTop - uCamPos.y) / dir.y;
    t0 = max(min(ta, tb), 0.0);
    t1 = max(ta, tb);
  }
  t1 = min(t1, min(sceneDist, 60000.0));
  if (t1 <= t0) { gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0); return; }

  // Distance-adaptive steps: fine near the camera (crisp edges on close clouds), coarse far away.
  // uSteps sets the budget; the step grows with distance from the camera.
  float span = t1 - t0;
  float k = 0.9 / uSteps;                              // step ≈ k · distance
  float minStep = max(6.0, span / (uSteps * 6.0));
  float jitter = ign(gl_FragCoord.xy + uFrame * 5.588238);
  float t = t0 + minStep * jitter;
  float cosT = dot(dir, uSunDir);

  vec3 col = vec3(0.0);
  float T = 1.0;
  float depthAcc = 0.0, wAcc = 0.0;
  for (float i = 0.0; i < 220.0; i++) {
    if (t >= t1 || T < 0.012) break;
    float dt = clamp(t * k, minStep, 320.0);
    vec3 p = uCamPos + dir * (t + dt * 0.5);
    // Thin the cloud right around the camera: flying through the deck, nothing sits between the
    // camera and the aircraft (~10-20 m away), so it stays crisp while the cloud streams past.
    float d = density(p, false) * smoothstep(26.0, 110.0, t);
    if (d > 0.0) {
      // Light march toward the sun.
      float od = 0.0;
      float ls = 45.0;
      vec3 lp = p;
      for (float j = 0.0; j < 8.0; j++) {
        if (j >= uLightSteps) break;
        lp += uSunDir * ls;
        od += density(lp, true) * ls;
        ls *= 1.7;
      }
      // Multiple scattering: three octaves with decreasing extinction and phase eccentricity
      // keep thick cloud interiors luminous and give the sunlit tops their silver lining.
      vec3 sunL = vec3(0.0);
      float a = 1.0, b = 1.0, c = 1.0;
      for (int o = 0; o < 3; o++) {
        float ph = mix(hgPhase(cosT, 0.7 * c), hgPhase(cosT, -0.2 * c), 0.35) * 4.0 * 3.14159265;
        sunL += a * exp(-od * b) * ph;
        a *= 0.5; b *= 0.45; c *= 0.5;
      }
      float powder = 1.0 - exp(-od * 2.2);
      sunL *= uSunColor * mix(1.0, 0.35 + powder * 1.3, 0.45);
      float h = clamp((p.y - uBase) / (uTop - uBase), 0.0, 1.0);
      // Ambient: blue-grey undersides (lit by the ground/sea), bright sky-lit tops.
      vec3 ambient = mix(vec3(0.5, 0.53, 0.58) * 0.85, uSkyTop * 1.3, smoothstep(0.0, 0.85, h));
      vec3 S = (sunL + ambient) * d;
      float Ts = exp(-d * dt);
      col += T * (S - S * Ts) / max(d, 1e-5);
      depthAcc += t * T * (1.0 - Ts);
      wAcc += T * (1.0 - Ts);
      T *= Ts;
    }
    t += dt;
  }
  // Aerial perspective on the clouds themselves.
  float cloudDist = wAcc > 0.0 ? depthAcc / wAcc : t1;
  float fog = 1.0 - exp(-pow(uFogDensity * cloudDist, 2.0));
  col = mix(col, uFogColor * (1.0 - T), fog);
  // Distant clouds dissolve into the sky instead of ending where the march runs out of steps.
  float keep = 1.0 - smoothstep(11000.0, 19000.0, cloudDist);
  col *= keep;
  T = mix(1.0, T, keep);
  gl_FragColor = vec4(col, T);
}`;

const FULL_VS = /* glsl */`
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

export class CloudEnvironment {
  constructor(renderer) {
    this.renderer = renderer;
    this.enabled = true;
    this.time = 0;
    this.frame = 0;
    this.drift = new THREE.Vector3();          // extra offset (the hero streams clouds past the aircraft)
    const t0 = performance.now();
    this.shape = bakeVolume(renderer, 128, SHAPE_FS);
    this.detail = bakeVolume(renderer, 64, DETAIL_FS);
    this.bakeMs = performance.now() - t0;

    this.material = new THREE.ShaderMaterial({
      vertexShader: FULL_VS,
      fragmentShader: MARCH_FS,
      uniforms: {
        tDepth: { value: null },
        tShape: { value: this.shape.texture },
        tDetail: { value: this.detail.texture },
        uInvProj: { value: new THREE.Matrix4() },
        uCamWorld: { value: new THREE.Matrix4() },
        uCamPos: { value: new THREE.Vector3() },
        uNear: { value: 1 }, uFar: { value: 1000 },
        uSunDir: { value: new THREE.Vector3(0, 1, 0) },
        uSunColor: { value: new THREE.Color(1.0, 0.86, 0.7).multiplyScalar(3.2) },
        uSkyTop: { value: new THREE.Color(0.42, 0.58, 0.82) },
        uSkyBottom: { value: new THREE.Color(0.72, 0.66, 0.6) },
        uFogColor: { value: new THREE.Color() },
        uFogDensity: { value: 0 },
        uCenter: { value: new THREE.Vector2(2000, -14000) },
        uBase: { value: CLOUDS.base }, uTop: { value: CLOUDS.top }, uExtent: { value: CLOUDS.extent },
        uCoverage: { value: CLOUDS.coverage }, uDensity: { value: CLOUDS.density },
        uBoost: { value: new THREE.Vector4(4000, -20000, 9000, 0.3) },
        uWindOffset: { value: new THREE.Vector3() },
        uSteps: { value: 48 }, uLightSteps: { value: 5 },
        uResolution: { value: new THREE.Vector2() },
        uFrame: { value: 0 },
      },
      depthTest: false,
      depthWrite: false,
    });
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.material);
    this.quad.frustumCulled = false;
    this.quadCam = new THREE.Camera();
    this.target = null;
  }

  setQuality(q) {
    this.scale = q.cloudScale;
    this.material.uniforms.uSteps.value = q.cloudSteps;
    this.material.uniforms.uLightSteps.value = q.lightSteps;
  }

  setSize(w, h) {
    const W = Math.max(1, Math.round(w * this.scale)), H = Math.max(1, Math.round(h * this.scale));
    if (!this.target) {
      this.target = new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, depthBuffer: false });
      this.target.texture.minFilter = this.target.texture.magFilter = THREE.LinearFilter;
    } else this.target.setSize(W, H);
    this.material.uniforms.uResolution.value.set(W, H);
  }

  /** Is any part of the deck possibly on screen? (cheap skip when looking down from far below) */
  visibleFrom(camera) {
    return this.enabled && camera.position.y > -100;
  }

  update(dt) {
    this.time += dt;
    this.frame = (this.frame + 1) % 64;
    const w = CLOUDS.wind;
    this.material.uniforms.uWindOffset.value.set(w[0] * this.time, 0, w[2] * this.time).add(this.drift);
    this.material.uniforms.uFrame.value = this.frame;
  }

  /** Raymarch into this.target. depthTexture: the scene's resolved depth. */
  render(camera, depthTexture, env) {
    const u = this.material.uniforms;
    u.tDepth.value = depthTexture;
    u.uInvProj.value.copy(camera.projectionMatrixInverse);
    u.uCamWorld.value.copy(camera.matrixWorld);
    u.uCamPos.value.copy(camera.position);
    u.uNear.value = camera.near;
    u.uFar.value = camera.far;
    u.uSunDir.value.copy(env.sunDir);
    u.uFogColor.value.copy(env.fogColor);
    u.uFogDensity.value = env.fogDensity;
    const r = this.renderer;
    const prev = r.getRenderTarget();
    r.setRenderTarget(this.target);
    r.render(this.quad, this.quadCam);
    r.setRenderTarget(prev);
    return this.target.texture;
  }

  dispose() {
    this.shape.dispose();
    this.detail.dispose();
    this.target?.dispose();
    this.material.dispose();
    this.quad.geometry.dispose();
  }
}
