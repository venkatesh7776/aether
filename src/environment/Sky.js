import * as THREE from 'three';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { RENDER } from '../config/aether.js';

// Golden-hour sky and sun. The HDRI (a real late-afternoon sky photo) provides the background
// and image-based lighting; it is rotated so its sun sits at RENDER.sunAzimuth, and the
// directional (shadow-casting) sun is placed exactly on the photographed sun so shadows and
// reflections agree.

export class Sky {
  constructor(scene) {
    this.scene = scene;
    this.sunDir = new THREE.Vector3(Math.cos(RENDER.sunAzimuth), Math.sin(RENDER.sunElevation), Math.sin(RENDER.sunAzimuth)).normalize();
    this.fogColor = new THREE.Color(RENDER.fog.color);
    this.fogDensity = RENDER.fog.density;

    const sun = new THREE.DirectionalLight(RENDER.sunColor, RENDER.sunIntensity);
    sun.castShadow = true;
    sun.shadow.bias = -0.0003;
    sun.shadow.normalBias = 0.03;
    sun.shadow.radius = 3;
    scene.add(sun, sun.target);
    this.sun = sun;
    this.setShadowExtent(40);

    this.hemi = new THREE.HemisphereLight(0xcfdcec, 0x9c8366, 0.35);
    scene.add(this.hemi);
    scene.background = new THREE.Color(0xc9d6e2);
    scene.fog = new THREE.FogExp2(this.fogColor, this.fogDensity);
  }

  async load() {
    let hdr;
    try {
      hdr = await new HDRLoader().loadAsync(RENDER.hdri);
    } catch (e) {
      console.warn('[S4] golden-hour HDRI failed, using fallback sky', e);
      hdr = await new HDRLoader().loadAsync(RENDER.hdriFallback);
    }
    hdr.mapping = THREE.EquirectangularReflectionMapping;
    const { dir, horizon } = analyseHdr(hdr);
    const rotY = -RENDER.sunAzimuth + Math.atan2(dir.z, dir.x);   // rotate photo sun → configured azimuth
    const rot = new THREE.Euler(0, rotY, 0);
    const s = this.scene;
    s.environment = hdr;
    // The photo was taken on the ground, so its horizon is a grey tree line, which reads as a
    // dull band from cruise altitude. The visible sky is a gradient instead, calibrated to the
    // photo's brightness; the photo still lights and reflects.
    const L = 0.2126 * horizon.r + 0.7152 * horizon.g + 0.0722 * horizon.b;
    this.skyHorizon = new THREE.Color(0.78, 0.85, 0.93).multiplyScalar(L * 1.0);
    this.skyZenith = new THREE.Color(0.1, 0.3, 0.74).multiplyScalar(L * 0.95);
    s.background = null;
    this.dome = skyDome(this.skyZenith, this.skyHorizon, () => this.sunDir);
    s.add(this.dome);
    s.backgroundRotation.copy(rot);
    s.environmentRotation.copy(rot);
    s.backgroundIntensity = RENDER.backgroundIntensity;
    s.environmentIntensity = RENDER.envIntensity;
    this.sunDir.copy(dir).applyEuler(rot).normalize();
    // Warm haze: the photo's horizon colour, nudged toward desert dust.
    this.fogColor.copy(this.skyHorizon);       // haze = the sky's horizon colour: ground melts into the sky
    s.fog.color.copy(this.fogColor);
    this.hemi.intensity = 0.12;
    this.texture = hdr;
    return { sunElevationDeg: THREE.MathUtils.radToDeg(Math.asin(this.sunDir.y)) };
  }

  setShadowExtent(S, far = 2000) {
    Object.assign(this.sun.shadow.camera, { left: -S, right: S, top: S, bottom: -S, near: 1, far });
    this.sun.shadow.camera.updateProjectionMatrix();
    this.shadowExtent = S;
  }

  setShadowMapSize(sz) {
    if (this.sun.shadow.mapSize.x === sz) return;
    this.sun.shadow.mapSize.set(sz, sz);
    this.sun.shadow.map?.dispose();
    this.sun.shadow.map = null;
  }

