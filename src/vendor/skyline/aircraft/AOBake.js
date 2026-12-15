import * as THREE from 'three';

// Baked ambient occlusion for the aircraft (computed once at load, free at runtime).
//
// The soft darkening where parts meet (wing root, nacelle joints, under the wing, inside the
// cabin) is what makes an offline render read as a solid object. Screen-space AO (GTAO) cost
// ~20 fps on the target M2, so instead each vertex gets an occlusion value:
//   1. Render the airframe's depth from many directions around it (orthographic views).
//   2. For every vertex, count the directions in its hemisphere from which it is visible,
//      weighted by the cosine to its normal → fraction of open sky it sees.
//   3. The value is stored as a vertex attribute and applied to the indirect (sky/environment)
//      light only; the sun is still shadowed by the shadow map.
//
// Moving parts are baked in their rest pose (props vertical); rotor blades, transparent parts
// and anything marked userData.aoSkip are left unoccluded and do not occlude.

const DEPTH_VS = /* glsl */`
varying vec2 vUv;
varying float vDepth;
void main() {
  vUv = uv;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vDepth = -mv.z;
  gl_Position = projectionMatrix * mv;
}`;

const DEPTH_FS = /* glsl */`
uniform sampler2D alphaMap;
uniform float useAlpha;
varying vec2 vUv;
varying float vDepth;
void main() {
  if (useAlpha > 0.5 && texture2D(alphaMap, vUv).g < 0.5) discard;
  gl_FragColor = vec4(vDepth, 1.0, 0.0, 1.0);
}`;

function depthMaterial(alphaMap = null) {
  return new THREE.ShaderMaterial({
    vertexShader: DEPTH_VS,
    fragmentShader: DEPTH_FS,
    uniforms: { alphaMap: { value: alphaMap }, useAlpha: { value: alphaMap ? 1 : 0 } },
    side: THREE.DoubleSide,
  });
}

/** Materials that receive the baked term (opaque lit materials). */
function receives(mat) {
  return (mat.isMeshStandardMaterial || mat.isMeshPhysicalMaterial) && !mat.transparent;
}

/** Inject the baked AO attribute into a standard/physical material (indirect light only). */
export function patchBakedAO(mat) {
  if (mat.userData.bakedAO) return;
  mat.userData.bakedAO = true;
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = 'attribute float aoBake;\nvarying float vAoBake;\n' + shader.vertexShader
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n\tvAoBake = aoBake;');
    shader.fragmentShader = 'varying float vAoBake;\n' + shader.fragmentShader
      .replace('#include <aomap_fragment>', /* glsl */`#include <aomap_fragment>
	{
		float bakedAO = vAoBake;
		reflectedLight.indirectDiffuse *= bakedAO;
		#if defined( USE_CLEARCOAT )
			clearcoatSpecularIndirect *= bakedAO;
		#endif
		#if defined( USE_ENVMAP ) && defined( STANDARD )
			float dotNVao = saturate( dot( geometryNormal, geometryViewDir ) );
			reflectedLight.indirectSpecular *= computeSpecularOcclusion( dotNVao, bakedAO, material.roughness );
		#endif
	}`);
  };
  mat.customProgramCacheKey = () => 'bakedAO';
  mat.needsUpdate = true;
}

function fibonacciSphere(n) {
  const out = [];
  const ga = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < n; i++) {
    const y = 1 - ((i + 0.5) / n) * 2;
    const r = Math.sqrt(1 - y * y);
    out.push(new THREE.Vector3(Math.cos(ga * i) * r, y, Math.sin(ga * i) * r));
  }
  return out;
}

/**
 * root: object whose meshes are baked (positions are taken relative to it).
 * Options: directions (count), size (depth map resolution), offset (m, along the normal),
 * tolerance (m, depth comparison), strength (0..1), floor (minimum AO).
 */
