import * as THREE from 'three';

// CityLook: a realism pass over the vendor's code-built Dubai, applied at runtime (the vendor
// files stay untouched). The stylised look came from saturated, matte, evenly lit facades on a
// flat sand plane. Real cities from the air read through:
//   • glass that reflects the sky (Fresnel) and differs panel to panel,
//   • muted stone and plaster with weathering and darker bases,
//   • a ground with variation at several scales,
//   • aerial perspective (handled by the scene fog, see config RENDER.fog).
// Facade UVs from the vendor are in metres (one tile = 16 m × 14 m = 4 bays × 4 floors).

const TILE = { w: 16, h: 14 };

function canvasTexture(size, draw, { srgb = true } = {}) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  draw(ctx, size, size);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = 8;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  return t;
}

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Curtain-wall facade: colour + roughness pair. glass: base RGB of the (dark) glazing; frame:
 * mullion colour; spandrel: opaque band ratio per floor.
 */
function curtainWall({ glass, frame, spandrel = 0.22, vertical = 1, seed = 1, interior = 0.18 }) {
  const bays = 4, floors = 4;
  const R = rng(seed);
  const panels = [];
  for (let f = 0; f < floors; f++) for (let b = 0; b < bays; b++) panels.push({ k: 0.82 + R() * 0.36, r: R(), blind: R() < 0.25 ? R() : 0 });
  const map = canvasTexture(512, (ctx, w, h) => {
    const bw = w / bays, fh = h / floors, m = 5;
    ctx.fillStyle = frame; ctx.fillRect(0, 0, w, h);
    panels.forEach((P, i) => {
      const b = i % bays, f = (i / bays) | 0;
      const x = b * bw + m, y = f * fh + m, pw = bw - 2 * m, ph = fh - 2 * m;
      const gh = ph * (1 - spandrel);
      const c = glass.map((v) => Math.round(v * P.k));
      ctx.fillStyle = `rgb(${c[0]},${c[1]},${c[2]})`;
      ctx.fillRect(x, y, pw, gh);
      // Hint of interior: ceiling line and the odd half-drawn blind.
      ctx.fillStyle = `rgba(255,255,255,${interior * (0.5 + P.r * 0.5)})`;
      ctx.fillRect(x, y + 2, pw, 3);
      if (P.blind) { ctx.fillStyle = 'rgba(210,205,195,0.35)'; ctx.fillRect(x, y, pw, gh * (0.2 + P.blind * 0.6)); }
      // Spandrel (opaque, slightly lighter, matte).
      ctx.fillStyle = `rgb(${Math.round(c[0] * 0.9 + 16)},${Math.round(c[1] * 0.9 + 16)},${Math.round(c[2] * 0.9 + 18)})`;
      ctx.fillRect(x, y + gh, pw, ph - gh);
      for (let v = 1; v < vertical; v++) { ctx.fillStyle = frame; ctx.fillRect(x + (pw * v) / vertical - 1, y, 2, ph); }
    });
    ctx.fillStyle = frame; ctx.fillRect(0, 0, 8, 8);           // roof sample corner
  });
  // Roughness: glass smooth but varying per pane (reflections break up like real façades);
  // mullions and spandrels rougher. Green channel is what three.js samples.
  const rough = canvasTexture(512, (ctx, w, h) => {
    const bw = w / bays, fh = h / floors, m = 5;
    ctx.fillStyle = 'rgb(0,150,0)'; ctx.fillRect(0, 0, w, h);
    panels.forEach((P, i) => {
      const b = i % bays, f = (i / bays) | 0;
      const x = b * bw + m, y = f * fh + m, pw = bw - 2 * m, ph = fh - 2 * m;
      const gh = ph * (1 - spandrel);
      ctx.fillStyle = `rgb(0,${Math.round(8 + P.r * 46)},0)`; ctx.fillRect(x, y, pw, gh);
      ctx.fillStyle = 'rgb(0,120,0)'; ctx.fillRect(x, y + gh, pw, ph - gh);
    });
    ctx.fillStyle = 'rgb(0,170,0)'; ctx.fillRect(0, 0, 8, 8);
  }, { srgb: false });
  return { map, rough };
}