  /** Centre the shadow frustum on a focus point (texel-snapped against shimmer). */
  follow(target) {
    const S = this.shadowExtent;
    const texel = (2 * S) / this.sun.shadow.mapSize.x;
    const cx = Math.round(target.x / texel) * texel;
    const cz = Math.round(target.z / texel) * texel;
    this.sun.target.position.set(cx, target.y, cz);
    this.sun.position.set(cx, target.y, cz).addScaledVector(this.sunDir, Math.max(400, S * 2.2));
    this.sun.shadow.camera.far = Math.max(1000, S * 5);
    this.sun.shadow.camera.updateProjectionMatrix();
  }

  get env() {
    return { sunDir: this.sunDir, fogColor: this.fogColor, fogDensity: this.fogDensity };
  }
}

/** Sky gradient on a large sphere that follows the camera (behind everything, never fogged). */
function skyDome(zenith, horizonCol, getSun) {
  const mat = new THREE.ShaderMaterial({
    uniforms: { uZenith: { value: zenith }, uHorizon: { value: horizonCol }, uSun: { value: new THREE.Vector3() } },
    vertexShader: `varying vec3 vDir;
      void main() { vDir = normalize((modelMatrix * vec4(position, 1.0)).xyz - cameraPosition);
        gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0); }`,
    fragmentShader: `uniform vec3 uZenith, uHorizon, uSun; varying vec3 vDir;
      void main() {
        vec3 d = normalize(vDir);
        float up = max(d.y, 0.0);
        float t = clamp((d.y + 0.03) / 1.03, 0.0, 1.0);
        vec3 c = mix(uHorizon, uZenith, 1.0 - exp(-t * 7.0));   // soft haze band, no hard horizon line
        float s = max(dot(d, normalize(uSun)), 0.0);
        c += uHorizon * (0.35 * pow(s, 8.0) + 0.6 * pow(s, 64.0));   // soft glow toward the sun
        if (d.y < -0.03) c = uHorizon * mix(1.0, 0.92, smoothstep(-0.03, -0.3, d.y));   // below: haze
        gl_FragColor = vec4(c, 1.0);
      }`,
    side: THREE.BackSide, depthWrite: false, depthTest: false, fog: false,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(60000, 48, 24), mat);
  mesh.name = 'sky-dome';
  mesh.renderOrder = -1000;
  mesh.frustumCulled = false;
  mesh.onBeforeRender = (r, sc, cam) => { mesh.position.copy(cam.position); mesh.updateMatrixWorld(); mat.uniforms.uSun.value.copy(getSun()); };
  return mesh;
}

/** Brightest region (the sun) and the average colour just above the horizon of an equirect HDR. */
function analyseHdr(tex) {
  const { data, width, height } = tex.image;
  const ch = data.length / (width * height);
  const isHalf = data instanceof Uint16Array;
  const val = (i) => (isHalf ? THREE.DataUtils.fromHalfFloat(data[i]) : data[i]);
  let best = -1, bx = 0, by = 0;
  for (let y = 0; y < height / 2; y += 2) {
    for (let x = 0; x < width; x += 2) {
      const i = (y * width + x) * ch;
      const l = 0.2126 * val(i) + 0.7152 * val(i + 1) + 0.0722 * val(i + 2);
      if (l > best) { best = l; bx = x; by = y; }
    }
  }
  const lat = (0.5 - (by + 0.5) / height) * Math.PI;
  const lon = ((bx + 0.5) / width - 0.5) * Math.PI * 2;
  const dir = new THREE.Vector3(Math.cos(lon) * Math.cos(lat), Math.sin(lat), Math.sin(lon) * Math.cos(lat));
  const c = [0, 0, 0];
  let n = 0;
  for (let y = Math.floor(height * 0.47); y < Math.floor(height * 0.495); y += 2) {
    for (let x = 0; x < width; x += 8) {
      const i = (y * width + x) * ch;
      c[0] += val(i); c[1] += val(i + 1); c[2] += val(i + 2);
      n++;
    }
  }
  return { dir, horizon: new THREE.Color(c[0] / n, c[1] / n, c[2] / n) };
}