export function bakeAircraftAO(renderer, root, {
  directions = 96, size = 512, offset = 0.035, tolerance = 0.02, strength = 1, floor = 0.08,
} = {}) {
  const t0 = performance.now();
  root.updateMatrixWorld(true);
  const toRoot = new THREE.Matrix4().copy(root.matrixWorld).invert();

  // Collect meshes. Shared geometry is cloned so each mesh gets its own AO attribute.
  const meshes = [];
  const seen = new Set();
  root.traverse((o) => {
    if (!o.isMesh || Array.isArray(o.material)) return;
    if (seen.has(o.geometry)) o.geometry = o.geometry.clone();
    seen.add(o.geometry);
    meshes.push(o);
  });

  // Occluder proxies in a private scene.
  const scene = new THREE.Scene();
  const plain = depthMaterial();
  const alphaMats = new Map();
  const box = new THREE.Box3();
  for (const m of meshes) {
    const mat = m.material;
    const rel = new THREE.Matrix4().multiplyMatrices(toRoot, m.matrixWorld);
    m.userData._aoRel = rel;
    if (m.userData.aoSkip || m.userData.aoNoOcclude || mat.transparent || !m.visible) continue;
    let dm = plain;
    if (mat.alphaMap && mat.alphaTest > 0) {
      if (!alphaMats.has(mat.alphaMap)) alphaMats.set(mat.alphaMap, depthMaterial(mat.alphaMap));
      dm = alphaMats.get(mat.alphaMap);
    }
    const proxy = new THREE.Mesh(m.geometry, dm);
    proxy.matrixAutoUpdate = false;
    proxy.matrix.copy(rel);
    scene.add(proxy);
    m.geometry.computeBoundingBox();
    box.union(m.geometry.boundingBox.clone().applyMatrix4(rel));
  }
  scene.updateMatrixWorld(true);
  const sphere = box.getBoundingSphere(new THREE.Sphere());
  const Rb = sphere.radius + 0.1;

  // Receiver vertices (root frame), packed flat.
  const receivers = meshes.filter((m) => receives(m.material));
  let total = 0;
  for (const m of receivers) total += m.geometry.attributes.position.count;
  const P = new Float32Array(total * 3);
  const N = new Float32Array(total * 3);
  const vis = new Float32Array(total);
  const wsum = new Float32Array(total);
  const skip = new Uint8Array(total);
  {
    const v = new THREE.Vector3(), n = new THREE.Vector3(), nm = new THREE.Matrix3();
    let k = 0;
    for (const m of receivers) {
      const pos = m.geometry.attributes.position;
      const nor = m.geometry.attributes.normal;
      nm.getNormalMatrix(m.userData._aoRel);
      const flip = m.userData.aoFlip || m.material.side === THREE.BackSide ? -1 : 1;
      const sk = m.userData.aoSkip ? 1 : 0;
      for (let i = 0; i < pos.count; i++, k++) {
        v.fromBufferAttribute(pos, i).applyMatrix4(m.userData._aoRel);
        if (nor) n.fromBufferAttribute(nor, i).applyMatrix3(nm).normalize().multiplyScalar(flip);
        else n.set(0, 1, 0);
        v.addScaledVector(n, offset);
        P[k * 3] = v.x; P[k * 3 + 1] = v.y; P[k * 3 + 2] = v.z;
        N[k * 3] = n.x; N[k * 3 + 1] = n.y; N[k * 3 + 2] = n.z;
        skip[k] = sk || !nor ? 1 : 0;
      }
    }
  }

  // Render depth from each direction and test every vertex against it.
  const rt = new THREE.WebGLRenderTarget(size, size, { type: THREE.FloatType, depthBuffer: true });
  const buf = new Float32Array(size * size * 4);
  const cam = new THREE.OrthographicCamera(-Rb, Rb, Rb, -Rb, 0.01, Rb * 2 + 1);
  const prevTarget = renderer.getRenderTarget();
  const prevClear = renderer.getClearColor(new THREE.Color());
  const prevAlpha = renderer.getClearAlpha();
  const prevShadow = renderer.shadowMap.autoUpdate;
  renderer.shadowMap.autoUpdate = false;
  renderer.setClearColor(0x000000, 0);
  const e = new Float32Array(16);
  let tGpu = 0;
  for (const d of fibonacciSphere(directions)) {
    cam.position.copy(sphere.center).addScaledVector(d, Rb + 0.5);
    cam.up.set(0, 1, 0);
    if (Math.abs(d.y) > 0.95) cam.up.set(1, 0, 0);
    cam.lookAt(sphere.center);
    cam.updateMatrixWorld(true);
    const tg = performance.now();
    renderer.setRenderTarget(rt);
    renderer.clear();
    renderer.render(scene, cam);
    renderer.readRenderTargetPixels(rt, 0, 0, size, size, buf);
    tGpu += performance.now() - tg;
    e.set(cam.matrixWorldInverse.elements);
    for (let k = 0; k < total; k++) {
      const nx = N[k * 3], ny = N[k * 3 + 1], nz = N[k * 3 + 2];
      const w = nx * d.x + ny * d.y + nz * d.z;
      if (w <= 0) continue;
      wsum[k] += w;
      const x = P[k * 3], y = P[k * 3 + 1], z = P[k * 3 + 2];
      const vx = e[0] * x + e[4] * y + e[8] * z + e[12];
      const vy = e[1] * x + e[5] * y + e[9] * z + e[13];
      const vz = e[2] * x + e[6] * y + e[10] * z + e[14];
      const ix = Math.floor((vx / Rb * 0.5 + 0.5) * size);
      const iy = Math.floor((vy / Rb * 0.5 + 0.5) * size);
      if (ix < 0 || iy < 0 || ix >= size || iy >= size) { vis[k] += w; continue; }
      const p = (iy * size + ix) * 4;
      if (buf[p + 1] < 0.5 || -vz <= buf[p] + tolerance) vis[k] += w;
    }
  }
  renderer.setRenderTarget(prevTarget);
  renderer.setClearColor(prevClear, prevAlpha);
  renderer.shadowMap.autoUpdate = prevShadow;
  rt.dispose();
  plain.dispose();
  for (const m of alphaMats.values()) m.dispose();

  // Write attributes and patch materials.
  let k = 0;
  const patched = new Set();
  for (const m of receivers) {
    const count = m.geometry.attributes.position.count;
    const ao = new Float32Array(count);
    for (let i = 0; i < count; i++, k++) {
      const raw = skip[k] || wsum[k] === 0 ? 1 : vis[k] / wsum[k];
      ao[i] = Math.max(floor, 1 - strength * (1 - raw));
    }
    m.geometry.setAttribute('aoBake', new THREE.BufferAttribute(ao, 1));
    if (!patched.has(m.material)) {
      patchBakedAO(m.material);
      patched.add(m.material);
    }
    delete m.userData._aoRel;
  }
  for (const m of meshes) delete m.userData._aoRel;
  return { ms: performance.now() - t0, gpuMs: tGpu, vertices: total, directions };
}