/** Punched-window masonry / plaster facade. */
function punched({ wall, win, seed = 1 }) {
  const bays = 4, floors = 4;
  const R = rng(seed);
  const cells = [];
  for (let i = 0; i < 16; i++) cells.push({ k: 0.8 + R() * 0.35, r: R() });
  const map = canvasTexture(512, (ctx, w, h) => {
    ctx.fillStyle = wall; ctx.fillRect(0, 0, w, h);
    // Weathering streaks under sills.
    const bw = w / bays, fh = h / floors;
    cells.forEach((C, i) => {
      const b = i % bays, f = (i / bays) | 0;
      const x = b * bw + bw * 0.17, y = f * fh + fh * 0.2, ww = bw * 0.66, wh = fh * 0.56;
      const g = ctx.createLinearGradient(0, y + wh, 0, y + wh + fh * 0.35);
      g.addColorStop(0, 'rgba(70,60,50,0.18)'); g.addColorStop(1, 'rgba(70,60,50,0)');
      ctx.fillStyle = g; ctx.fillRect(x + 4, y + wh, ww - 8, fh * 0.35);
      const c = win.map((v) => Math.round(v * C.k));
      ctx.fillStyle = `rgb(${c[0]},${c[1]},${c[2]})`; ctx.fillRect(x, y, ww, wh);
      ctx.fillStyle = 'rgba(0,0,0,0.22)'; ctx.fillRect(x, y, ww, 4);                     // reveal shadow
      ctx.fillStyle = 'rgba(255,255,255,0.16)'; ctx.fillRect(x - 3, y + wh, ww + 6, 4); // sill
    });
    ctx.fillStyle = wall; ctx.fillRect(0, 0, 8, 8);
  });
  const rough = canvasTexture(512, (ctx, w, h) => {
    ctx.fillStyle = 'rgb(0,225,0)'; ctx.fillRect(0, 0, w, h);
    const bw = w / bays, fh = h / floors;
    cells.forEach((C, i) => {
      const b = i % bays, f = (i / bays) | 0;
      ctx.fillStyle = `rgb(0,${Math.round(10 + C.r * 40)},0)`;
      ctx.fillRect(b * bw + bw * 0.17, f * fh + fh * 0.2, bw * 0.66, fh * 0.56);
    });
  }, { srgb: false });
  return { map, rough };
}

// Shared shader tweaks: per-panel brightness variation keyed on world position (breaks the
// 16 m tile repetition across a tower and between towers), darker toward street level.
function facadeShader(material, { baseDarken = 0.35, vary = 0.14, roof = true } = {}) {
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vCityWorld;\nvarying vec3 vCityN;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvCityWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvCityN = normalize(mat3(modelMatrix) * objectNormal);');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vCityWorld;
varying vec3 vCityN;
float cityHash(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }`)
      .replace('#include <map_fragment>', `#include <map_fragment>
{
  vec3 cell = floor(vCityWorld / vec3(4.0, 3.5, 4.0));
  float n = cityHash(cell) - 0.5;
  float big = cityHash(floor(vCityWorld / 60.0)) - 0.5;            // tower-to-tower tint
  diffuseColor.rgb *= 1.0 + ${vary.toFixed(3)} * n + 0.12 * big;
  float street = smoothstep(0.0, 26.0, vCityWorld.y);
  diffuseColor.rgb *= mix(1.0 - ${baseDarken.toFixed(3)}, 1.0, street);
  ${roof ? `if (vCityN.y > 0.7) {
    // Rooftops: membrane/gravel in patches, scattered plant (AC units, tanks) as dark squares.
    vec2 r = vCityWorld.xz;
    float roofPatch = cityHash(vec3(floor(r / 7.0), 1.0));
    vec3 roofCol = mix(vec3(0.42, 0.41, 0.39), vec3(0.6, 0.58, 0.54), roofPatch);
    float plant = step(0.86, cityHash(vec3(floor(r / 2.6), 2.0)));
    roofCol *= 1.0 - 0.45 * plant;
    roofCol *= 0.92 + 0.16 * cityHash(vec3(floor(r / 0.9), 3.0));
    diffuseColor.rgb = roofCol;
  }` : ''}
}`);
  };
  material.customProgramCacheKey = () => `city-facade-${baseDarken}-${vary}-${roof}`;
  return material;
}

/** Glass and masonry facade materials replacing the vendor's stylised ones (same UVs). */
function facadeMaterials(env) {
  const glassMat = (tex, { metalness = 0.15, envMapIntensity = 1.25 } = {}) => facadeShader(new THREE.MeshPhysicalMaterial({
    map: tex.map, roughnessMap: tex.rough, roughness: 1, metalness, envMapIntensity,
    ior: 1.52, specularIntensity: 1, envMap: env ?? null,
  }), { baseDarken: 0.25, vary: 0.1 });
  const solidMat = (tex) => facadeShader(new THREE.MeshStandardMaterial({
    map: tex.map, roughnessMap: tex.rough, roughness: 1, metalness: 0, envMapIntensity: 0.7, envMap: env ?? null,
  }), { baseDarken: 0.35, vary: 0.16 });
  return {
    glassBlue: glassMat(curtainWall({ glass: [24, 38, 52], frame: '#8b939b', seed: 11 })),
    glassTeal: glassMat(curtainWall({ glass: [22, 42, 46], frame: '#9aa2a4', seed: 12 })),
    glassSilver: glassMat(curtainWall({ glass: [52, 60, 70], frame: '#b9c0c7', vertical: 3, seed: 13, spandrel: 0.3 }), { metalness: 0.45 }),
    glassBronze: glassMat(curtainWall({ glass: [48, 40, 32], frame: '#6e6255', seed: 14 }), { metalness: 0.35 }),
    stone: solidMat(punched({ wall: '#c3b59b', win: [36, 44, 52], seed: 21 })),
    sand: solidMat(punched({ wall: '#b8a689', win: [34, 40, 46], seed: 22 })),
    white: solidMat(punched({ wall: '#dcd8cf', win: [40, 48, 58], seed: 23 })),
  };
}

/** Ground: world-space variation at three scales (district patches, blocks, lots) + desaturation. */
function groundShader(material) {
  const prev = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    prev?.call(material, shader, renderer);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vGroundWorld;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvGroundWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vGroundWorld;
float gHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float gNoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(gHash(i), gHash(i + vec2(1, 0)), f.x), mix(gHash(i + vec2(0, 1)), gHash(i + vec2(1, 1)), f.x), f.y); }`)
      .replace('#include <map_fragment>', `#include <map_fragment>
{
  vec2 q = vGroundWorld.xz;
  float n = gNoise(q / 900.0) * 0.5 + gNoise(q / 170.0) * 0.3 + gNoise(q / 32.0) * 0.2;
  diffuseColor.rgb *= 0.8 + 0.34 * n;
  float l = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
  diffuseColor.rgb = mix(vec3(l), diffuseColor.rgb, 0.78);          // less saturated, like real haze-lit ground
}`);
  };
  material.customProgramCacheKey = () => 'city-ground';
  material.needsUpdate = true;
}

/**
 * Apply the realism pass to a vendor DubaiWorld group. env: the scene's PMREM environment
 * (reflections on glass); materials fall back to scene.environment when it is null.
 */
export function applyCityLook(group, env = null) {
  const mats = facadeMaterials(env);
  const stats = { towers: 0, lowrise: 0, ground: 0 };
  group.traverse((o) => {
    if (!o.isMesh) return;
    if (o.name.startsWith('towers-')) {
      const style = o.name.slice(7);
      const m = mats[style];
      if (m) { o.material.map?.dispose(); o.material.dispose(); o.material = m; stats.towers++; }
    } else if (o.name.startsWith('lowrise-')) {
      // Low-rise: bright tints were reading as plastic. Tone down, roughen, vary.
      const m = o.material;
      m.color?.setScalar(0.82);
      m.roughness = 0.92;
      facadeShader(m, { baseDarken: 0.2, vary: 0.2, roof: false });
      m.needsUpdate = true;
      stats.lowrise++;
    } else if (o.name === 'land') {
      groundShader(o.material);
      stats.ground++;
    }
  });
  return stats;
}
