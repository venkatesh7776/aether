import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  canvasTex, sandTexture, concreteTexture, padTexture, blotches, speckle, mulberry32, waterNormalTexture,
  grassTexture, streetTexture, apronTexture, carParkTexture, fenceTexture,
} from '../textures.js';
import {
  coastX, BOUNDS, LAND_BOUNDS, HIGHWAY, AIRPORT, VERTIPORTS, PADS, DOWNTOWN, PALM, MARINA,
} from './layout.js';
import {
  facadeMaterials, boxTower, steppedTower, roundTower, twistTower, supertall, palmTreeGeometry, airlinerGeometry,
  GeoBuilder, lowRiseMaterials, LOW_TILE, LOW_TINTS,
} from './buildings.js';

// Phase 4: Dubai-inspired route environment (stylised, procedural, no external assets).
//
//   land + coastline (one textured shape), sea and canal water (animated normals, sky reflections)
//   airport (runway, taxiway, terminal, piers, parked airliners, tower, hangars)
//   vertiports at the airport (start) and the marina (destination)
//   highway corridor of towers, downtown cluster with a supertall, coastal hotels,
//   marina towers along a canal, a palm-shaped island, low-rise districts, palm trees
//   moving highway traffic
//
// Draw calls are kept low: towers merge into one mesh per facade style, low-rise buildings,
// trees, cars and airliners are instanced. Buildings do not cast shadows (the sun shadow map
// only covers the area around the aircraft); their footprints are darkened in the ground map.

const SEA_LEVEL = -0.3;
const LAND_FAR = { minX: -22000, maxZ: 24000, minZ: -28000 };   // land polygon beyond the map (hidden by haze)
const SEA_FAR_X = 32000;

/** Densely sampled polyline through control points (Catmull-Rom), with cumulative length. */
function samplePath(points, step = 8) {
  const curve = new THREE.CatmullRomCurve3(points.map(([x, z]) => new THREE.Vector3(x, 0, z)), false, 'centripetal');
  const n = Math.ceil(curve.getLength() / step);
  const pts = curve.getSpacedPoints(n);
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + pts[i].distanceTo(pts[i - 1]));
  return { pts, cum, length: cum[cum.length - 1] };
}

function distToPath(path, x, z) {
  let best = Infinity;
  const p = path.pts;
  for (let i = 1; i < p.length; i++) {
    const ax = p[i - 1].x, az = p[i - 1].z, bx = p[i].x, bz = p[i].z;
    const dx = bx - ax, dz = bz - az;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
    const ex = ax + dx * t - x, ez = az + dz * t - z;
    const d = ex * ex + ez * ez;
    if (d < best) best = d;
  }
  return Math.sqrt(best);
}

/** Point + unit normal (to the right of travel) at arc length s. */
function pathAt(path, s, outP, outN) {
  const { pts, cum } = path;
  s = Math.max(0, Math.min(path.length - 1e-3, s));
  let lo = 0, hi = cum.length - 1;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (cum[mid] <= s) lo = mid; else hi = mid; }
  const t = (s - cum[lo]) / (cum[hi] - cum[lo] || 1);
  const a = pts[lo], b = pts[hi];
  outP.set(a.x + (b.x - a.x) * t, 0, a.z + (b.z - a.z) * t);
  if (outN) outN.set(-(b.z - a.z), 0, b.x - a.x).normalize();
  return outP;
}

/** Ribbon mesh along a path: u across (0..1), v along in metres / vScale. */
function ribbon(path, width, y, vScale) {
  const pos = [], uv = [], idx = [];
  const P = new THREE.Vector3(), N = new THREE.Vector3();
  path.pts.forEach((_, i) => {
    pathAt(path, path.cum[i], P, N);
    pos.push(P.x - N.x * width / 2, y, P.z - N.z * width / 2, P.x + N.x * width / 2, y, P.z + N.z * width / 2);
    const v = path.cum[i] / vScale;
    uv.push(0, v, 1, v);
    if (i > 0) { const a = (i - 1) * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Ground-level shape (points in x,z) → horizontal geometry at height y. */
function flatShape(points, y, holes = []) {
  const s = new THREE.Shape(points.map(([x, z]) => new THREE.Vector2(x, -z)));
  for (const h of holes) s.holes.push(new THREE.Path(h.map(([x, z]) => new THREE.Vector2(x, -z))));
  const g = new THREE.ShapeGeometry(s, 1);
  g.rotateX(-Math.PI / 2);
  g.translate(0, y, 0);
  return g;
}

/** Planar UVs from world x/z over a rectangle (matches the macro texture painting). */
function planarUV(geo, R) {
  const p = geo.attributes.position;
  const uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    uv[i * 2] = (p.getX(i) - R.minX) / (R.maxX - R.minX);
    uv[i * 2 + 1] = (p.getZ(i) - R.minZ) / (R.maxZ - R.minZ);
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return geo;
}

/** Multiply a material's colour by a world-space tiling detail texture (sand grain, etc.). */
function addDetail(mat, detailTex, scale, strength) {
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.detailMap = { value: detailTex };
    sh.vertexShader = 'varying vec2 vDetailUv;\n' + sh.vertexShader.replace('#include <worldpos_vertex>',
      `#include <worldpos_vertex>\n  vDetailUv = (modelMatrix * vec4(transformed, 1.0)).xz / ${scale.toFixed(2)};`);
    sh.fragmentShader = 'uniform sampler2D detailMap;\nvarying vec2 vDetailUv;\n' + sh.fragmentShader.replace('#include <map_fragment>',
      `#include <map_fragment>\n  diffuseColor.rgb *= mix(vec3(1.0), texture2D(detailMap, vDetailUv).rgb * 1.6, ${strength.toFixed(2)});`);
  };
  mat.customProgramCacheKey = () => `detail-${scale}-${strength}`;
  return mat;
}

export class DubaiWorld {
  constructor(scene) {
    this.scene = scene;
    this.group = new THREE.Group();
    this.group.name = 'dubai';
    scene.add(this.group);
    this.pads = PADS;
    this.rnd = mulberry32(2026);
    this.time = 0;

    this.highway = samplePath(HIGHWAY.points, 10);
    this.canal = samplePath(MARINA.canal, 10);
    this.towers = [];             // { x, z, r, h } — placement, ground shading, obstacle checks
    this.grid = new Map();        // spatial hash of towers (100 m cells)
    this.lowrise = [];            // every non-tower building: { x, z, w, d, h, rot, kind, y0, skipMesh? } (also collision)
    this.trees = [];              // { x, z, s, y? }
    this.reserved = [];           // { x0, x1, z0, z1 } — vertiport sites etc. (no buildings)
    this.localRoads = [];         // { path, width } — access roads (no buildings on them)
    this.parked = [];             // parked cars: { x, z, rot }
    this.pools = [];              // villa pools painted in the ground map
    this.styleGeos = {};          // facade style → geometries
    this.mats = facadeMaterials();

    this.buildAirport();
    this.buildVertiports();
    this.buildDowntown();
    this.buildCorridor();
    this.buildMarina();
    this.buildCoast();
    this.buildPalm();
    this.buildLowRise();
    this.buildTrees();

    this.buildLand();
    this.buildWater();
    this.buildRoads();
    this.buildTraffic();
    this.mergeTowers();
    this.buildInstanced();
  }

  // --- Placement helpers ----------------------------------------------------------------------

  cellKey(x, z) { return `${Math.floor(x / 100)},${Math.floor(z / 100)}`; }

  // The district street grid (130 m blocks, same as the lines painted in the ground map).
  static GRID = { x0: -4400, z0: 1800, step: 130, street: 14 };

  /** Is an axis-aligned footprint (half sizes hw, hd) on a street of the grid? */
  onStreet(x, z, hw, hd) {
    const G = DubaiWorld.GRID;
    if (x < G.x0 - 50 || x > 1550 || z > G.z0 + 50 || z < -10550) return false;
    const mx = (((x - G.x0) % G.step) + G.step) % G.step, mz = (((G.z0 - z) % G.step) + G.step) % G.step;
    const half = G.street / 2 + 2;
    return Math.min(mx, G.step - mx) < half + hw || Math.min(mz, G.step - mz) < half + hd;
  }

  /** Some blocks in the districts are small parks (deterministic per block). */
  isPark(x, z) {
    const G = DubaiWorld.GRID;
    const i = Math.floor((x - G.x0) / G.step), j = Math.floor((G.z0 - z) / G.step);
    return ((i * 73856093) ^ (j * 19349663)) % 11 === 0;
  }

  /** Can a building of radius r (m) stand at x/z? tall: towers (keep approach corridors clear). */
  free(x, z, r, { tall = true, margin = 8 } = {}) {
    if (x + r + 40 > coastX(z)) return false;
    if (distToPath(this.highway, x, z) < HIGHWAY.width / 2 + r + 14) return false;
    if (z < MARINA.zFrom + 300 && z > MARINA.zTo - 300 && distToPath(this.canal, x, z) < MARINA.canalWidth / 2 + r + 12) return false;
    const L = DOWNTOWN.lake;
    if (((x - L.x) / (L.rx + r + 15)) ** 2 + ((z - L.z) / (L.rz + r + 15)) ** 2 < 1) return false;
    const S = DOWNTOWN.supertall;
    if (Math.hypot(x - S.x, z - S.z) < 150 + r) return false;
    for (const v of Object.values(VERTIPORTS)) {
      const clear = v.apron / 2 + r + (tall ? 90 : 70);
      if (Math.abs(x - v.x) < clear && Math.abs(z - v.z) < clear) return false;
    }
    if (x > -2500 && x < 1600 && z > 250 && z < 1500) return false;                  // airport
    for (const q of this.reserved) if (x > q.x0 - r - 4 && x < q.x1 + r + 4 && z > q.z0 - r - 4 && z < q.z1 + r + 4) return false;
    for (const rd of this.localRoads) if (distToPath(rd.path, x, z) < rd.width / 2 + r + 6) return false;
    if (tall) {
      // Departure climb-out and marina final approach stay clear of towers.
      if (Math.abs(x + 20) < 120 + r && z < 0 && z > -1400) return false;
      // Marina approach: from the MARINA gate down to the pad.
      const ax = 680, az = -7550, bx = 525, bz = -8800;
      const dx = bx - ax, dz = bz - az;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
      if (Math.hypot(ax + dx * t - x, az + dz * t - z) < 110 + r) return false;
    }
    const cx = Math.floor(x / 100), cz = Math.floor(z / 100);
    for (let i = -3; i <= 3; i++) for (let j = -3; j <= 3; j++) {
      const list = this.grid.get(`${cx + i},${cz + j}`);
      if (!list) continue;
      for (const t of list) if (Math.hypot(t.x - x, t.z - z) < t.r + r + margin) return false;
    }
    return true;
  }

  addTower(x, z, r, h, geos, style) {
    const t = { x, z, r, h };
    this.towers.push(t);
    const k = this.cellKey(x, z);
    if (!this.grid.has(k)) this.grid.set(k, []);
    this.grid.get(k).push(t);
    (this.styleGeos[style] ??= []).push(...(Array.isArray(geos) ? geos : [geos]));
  }

  /** A random tower of footprint radius ~r and height h. */
  tower(x, z, w, d, h, style, kind = 'box') {
    const rnd = this.rnd;
    const rot = rnd() * Math.PI;
    let geos;
    const r = Math.hypot(w, d) / 2;
    if (kind === 'round') geos = roundTower(x, z, w / 2, d / 2, h);
    else if (kind === 'twist') geos = twistTower(x, z, w / 2, h, (0.5 + rnd() * 0.5) * Math.PI / 2);
    else if (kind === 'stepped') geos = steppedTower(x, z, w, d, h, rot, 2 + Math.floor(rnd() * 2), rnd);
    else geos = boxTower(x, z, w, d, 0, h, rot);
    // Podium at the base of taller towers.
    if (h > 90 && kind !== 'twist') {
      (this.styleGeos.stone ??= []).push(boxTower(x, z, w * 1.5, d * 1.5, 0, 10 + rnd() * 8, rot));
    }
    // Crown / spire on some towers.
    if (h > 180 && rnd() < 0.35) {
      const sp = new THREE.CylinderGeometry(0.6, 1.8, h * 0.12, 6);
      sp.translate(x, h + h * 0.06, z);
      (this.styleGeos.supertall ??= []).push(sp);
    }
    this.addTower(x, z, r * (kind === 'stepped' || h > 90 ? 1.5 : 1), h, geos, style);
  }

  pickStyle(weights) {
    let r = this.rnd() * weights.reduce((a, [, w]) => a + w, 0);
    for (const [s, w] of weights) { r -= w; if (r <= 0) return s; }
    return weights[0][0];
  }

  // --- Districts ------------------------------------------------------------------------------

  buildDowntown() {
    const S = DOWNTOWN.supertall;
    this.addTower(S.x, S.z, 75, S.height, supertall(S.x, S.z, S.height), 'supertall');
    const rnd = this.rnd;
    let placed = 0;
    for (let i = 0; i < 400 && placed < 55; i++) {
      const a = rnd() * Math.PI * 2, rr = 180 + Math.sqrt(rnd()) * DOWNTOWN.radius;
      const x = DOWNTOWN.x + Math.cos(a) * rr, z = DOWNTOWN.z + Math.sin(a) * rr * 0.8;
      const w = 26 + rnd() * 26, d = 24 + rnd() * 24;
      if (!this.free(x, z, Math.hypot(w, d) / 2 * 1.4)) continue;
      const h = (110 + rnd() * 250) * (1.15 - rr / (DOWNTOWN.radius * 1.6));
      const kind = rnd() < 0.2 ? 'round' : rnd() < 0.5 ? 'stepped' : 'box';
      this.tower(x, z, w, d, h, this.pickStyle([['glassBlue', 3], ['glassSilver', 3], ['glassTeal', 1], ['glassBronze', 1], ['stone', 1]]), kind);
      placed++;
    }
  }

  buildCorridor() {
    const rnd = this.rnd;
    const P = new THREE.Vector3(), N = new THREE.Vector3();
    const path = this.highway;
    const zStart = -2300, zEnd = -10400;
    for (const side of [-1, 1]) {
      for (const row of [0, 1]) {
        let s = 0;
        while (s < path.length) {
          s += (row ? 70 : 48) + rnd() * 40;
          pathAt(path, s, P, N);
          if (P.z > zStart || P.z < zEnd) continue;
          const w = 22 + rnd() * 22, d = 20 + rnd() * 20;
          const off = HIGHWAY.width / 2 + 16 + w * 0.75 + (row ? 70 + rnd() * 90 : rnd() * 10);
          const x = P.x + N.x * off * side, z = P.z + N.z * off * side;
          if (!this.free(x, z, Math.hypot(w, d) / 2 * 1.2)) continue;
          const nearDowntown = Math.exp(-(((P.z - DOWNTOWN.z) / 900) ** 2));
          const nearMarina = P.z < -7600 ? 1 : 0;
          const base = row ? 45 + rnd() * 120 : 80 + rnd() * 170;
          const h = base * (1 + 0.6 * nearDowntown + 0.4 * nearMarina);
          const kind = rnd() < 0.12 ? 'round' : rnd() < 0.35 ? 'stepped' : 'box';
          this.tower(x, z, w, d, h, this.pickStyle([['glassBlue', 3], ['glassTeal', 2], ['glassSilver', 2], ['glassBronze', 1], ['stone', 2], ['sand', 2], ['white', 1]]), kind);
        }
      }
    }
  }

  buildMarina() {
    const rnd = this.rnd;
    const P = new THREE.Vector3(), N = new THREE.Vector3();
    const path = this.canal;
    for (const side of [-1, 1]) {
      for (const row of [0, 1]) {
        let s = 0;
        while (s < path.length) {
          s += (row ? 75 : 55) + rnd() * 30;
          pathAt(path, s, P, N);
          const w = 26 + rnd() * 16;
          const off = MARINA.canalWidth / 2 + 18 + w * 0.6 + (row ? 75 + rnd() * 50 : rnd() * 8);
          const x = P.x + N.x * off * side, z = P.z + N.z * off * side;
          if (!this.free(x, z, w * 0.75)) continue;
          const h = row ? 120 + rnd() * 180 : 160 + rnd() * 260;
          const kind = rnd() < 0.15 ? 'twist' : rnd() < 0.4 ? 'round' : rnd() < 0.6 ? 'stepped' : 'box';
          this.tower(x, z, w, w * (0.8 + rnd() * 0.4), h, this.pickStyle([['white', 3], ['glassBlue', 2], ['glassTeal', 2], ['glassSilver', 2], ['sand', 1]]), kind);
        }
      }
    }
  }

  buildCoast() {
    const rnd = this.rnd;
    for (let z = -1200; z > -7500; z -= 90 + rnd() * 60) {
      const x = coastX(z) - 90 - rnd() * 220;
      const w = 30 + rnd() * 30, d = 20 + rnd() * 25;
      if (!this.free(x, z, Math.hypot(w, d) / 2)) continue;
      const h = 24 + rnd() * 70;
      this.tower(x, z, w, d, h, this.pickStyle([['white', 3], ['sand', 2], ['stone', 1], ['glassTeal', 1]]), rnd() < 0.2 ? 'stepped' : 'box');
    }
    // Beach palms.
    for (let z = 1500; z > -12000; z -= 35) {
      if (this.rnd() < 0.55) this.trees.push({ x: coastX(z) - 35 - this.rnd() * 20, z, s: 0.8 + this.rnd() * 0.5 });
    }
  }

  palmShapes() {
    const P = PALM;
    const zc = P.z;
    const shapes = [];
    const tw = P.trunkWidth / 2;
    shapes.push({ kind: 'rect', poly: [[P.x0 - 60, zc - tw], [P.x1, zc - tw], [P.x1 + 40, zc], [P.x1, zc + tw], [P.x0 - 60, zc + tw]] });
    const fronds = [];
    for (let i = 0; i < P.fronds; i++) {
      const t = i / (P.fronds - 1);
      const bx = P.x0 + 200 + t * (P.x1 - P.x0 - 320);
      for (const s of [-1, 1]) {
        const ang = (0.25 + 0.95 * (1 - t)) * 0.9;            // inner fronds fan out wider
        const len = P.frondLen * (0.7 + 0.45 * Math.sin(Math.PI * (0.2 + 0.7 * t)));
        const dx = Math.cos(ang), dz = Math.sin(ang) * s;
        fronds.push({ ax: bx, az: zc + s * tw * 0.8, bx: bx + dx * len, bz: zc + s * tw * 0.8 + dz * len, w: P.frondWidth });
      }
    }
    const cx = (P.x0 + P.x1) / 2 + 260;
    return { shapes, fronds, crescent: { x: cx, z: zc, r: P.crescentR, w: P.crescentWidth, a0: -1.95, a1: 1.95 } };
  }

  buildPalm() {
    const { shapes, fronds, crescent } = this.palmShapes();
    this.palm = { shapes, fronds, crescent };
    const rnd = this.rnd;
    // Villas + palms along each frond (instanced low-rise).
    for (const f of fronds) {
      const len = Math.hypot(f.bx - f.ax, f.bz - f.az);
      const ux = (f.bx - f.ax) / len, uz = (f.bz - f.az) / len;
      for (let s = 40; s < len - 20; s += 26) {
        for (const side of [-1, 1]) {
          const x = f.ax + ux * s - uz * side * 9, z = f.az + uz * s + ux * side * 9;
          this.lowrise.push({ x, z, w: 13, d: 11, h: 6 + rnd() * 3, rot: Math.atan2(ux, uz), kind: 'villa', y0: 0.5 });
          if (rnd() < 0.4) this.pools.push({ x: x - uz * side * 10, z: z + ux * side * 10 });
          if (rnd() < 0.5) this.trees.push({ x: x - uz * side * 9, z: z + ux * side * 9, s: 0.7 + rnd() * 0.4 });
        }
      }
    }
    // Trunk: hotels and apartments.
    const P = PALM;
    for (let x = P.x0 + 120; x < VERTIPORTS.palm.x - VERTIPORTS.palm.apron / 2 - 30; x += 85) {   // keep the palm vertiport clear
      for (const s of [-1, 1]) {
        const h = 18 + rnd() * 22;
        (this.styleGeos.white ??= []).push(boxTower(x, P.z + s * 26, 50, 20, 0.5, h, 0));
        this.lowrise.push({ x, z: P.z + s * 26, w: 50, d: 20, h, rot: 0, kind: 'hotel', y0: 0.5, skipMesh: true });
      }
    }
    // Crescent: resort hotels; the big one at the apex.
    const C = crescent;
    for (let a = C.a0 + 0.12; a < C.a1 - 0.1; a += 0.16) {
      const x = C.x + Math.cos(a) * C.r, z = C.z + Math.sin(a) * C.r;
      const big = Math.abs(a) < 0.08;
      const hw = big ? 110 : 40, hd = big ? 40 : 26, hh = big ? 95 : 16 + rnd() * 18;
      (this.styleGeos[big ? 'sand' : 'white'] ??= []).push(boxTower(x, z, hw, hd, 0.5, hh, Math.PI / 2 - a));
      this.lowrise.push({ x, z, w: hw, d: hd, h: hh, rot: Math.PI / 2 - a, kind: 'hotel', y0: 0.5, skipMesh: true });
      if (rnd() < 0.8) this.trees.push({ x: x - Math.cos(a) * 30, z: z - Math.sin(a) * 30, s: 1 });
    }
    {
      const a = 0;
      const x = C.x + Math.cos(a) * C.r, z = C.z;
      (this.styleGeos.sand ??= []).push(boxTower(x, z - 40, 50, 40, 0.5, 120, Math.PI / 2));
      (this.styleGeos.sand ??= []).push(boxTower(x, z + 40, 50, 40, 0.5, 120, Math.PI / 2));
      (this.styleGeos.sand ??= []).push(boxTower(x, z, 50, 50, 95, 25, Math.PI / 2));   // bridge between the towers
      this.lowrise.push({ x, z, w: 50, d: 130, h: 120, rot: 0, kind: 'hotel', y0: 0.5, skipMesh: true });
    }
  }

  buildLowRise() {
    const rnd = this.rnd;
    // kinds: [style, weight]; villas get pools, gardens; blocks follow the street grid.
    const zones = [
      { x0: -2600, x1: 1500, z0: -2600, z1: 150, step: 44, p: 0.72, h: [7, 22], w: [16, 34], kinds: [['apartment', 6], ['commercial', 4]], parks: true },
      { x0: -3800, x1: -1500, z0: -7000, z1: -2600, step: 34, p: 0.62, h: [6.5, 9], w: [12, 18], kinds: [['villa', 1]] },
      { x0: -1700, x1: -150, z0: -10400, z1: -7000, step: 40, p: 0.5, h: [6.5, 9], w: [14, 22], kinds: [['villa', 1]] },
      { x0: -150, x1: 1300, z0: -7600, z1: -1200, step: 48, p: 0.55, h: [9, 26], w: [18, 32], kinds: [['apartment', 8], ['commercial', 1]], parks: true },
      { x0: -4500, x1: -2600, z0: -2600, z1: 1800, step: 58, p: 0.45, h: [7, 14], w: [24, 50], kinds: [['commercial', 3], ['apartment', 1]] },
    ];
    const G = DubaiWorld.GRID;
    for (const Z of zones) {
      for (let x = Z.x0; x < Z.x1; x += Z.step) {
        for (let z = Z.z0; z < Z.z1; z += Z.step) {
          if (rnd() > Z.p) continue;
          const px = x + (rnd() - 0.5) * Z.step * 0.35, pz = z + (rnd() - 0.5) * Z.step * 0.35;
          const kind = this.pickStyle(Z.kinds);
          const w = Z.w[0] + rnd() * (Z.w[1] - Z.w[0]), d = Z.w[0] + rnd() * (Z.w[1] - Z.w[0]);
          if (Z.parks && this.isPark(px, pz)) continue;
          if (this.onStreet(px, pz, w / 2, d / 2)) continue;
          if (!this.free(px, pz, Math.hypot(w, d) / 2, { tall: false, margin: 4 })) continue;
          if (this.onGolf(px, pz)) continue;
          if (this.lowOverlap(px, pz, w / 2 + 3, d / 2 + 3)) continue;
          const h = kind === 'villa' ? Z.h[0] + rnd() * (Z.h[1] - Z.h[0]) : Math.round((Z.h[0] + rnd() * (Z.h[1] - Z.h[0])) / 3.2) * 3.2;
          this.lowrise.push({ x: px, z: pz, w, d, h: Math.max(h, 6.4), rot: 0, kind, y0: 0 });
          this.lowAdd(this.lowrise[this.lowrise.length - 1]);
          if (kind === 'villa') {
            if (rnd() < 0.45) this.pools.push({ x: px + (rnd() < 0.5 ? -1 : 1) * (w / 2 + 4), z: pz + (rnd() - 0.5) * d * 0.6 });
            if (rnd() < 0.6) this.trees.push({ x: px + w * 0.65, z: pz - d * 0.65, s: 0.6 + rnd() * 0.3 });
          } else if (rnd() < 0.25) {
            this.trees.push({ x: px + w * 0.7, z: pz + d * 0.7, s: 0.6 + rnd() * 0.4 });
          }
        }
      }
    }
    // Parks: trees in the park blocks near the start and along the coast district.
    for (const Z of zones.filter((q) => q.parks)) {
      for (let x = Math.ceil((Z.x0 - G.x0) / G.step) * G.step + G.x0; x < Z.x1; x += G.step) {
        for (let z = G.z0 - Math.ceil((G.z0 - Z.z1) / G.step) * G.step; z > Z.z0; z -= G.step) {
          const cx = x + G.step / 2, cz = z - G.step / 2;
          if (!this.isPark(cx, cz) || !this.free(cx, cz, 30, { tall: false })) continue;
          (this.parks ??= []).push({ x: cx, z: cz, s: G.step - G.street - 6 });
          for (let k = 0; k < 10; k++) this.trees.push({ x: cx + (rnd() - 0.5) * 90, z: cz + (rnd() - 0.5) * 90, s: 0.7 + rnd() * 0.5 });
        }
      }
    }
  }

  /** Axis-aligned overlap test against low-rise buildings already placed (50 m cells). */
  lowOverlap(x, z, hw, hd) {
    const cx = Math.floor(x / 50), cz = Math.floor(z / 50);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      for (const b of this.lowGrid?.get(`${cx + i},${cz + j}`) ?? []) {
        if (Math.abs(b.x - x) < b.w / 2 + hw && Math.abs(b.z - z) < b.d / 2 + hd) return true;
      }
    }
    return false;
  }

  lowAdd(b) {
    this.lowGrid ??= new Map();
    const k = `${Math.floor(b.x / 50)},${Math.floor(b.z / 50)}`;
    if (!this.lowGrid.has(k)) this.lowGrid.set(k, []);
    this.lowGrid.get(k).push(b);
  }

  onGolf(x, z) {
    return this.golf().some((g) => ((x - g.x) / g.rx) ** 2 + ((z - g.z) / g.rz) ** 2 < 1);
  }

  golf() {
    return [
      { x: -1100, z: -8600, rx: 420, rz: 650 },
      { x: -700, z: -9900, rx: 300, rz: 280 },
      { x: -2300, z: -4200, rx: 380, rz: 500 },
    ];
  }

  buildTrees() {
    const P = new THREE.Vector3(), N = new THREE.Vector3();
    for (let s = 0; s < this.highway.length; s += 32) {
      pathAt(this.highway, s, P, N);
      for (const side of [-1, 1]) this.trees.push({ x: P.x + N.x * side * (HIGHWAY.width / 2 + 6), z: P.z + N.z * side * (HIGHWAY.width / 2 + 6), s: 0.9 });
      this.trees.push({ x: P.x, z: P.z, s: 0.7 });     // median
    }
    for (let s = 0; s < this.canal.length; s += 22) {
      pathAt(this.canal, s, P, N);
      for (const side of [-1, 1]) this.trees.push({ x: P.x + N.x * side * (MARINA.canalWidth / 2 + 7), z: P.z + N.z * side * (MARINA.canalWidth / 2 + 7), s: 0.9 });
    }
    const L = DOWNTOWN.lake;
    for (let a = 0; a < Math.PI * 2; a += 0.12) this.trees.push({ x: L.x + Math.cos(a) * (L.rx + 18), z: L.z + Math.sin(a) * (L.rz + 18), s: 1 });
    // Lawn edge around each vertiport site: a loose line of palms (sites have their own planters).
    for (const v of this.vertiportSites ?? []) {
      const per = 2 * (v.x1 - v.x0 + v.z1 - v.z0) + 160;
      for (let d = 0; d < per; d += 16) {
        const w = v.x1 - v.x0 + 40, h = v.z1 - v.z0 + 40;
        let x, z;
        if (d < w) { x = v.x0 - 20 + d; z = v.z0 - 20; }
        else if (d < w + h) { x = v.x1 + 20; z = v.z0 - 20 + (d - w); }
        else if (d < 2 * w + h) { x = v.x1 + 20 - (d - w - h); z = v.z1 + 20; }
        else { x = v.x0 - 20; z = v.z1 + 20 - (d - 2 * w - h); }
        if (z < v.z0 - 10 && v.key === 'airport' && Math.abs(x) < 60) continue;   // keep the departure side open
        this.trees.push({ x, z, s: 0.9, y: v.base });
      }
    }
  }

  // --- Airport --------------------------------------------------------------------------------

  buildAirport() {
    const A = AIRPORT;
    const g = this.group;
    // Runway (texture: u across, v along x).
    const rw = canvasTex(256, (ctx, w, h) => {
      ctx.fillStyle = '#35373a'; ctx.fillRect(0, 0, w, h);
      speckle(ctx, w, h, 12);
      ctx.fillStyle = '#f2f2ef';
      ctx.fillRect(6, 0, 4, h); ctx.fillRect(w - 10, 0, 4, h);                // edge lines
      for (let y = 0; y < h; y += 96) ctx.fillRect(w / 2 - 2, y, 4, 50);       // centreline dashes
      for (const end of [0, 1]) {                                              // threshold bars
        const y0 = end ? h - 70 : 10;
        for (let i = 0; i < 8; i++) { const x = 22 + i * 13 + (i >= 4 ? 30 : 0); ctx.fillRect(x, y0, 8, 60); }
      }
      ctx.font = 'bold 40px Arial'; ctx.textAlign = 'center';
      ctx.save(); ctx.translate(w / 2, 120); ctx.fillText('12', 0, 0); ctx.restore();
      ctx.save(); ctx.translate(w / 2, h - 110); ctx.rotate(Math.PI); ctx.fillText('30', 0, 0); ctx.restore();
    }, { w: 256, h: 4096, wrap: false });
    const runway = new THREE.Mesh(new THREE.PlaneGeometry(A.runway.width, A.runway.x1 - A.runway.x0), new THREE.MeshStandardMaterial({ map: rw, roughness: 0.92, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }));
    runway.rotation.set(-Math.PI / 2, 0, Math.PI / 2);
    runway.position.set((A.runway.x0 + A.runway.x1) / 2, 0.04, A.runway.z);
    runway.receiveShadow = true;
    g.add(runway);
    const twyTex = canvasTex(64, (ctx, w, h) => {
      ctx.fillStyle = '#3b3d40'; ctx.fillRect(0, 0, w, h); speckle(ctx, w, h, 12);
      ctx.fillStyle = '#e8b62c'; ctx.fillRect(w / 2 - 1, 0, 2, h);
    }, { w: 64, h: 256 });
    const twyMat = new THREE.MeshStandardMaterial({ map: twyTex, roughness: 0.92, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
    const twyLen = A.runway.x1 - A.runway.x0 - 200;
    twyTex.repeat.set(1, twyLen / 60);
    const twy = new THREE.Mesh(new THREE.PlaneGeometry(A.taxiway.width, twyLen), twyMat);
    twy.rotation.set(-Math.PI / 2, 0, Math.PI / 2);
    twy.position.set((A.runway.x0 + A.runway.x1) / 2, 0.04, A.taxiway.z);
    g.add(twy);
    for (const x of [A.runway.x0 + 160, -900, -300, 300, A.runway.x1 - 160]) {
      const c = new THREE.Mesh(new THREE.PlaneGeometry(A.taxiway.width, A.runway.z - A.taxiway.z), twyMat);
      c.rotation.x = -Math.PI / 2;
      c.position.set(x, 0.045, (A.runway.z + A.taxiway.z) / 2);
      g.add(c);
    }
    // Terminal apron (concrete).
    const conc = concreteTexture();
    conc.repeat.set(1600 / 20, 420 / 20);
    const apron = new THREE.Mesh(new THREE.PlaneGeometry(1600, 420), new THREE.MeshStandardMaterial({ map: conc, roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 }));
    apron.rotation.x = -Math.PI / 2;
    apron.position.set((A.terminal.x0 + A.terminal.x1) / 2 + 50, 0.03, 780);
    apron.receiveShadow = true;
    g.add(apron);

    // Terminal: long glass hall under a curved white roof, piers out to the stands.
    const T = A.terminal;
    const len = T.x1 - T.x0;
    (this.styleGeos.glassSilver ??= []).push(boxTower((T.x0 + T.x1) / 2, T.z, len, T.depth, 0, T.height, 0));
    const roofMat = new THREE.MeshStandardMaterial({ color: 0xeef0f1, roughness: 0.45, metalness: 0.2 });
    const roofGeo = new THREE.CylinderGeometry(T.depth * 0.75, T.depth * 0.75, len + 30, 40, 1, false, -Math.PI / 2, Math.PI);
    roofGeo.rotateZ(Math.PI / 2);
    roofGeo.scale(1, 0.22, 1);
    const roof = new THREE.Mesh(roofGeo, roofMat);
    roof.position.set((T.x0 + T.x1) / 2, T.height, T.z);
    g.add(roof);
    this.lowrise.push({ x: (T.x0 + T.x1) / 2, z: T.z, w: len + 30, d: T.depth * 1.5, h: T.height + T.depth * 0.75 * 0.22, rot: 0, kind: 'terminal', y0: 0, skipMesh: true });
    for (const px of A.piers) {
      (this.styleGeos.glassSilver ??= []).push(boxTower(px, (T.z + A.taxiway.z - 60) / 2 + 20, 30, A.taxiway.z - 60 - T.z - 40, 0, 14, 0));
      this.lowrise.push({ x: px, z: (T.z + A.taxiway.z - 60) / 2 + 20, w: 34, d: A.taxiway.z - 60 - T.z - 36, h: 15.2, rot: 0, kind: 'terminal', y0: 0, skipMesh: true });
      const pr = new THREE.Mesh(new THREE.BoxGeometry(34, 1.2, A.taxiway.z - 60 - T.z - 36), roofMat);
      pr.position.set(px, 14.6, (T.z + A.taxiway.z - 60) / 2 + 20);
      g.add(pr);
    }
    // Parked airliners at the piers (instanced).
    const planes = [];
    for (const px of A.piers) for (const s of [-1, 1]) for (const zz of [760, 880]) planes.push([px + s * 52, zz, s > 0 ? -Math.PI / 2 : Math.PI / 2]);
    planes.push([700, 1000, Math.PI / 2 + 0.02]);     // one taxiing
    const al = new THREE.InstancedMesh(airlinerGeometry(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.15 }), planes.length);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion();
    planes.forEach(([x, z, r], i) => { q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), r); m.compose(new THREE.Vector3(x, 0, z), q, new THREE.Vector3(1, 1, 1)); al.setMatrixAt(i, m); });
    g.add(al);
    // Control tower.
    const tw = A.tower;
    const twMat = new THREE.MeshStandardMaterial({ color: 0xe9e6df, roughness: 0.6 });
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(5, 7, tw.height, 20), twMat);
    shaft.position.set(tw.x, tw.height / 2, tw.z);
    const cab = new THREE.Mesh(new THREE.CylinderGeometry(13, 10, 9, 24), new THREE.MeshStandardMaterial({ color: 0x1d2a33, roughness: 0.1, metalness: 0.7 }));
    cab.position.set(tw.x, tw.height + 4.5, tw.z);
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(9, 14, 3, 24), twMat);
    cap.position.set(tw.x, tw.height + 10.5, tw.z);
    g.add(shaft, cab, cap);
    this.lowrise.push({ x: tw.x, z: tw.z, w: 26, d: 26, h: tw.height + 12, rot: 0, kind: 'tower', y0: 0, skipMesh: true });
    // Hangars.
    const hMat = new THREE.MeshStandardMaterial({ color: 0xcfd2d4, roughness: 0.55, metalness: 0.3 });
    for (const [hx, hz] of A.hangars) {
      const hg = new THREE.CylinderGeometry(36, 36, 90, 24, 1, false, -Math.PI / 2, Math.PI);
      hg.rotateX(Math.PI / 2);
      hg.scale(1, 0.55, 1);
      const h = new THREE.Mesh(hg, hMat);
      h.position.set(hx, 0, hz);
      g.add(h);
      this.lowrise.push({ x: hx, z: hz, w: 72, d: 90, h: 20, rot: 0, kind: 'hangar', y0: 0, skipMesh: true });
    }
  }

  // --- Vertiports -----------------------------------------------------------------------------

  /**
   * Vertiports: a marked apron with the pads, a glass terminal under a white canopy with a
   * covered walkway, grass borders with palms in planters, light poles, a perimeter fence and
   * (where there is room) a car park and an access road. Layout per site below; pads stay
   * where layout.js puts them and every approach side is kept free of anything tall.
   */
  buildVertiports() {
    const g = this.group;
    this.aprons = [];
    const DESIGN = {
      airport: { w: 64, d: 112, cz: 23, terminal: 'west', tLen: 46, tDepth: 18, tH: 8, carPark: 'west', road: [[-136, 25], [-420, 25], [-640, -190], [-790, -548]] },
      marina: { w: 50, d: 50, terminal: 'north', tLen: 30, tDepth: 12, tH: 6, carPark: 'east' },
      palm: { w: 56, d: 44, terminal: 'east', tLen: 26, tDepth: 12, tH: 6 },
      downtown: { w: 50, d: 50, terminal: 'west', tLen: 30, tDepth: 12, tH: 6, carPark: 'south' },
    };
    const glass = new THREE.MeshPhysicalMaterial({ color: 0x24333e, roughness: 0.06, metalness: 0.55, clearcoat: 1, clearcoatRoughness: 0.05 });
    const white = new THREE.MeshStandardMaterial({ color: 0xf1f0ec, roughness: 0.45, metalness: 0.15 });
    const steel = new THREE.MeshStandardMaterial({ color: 0x9aa0a6, roughness: 0.4, metalness: 0.7 });
    const planterMat = new THREE.MeshStandardMaterial({ color: 0xcfc8ba, roughness: 0.85 });
    const grassTex = grassTexture();
    const grassMat = new THREE.MeshStandardMaterial({ map: grassTex, roughness: 0.95, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -3 });
    const fenceTex = fenceTexture();
    const fenceMat = new THREE.MeshStandardMaterial({ map: fenceTex, alphaTest: 0.35, side: THREE.DoubleSide, roughness: 0.6, metalness: 0.4 });
    const poles = new GeoBuilder(), planters = new GeoBuilder(), fence = [];
    const greyC = new THREE.Color(0xa5abb1), headC = new THREE.Color(0xdfe3e6), planterC = new THREE.Color(0xffffff);

    for (const [key, v] of Object.entries(VERTIPORTS)) {
      const D = DESIGN[key] ?? { w: v.apron, d: v.apron, terminal: 'north', tLen: 26, tDepth: 10, tH: 5 };
      const base = v.base ?? 0;
      const cx = v.x, cz = D.cz != null ? v.z + D.cz : v.z;
      const pads = PADS.filter((p) => Math.abs(p.x - cx) < D.w / 2 && Math.abs(p.z - cz) < D.d / 2).map((p) => [p.x - cx, p.z - cz, p.radius]);

      // Apron (marked concrete).
      const apMat = new THREE.MeshStandardMaterial({ map: apronTexture(D.w, D.d, { pads, walk: D.terminal }), roughness: 0.88 });
      const ap = new THREE.Mesh(new THREE.BoxGeometry(D.w, 0.04, D.d), apMat);
      ap.position.set(cx, base, cz);
      ap.receiveShadow = true;
      g.add(ap);
      this.aprons.push({ x: cx, z: cz, sx: D.w, sz: D.d, base });

      // Site layout: the terminal on one side, car park beyond it (or on its own side).
      const side = { west: [-1, 0], east: [1, 0], north: [0, -1], south: [0, 1] };
      const [tx, tz] = side[D.terminal];
      const G = 7;                                                   // grass border width
      const along = tx !== 0;                                        // terminal long side runs along z
      const tcx = cx + tx * (D.w / 2 + G + D.tDepth / 2), tcz = cz + tz * (D.d / 2 + G + D.tDepth / 2);
      const tw = along ? D.tDepth : D.tLen, td = along ? D.tLen : D.tDepth;
      // Terminal: glass hall, white canopy roof on slender columns, covered walkway to the apron.
      const hall = new THREE.Mesh(new THREE.BoxGeometry(tw, D.tH, td), glass);
      hall.position.set(tcx, base + D.tH / 2, tcz);
      const roof = new THREE.Mesh(new THREE.BoxGeometry(tw + 8, 0.6, td + 8), white);
      roof.position.set(tcx, base + D.tH + 0.6, tcz);
      const plinth = new THREE.Mesh(new THREE.BoxGeometry(tw + 2, 0.5, td + 2), planterMat);
      plinth.position.set(tcx, base + 0.25, tcz);
      g.add(hall, roof, plinth);
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
        poles.box(tcx + sx * (tw / 2 + 3), tcz + sz * (td / 2 + 3), 0.35, 0.35, base, D.tH + 0.3, 0, { w: 1, h: 1 }, greyC, greyC);
      }
      // Covered walkway: canopy from the terminal face to the apron edge.
      const wlen = G + 1;
      const wx = tcx - tx * (tw / 2 + wlen / 2), wz = tcz - tz * (td / 2 + wlen / 2);
      const walk = new THREE.Mesh(new THREE.BoxGeometry(along ? wlen : 4, 0.3, along ? 4 : wlen), white);
      walk.position.set(wx, base + 3.2, wz);
      g.add(walk);
      for (const k of [-1, 1]) poles.box(wx + (along ? 0 : k * 1.8), wz + (along ? k * 1.8 : 0), 0.18, 0.18, base, 3.1, 0, { w: 1, h: 1 }, greyC, greyC);
      this.lowrise.push({ x: tcx, z: tcz, w: tw + 8, d: td + 8, h: D.tH + 1, rot: 0, kind: 'terminal', y0: base, skipMesh: true });

      // Grass border (four strips) with planters and palms; planters along the terminal front.
      const strips = [
        [cx, cz - D.d / 2 - G / 2, D.w + 2 * G, G], [cx, cz + D.d / 2 + G / 2, D.w + 2 * G, G],
        [cx - D.w / 2 - G / 2, cz, G, D.d], [cx + D.w / 2 + G / 2, cz, G, D.d],
      ];
      for (const [sx, sz, sw, sd] of strips) {
        const gr = new THREE.Mesh(new THREE.PlaneGeometry(sw, sd), grassMat);
        gr.rotation.x = -Math.PI / 2;
        gr.position.set(sx, base + 0.03, sz);
        gr.receiveShadow = true;
        g.add(gr);
      }
      grassTex.repeat.set(1, 1);
      const ring = [];
      for (let t = 0; t < 1; t += 1 / Math.round((D.w + D.d) / 9)) {
        // walk around the grass border perimeter
        const P = 2 * (D.w + D.d), d = t * P;
        let px, pz;
        if (d < D.w) { px = cx - D.w / 2 + d; pz = cz - D.d / 2 - G / 2; }
        else if (d < D.w + D.d) { px = cx + D.w / 2 + G / 2; pz = cz - D.d / 2 + (d - D.w); }
        else if (d < 2 * D.w + D.d) { px = cx + D.w / 2 - (d - D.w - D.d); pz = cz + D.d / 2 + G / 2; }
        else { px = cx - D.w / 2 - G / 2; pz = cz + D.d / 2 - (d - 2 * D.w - D.d); }
        ring.push([px, pz]);
      }
      ring.forEach(([px, pz], i) => {
        if (i % 2 === 0) {
          // Light pole: mast + head.
          poles.box(px, pz, 0.22, 0.22, base, 8, 0, { w: 1, h: 1 }, greyC, greyC);
          poles.box(px, pz, 1.4, 0.5, base + 8, 0.25, 0, { w: 1, h: 1 }, headC, headC);
        } else {
          planters.box(px, pz, 2.2, 2.2, base, 0.7, 0, { w: 1, h: 1 }, planterC, planterC);
          this.trees.push({ x: px, z: pz, s: 0.75, y: base + 0.7 });
        }
      });
      // Palms in planters along the terminal's landside face.
      for (let k = -2; k <= 2; k++) {
        const px = tcx + tx * (tw / 2 + 6) + (along ? 0 : k * (tw / 5)), pz = tcz + tz * (td / 2 + 6) + (along ? k * (td / 5) : 0);
        planters.box(px, pz, 2.2, 2.2, base, 0.7, 0, { w: 1, h: 1 }, planterC, planterC);
        this.trees.push({ x: px, z: pz, s: 0.8, y: base + 0.7 });
      }

      // Car park.
      let site = { x0: cx - D.w / 2 - G, x1: cx + D.w / 2 + G, z0: cz - D.d / 2 - G, z1: cz + D.d / 2 + G };
      const grow = (x0, x1, z0, z1) => { site = { x0: Math.min(site.x0, x0), x1: Math.max(site.x1, x1), z0: Math.min(site.z0, z0), z1: Math.max(site.z1, z1) }; };
      grow(tcx - tw / 2 - 10, tcx + tw / 2 + 10, tcz - td / 2 - 10, tcz + td / 2 + 10);
      if (D.carPark) {
        const [ox, oz] = side[D.carPark];
        const cw = ox !== 0 ? 70 : 60, cd = ox !== 0 ? (key === 'airport' ? 84 : 48) : 40;
        const from = D.carPark === D.terminal ? (ox ? tcx + ox * (tw / 2 + 12) : tcz + oz * (td / 2 + 12)) : (ox ? cx + ox * (D.w / 2 + G + 2) : cz + oz * (D.d / 2 + G + 2));
        const ccx = ox ? from + ox * cw / 2 : cx, ccz = oz ? from + oz * cd / 2 : (key === 'airport' ? cz : cz);
        const cpw = ox ? cw : cw, cpd = ox ? cd : cd;
        const cp = new THREE.Mesh(new THREE.PlaneGeometry(cpw, cpd), new THREE.MeshStandardMaterial({ map: carParkTexture(cpw, cpd), roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -3 }));
        cp.rotation.x = -Math.PI / 2;
        cp.position.set(ccx, base + 0.03, ccz);
        cp.receiveShadow = true;
        g.add(cp);
        grow(ccx - cpw / 2, ccx + cpw / 2, ccz - cpd / 2, ccz + cpd / 2);
        // Parked cars in the bays (rows along x, 2.6 m bays, 5 m deep, 7 m aisles).
        const rnd = this.rnd;
        for (let zr = 3; zr + 17 <= cpd; zr += 17) {
          for (const [rowZ, facing] of [[zr + 2.5, 0], [zr + 14.5, Math.PI]]) {
            for (let xb = 3; xb + 2.6 <= cpw - 3; xb += 2.6) {
              if (rnd() < 0.35) continue;
              this.parked.push({ x: ccx - cpw / 2 + xb + 1.3, z: ccz - cpd / 2 + rowZ, rot: facing, y: base });
            }
          }
        }
        this.carParkSites = (this.carParkSites ?? []).concat([{ x: ccx, z: ccz, w: cpw, d: cpd }]);
      }
      // Access road toward the highway.
      if (D.road) {
        const path = samplePath(D.road, 6);
        this.localRoads.push({ path, width: 16 });
      }
      // Perimeter fence (chain-link panels) around the airside part (apron + grass).
      const fx0 = cx - D.w / 2 - G - 1, fx1 = cx + D.w / 2 + G + 1, fz0 = cz - D.d / 2 - G - 1, fz1 = cz + D.d / 2 + G + 1;
      const fenceSide = (ax, az, bx, bz, gapAt) => {
        const L = Math.hypot(bx - ax, bz - az);
        for (let d = 0; d < L - 0.01; d += 3) {
          const t0 = d / L, t1 = Math.min(d + 3, L) / L;
          const mx = ax + (bx - ax) * (t0 + t1) / 2, mz = az + (bz - az) * (t0 + t1) / 2;
          if (gapAt && Math.hypot(mx - gapAt[0], mz - gapAt[1]) < 6) continue;
          fence.push([ax + (bx - ax) * t0, az + (bz - az) * t0, ax + (bx - ax) * t1, az + (bz - az) * t1, base]);
        }
      };
      const gap = [cx + tx * (D.w / 2 + G + 1), cz + tz * (D.d / 2 + G + 1)];
      fenceSide(fx0, fz0, fx1, fz0, tz < 0 ? [wx, fz0] : null);
      fenceSide(fx1, fz0, fx1, fz1, tx > 0 ? [fx1, wz] : null);
      fenceSide(fx1, fz1, fx0, fz1, tz > 0 ? [wx, fz1] : null);
      fenceSide(fx0, fz1, fx0, fz0, tx < 0 ? [fx0, wz] : null);
      void gap;
      this.reserved.push({ x0: site.x0 - 6, x1: site.x1 + 6, z0: site.z0 - 6, z1: site.z1 + 6 });
      this.vertiportSites = (this.vertiportSites ?? []).concat([{ key, ...site, base }]);
    }

    // Batched site furniture.
    const poleMesh = new THREE.Mesh(poles.build(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.6 }));
    poleMesh.name = 'vertiport-poles';
    const planterMesh = new THREE.Mesh(planters.build(), new THREE.MeshStandardMaterial({ color: 0xcfc8ba, vertexColors: true, roughness: 0.85 }));
    planterMesh.name = 'vertiport-planters';
    g.add(poleMesh, planterMesh);
    {
      const pos = [], uv = [], idx = [];
      for (const [ax, az, bx, bz, b] of fence) {
        const k = pos.length / 3, L = Math.hypot(bx - ax, bz - az) / 3;
        pos.push(ax, b, az, bx, b, bz, bx, b + 2, bz, ax, b + 2, az);
        uv.push(0, 0, L, 0, L, 1, 0, 1);
        idx.push(k, k + 1, k + 2, k, k + 2, k + 3);
      }
      const fg = new THREE.BufferGeometry();
      fg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      fg.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      fg.setIndex(idx);
      fg.computeVertexNormals();
      const fm = new THREE.Mesh(fg, fenceMat);
      fm.name = 'vertiport-fence';
      g.add(fm);
    }

    // Pads with edge lights.
    const lightGeo = new THREE.CylinderGeometry(0.09, 0.11, 0.08, 10);
    const lightMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0x30ff6a).multiplyScalar(2.2), toneMapped: false });
    for (const p of PADS) {
      const sideMat = new THREE.MeshStandardMaterial({ color: 0x8f8d88, roughness: 0.9 });
      const top = new THREE.MeshStandardMaterial({ map: padTexture(p.name), roughness: 0.85 });
      const pad = new THREE.Mesh(new THREE.CylinderGeometry(p.radius, p.radius + 0.1, p.height, 96), [sideMat, top, sideMat]);
      pad.position.set(p.x, (p.base ?? 0) + p.height / 2, p.z);
      pad.receiveShadow = true;
      g.add(pad);
      const lights = new THREE.InstancedMesh(lightGeo, lightMat, 16);
      const m = new THREE.Matrix4();
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * Math.PI * 2;
        m.makeTranslation(p.x + Math.cos(a) * (p.radius + 0.6), (p.base ?? 0) + 0.06, p.z + Math.sin(a) * (p.radius + 0.6));
        lights.setMatrixAt(i, m);
      }
      g.add(lights);
    }
    // Windsock at the airport vertiport (on the east grass border).
    const A = VERTIPORTS.airport;
    const wsx = A.x + DESIGN.airport.w / 2 + 3.5, wsz = A.z + 8;
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.07, 6, 10), steel);
    pole.position.set(wsx, 3, wsz);
    const sockTex = canvasTex(256, (ctx, w, h) => { for (let i = 0; i < 5; i++) { ctx.fillStyle = i % 2 ? '#f2f2f2' : '#f06a12'; ctx.fillRect(0, (i * h) / 5, w, h / 5); } });
    const sock = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.2, 2.6, 20, 1, true), new THREE.MeshStandardMaterial({ map: sockTex, side: THREE.DoubleSide, roughness: 0.8 }));
    sock.rotation.z = Math.PI / 2 - 0.3;
    sock.position.set(wsx + 1.3, 5.5, wsz);
    for (const o of [pole, sock]) { o.castShadow = true; g.add(o); }
  }

  // --- Ground, water, roads -------------------------------------------------------------------

  /** Macro ground texture: sand, districts, streets, beach, golf, shading under buildings. */
  groundTexture() {
    const R = LAND_BOUNDS;
    const W = 2048, H = 4096;
    const sx = W / (R.maxX - R.minX), sz = H / (R.maxZ - R.minZ);
    const X = (x) => (x - R.minX) * sx, Y = (z) => (1 - (z - R.minZ) / (R.maxZ - R.minZ)) * H;
    const rnd = mulberry32(77);
    return canvasTex(W, (ctx) => {
      ctx.fillStyle = '#cdb590';
      ctx.fillRect(0, 0, W, H);
      blotches(ctx, W, H, 160, 'rgba(176,146,104,0.22)', 40, 220, rnd);
      blotches(ctx, W, H, 120, 'rgba(232,214,180,0.2)', 40, 200, rnd);
      // Urban districts.
      const district = (x0, x1, z0, z1, col) => {
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.roundRect(X(x0), Y(z1), X(x1) - X(x0), Y(z0) - Y(z1), 40);
        ctx.fill();
      };
      district(-2700, 1600, -2700, 300, 'rgba(160,152,138,0.55)');
      district(-3900, -1400, -7100, -2500, 'rgba(176,166,146,0.5)');
      district(-1800, 1300, -10500, -2500, 'rgba(150,145,138,0.6)');
      district(-4600, -2500, -2700, 1900, 'rgba(168,158,140,0.4)');
      // Street grid.
      ctx.strokeStyle = 'rgba(120,116,110,0.32)';
      ctx.lineWidth = 2.2;
      for (let x = -4400; x < 1500; x += 130) { ctx.beginPath(); ctx.moveTo(X(x), Y(1800)); ctx.lineTo(X(x), Y(-10500)); ctx.stroke(); }
      for (let z = 1800; z > -10500; z -= 130) { ctx.beginPath(); ctx.moveTo(X(-4400), Y(z)); ctx.lineTo(X(Math.min(1500, coastX(z) - 60)), Y(z)); ctx.stroke(); }
      // Airport zone: sand-coloured airfield with grass-free infield.
      ctx.fillStyle = 'rgba(196,182,150,0.9)';
      ctx.fillRect(X(-2500), Y(1500), X(1600) - X(-2500), Y(250) - Y(1500));
      // Golf courses (green, with lakes).
      for (const gc of this.golf()) {
        ctx.fillStyle = '#6f9150';
        ctx.beginPath(); ctx.ellipse(X(gc.x), Y(gc.z), gc.rx * sx, gc.rz * sz, 0.3, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#86a862';
        for (let i = 0; i < 9; i++) {
          ctx.beginPath();
          ctx.ellipse(X(gc.x + (rnd() - 0.5) * gc.rx * 1.3), Y(gc.z + (rnd() - 0.5) * gc.rz * 1.3), 40 * sx, 110 * sz, rnd() * 3, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      // Beach band along the coast.
      ctx.strokeStyle = '#e9dcc0';
      ctx.lineWidth = 60 * sx;
      ctx.beginPath();
      for (let z = R.maxZ; z >= R.minZ; z -= 40) ctx.lineTo(X(coastX(z) - 25), Y(z));
      ctx.stroke();
      // Palm island: sand with gardens.
      ctx.fillStyle = '#e3d4b4';
      const { shapes, fronds, crescent } = this.palm;
      for (const s of shapes) { ctx.beginPath(); s.poly.forEach(([x, z], i) => (i ? ctx.lineTo(X(x), Y(z)) : ctx.moveTo(X(x), Y(z)))); ctx.closePath(); ctx.fill(); }
      ctx.strokeStyle = '#e3d4b4';
      ctx.lineCap = 'round';
      for (const f of fronds) { ctx.lineWidth = f.w * sx * 1.2; ctx.beginPath(); ctx.moveTo(X(f.ax), Y(f.az)); ctx.lineTo(X(f.bx), Y(f.bz)); ctx.stroke(); }
      ctx.strokeStyle = 'rgba(110,140,80,0.8)';
      for (const f of fronds) { ctx.lineWidth = f.w * sx * 0.25; ctx.beginPath(); ctx.moveTo(X(f.ax), Y(f.az)); ctx.lineTo(X(f.bx), Y(f.bz)); ctx.stroke(); }
      ctx.lineWidth = crescent.w * sx * 1.2;
      ctx.strokeStyle = '#e3d4b4';
      ctx.beginPath();
      for (let a = crescent.a0; a <= crescent.a1; a += 0.02) ctx.lineTo(X(crescent.x + Math.cos(a) * crescent.r), Y(crescent.z + Math.sin(a) * crescent.r));
      ctx.stroke();
      // Parks, villa gardens and pools; lawns around the vertiport sites.
      ctx.fillStyle = '#76984f';
      for (const pk of this.parks ?? []) ctx.fillRect(X(pk.x - pk.s / 2), Y(pk.z + pk.s / 2), pk.s * sx, pk.s * sz);
      ctx.fillStyle = 'rgba(112,142,78,0.55)';
      for (const b of this.lowrise) if (b.kind === 'villa') ctx.fillRect(X(b.x - b.w * 0.95), Y(b.z + b.d * 0.95), b.w * 1.9 * sx, b.d * 1.9 * sz);
      ctx.fillStyle = '#3fb6c9';
      for (const pl of this.pools) ctx.fillRect(X(pl.x) - 2.2 * sx, Y(pl.z) - 4 * sz, 4.4 * sx, 8 * sz);
      ctx.fillStyle = 'rgba(112,145,78,0.85)';
      for (const v of this.vertiportSites ?? []) ctx.fillRect(X(v.x0 - 20), Y(v.z1 + 20), (v.x1 - v.x0 + 40) * sx, (v.z1 - v.z0 + 40) * sz);
      // Soft shading under towers and low-rise buildings (stands in for ambient occlusion).
      for (const t of this.towers) {
        const r = (t.r * 1.6 + Math.min(t.h, 300) * 0.08) * sx;
        const gr = ctx.createRadialGradient(X(t.x), Y(t.z), 0, X(t.x), Y(t.z), r);
        gr.addColorStop(0, 'rgba(40,36,32,0.55)');
        gr.addColorStop(1, 'rgba(40,36,32,0)');
        ctx.fillStyle = gr;
        ctx.fillRect(X(t.x) - r, Y(t.z) - r, 2 * r, 2 * r);
      }
      ctx.fillStyle = 'rgba(60,55,48,0.22)';
      for (const b of this.lowrise) ctx.fillRect(X(b.x) - b.w * 0.7 * sx, Y(b.z) - b.d * 0.7 * sz, b.w * 1.4 * sx, b.d * 1.4 * sz);
    }, { w: W, h: H, wrap: false });
  }

  buildLand() {
    const g = this.group;
    const coast = [];
    for (let z = LAND_FAR.maxZ; z >= LAND_FAR.minZ; z -= z > 6000 || z < -14000 ? 1000 : 40) coast.push([coastX(z), z]);
    const outline = [[LAND_FAR.minX, LAND_FAR.maxZ], ...coast, [LAND_FAR.minX, LAND_FAR.minZ]];
    const landGeo = planarUV(flatShape(outline, 0), LAND_BOUNDS);
    const macro = this.groundTexture();
    macro.wrapS = macro.wrapT = THREE.ClampToEdgeWrapping;
    const detail = sandTexture();
    const landMat = addDetail(new THREE.MeshStandardMaterial({ map: macro, roughness: 0.95 }), detail, 28, 0.45);
    const land = new THREE.Mesh(landGeo, landMat);
    land.receiveShadow = true;
    land.name = 'land';
    g.add(land);
    this.landMat = landMat;

    // Palm island land (slightly above the sea; drawn over it with a depth offset).
    const { shapes, fronds, crescent } = this.palm;
    const geos = shapes.map((s) => flatShape(s.poly, 0.5));
    for (const f of fronds) {
      const len = Math.hypot(f.bx - f.ax, f.bz - f.az);
      const ux = (f.bx - f.ax) / len, uz = (f.bz - f.az) / len;
      const nx = -uz * f.w / 2, nz = ux * f.w / 2;
      const poly = [[f.ax + nx, f.az + nz], [f.bx + nx, f.bz + nz]];
      for (let a = 0; a <= Math.PI; a += Math.PI / 8) {
        const c = Math.cos(a), s = Math.sin(a);
        poly.push([f.bx + nx * c + ux * f.w / 2 * s, f.bz + nz * c + uz * f.w / 2 * s]);
      }
      poly.push([f.ax - nx, f.az - nz]);
      geos.push(flatShape(poly, 0.5));
    }
    const cres = [];
    for (let a = crescent.a0; a <= crescent.a1; a += 0.03) cres.push([crescent.x + Math.cos(a) * (crescent.r + crescent.w / 2), crescent.z + Math.sin(a) * (crescent.r + crescent.w / 2)]);
    for (let a = crescent.a1; a >= crescent.a0; a -= 0.03) cres.push([crescent.x + Math.cos(a) * (crescent.r - crescent.w / 2), crescent.z + Math.sin(a) * (crescent.r - crescent.w / 2)]);
    geos.push(flatShape(cres, 0.5));
    const palmGeo = planarUV(mergeGeometries(geos.map((x) => x.toNonIndexed())), LAND_BOUNDS);
    const palmMat = addDetail(new THREE.MeshStandardMaterial({ map: macro, roughness: 0.95, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -6 }), detail, 28, 0.45);
    const palm = new THREE.Mesh(palmGeo, palmMat);
    palm.receiveShadow = true;
    g.add(palm);
  }

  /** Sea colour by distance from the shore (turquoise shallows → deep blue), lagoon around the palm. */
  seaTexture() {
    const R = BOUNDS;
    const W = 1024, H = 1024;
    const X = (x) => ((x - R.minX) / (R.maxX - R.minX)) * W, Y = (z) => (1 - (z - R.minZ) / (R.maxZ - R.minZ)) * H;
    return canvasTex(W, (ctx) => {
      const img = ctx.createImageData(W, H);
      const shallow = [52, 160, 160], mid = [26, 112, 140], deep = [16, 70, 104], inland = [26, 96, 112];
      for (let j = 0; j < H; j++) {
        const z = R.minZ + (1 - (j + 0.5) / H) * (R.maxZ - R.minZ);
        const cx = coastX(z);
        for (let i = 0; i < W; i++) {
          const x = R.minX + ((i + 0.5) / W) * (R.maxX - R.minX);
          const d = x - cx;
          let c;
          if (d < 0) c = inland;
          else {
            const t1 = Math.min(d / 350, 1), t2 = Math.min(Math.max((d - 350) / 2500, 0), 1);
            c = [0, 1, 2].map((k) => shallow[k] + (mid[k] - shallow[k]) * t1 + (deep[k] - mid[k]) * t2);
          }
          const p = (j * W + i) * 4;
          img.data[p] = c[0]; img.data[p + 1] = c[1]; img.data[p + 2] = c[2]; img.data[p + 3] = 255;
        }
      }
      ctx.putImageData(img, 0, 0);
      // Shallow lagoon around the palm island.
      const P = PALM;
      const gr = ctx.createRadialGradient(X(P.x0 + 900), Y(P.z), 0, X(P.x0 + 900), Y(P.z), (P.crescentR + 250) / (R.maxX - R.minX) * W);
      gr.addColorStop(0, 'rgba(60,168,165,0.9)');
      gr.addColorStop(0.85, 'rgba(52,150,152,0.6)');
      gr.addColorStop(1, 'rgba(52,150,152,0)');
      ctx.fillStyle = gr;
      ctx.fillRect(0, 0, W, H);
    }, { w: W, h: H, wrap: false });
  }

  buildWater() {
    const g = this.group;
    const n1 = waterNormalTexture(512, 5);
    const n2 = waterNormalTexture(512, 9);
    n1.repeat.set(1, 1);
    n2.repeat.set(1, 1);
    const color = this.seaTexture();
    color.wrapS = color.wrapT = THREE.ClampToEdgeWrapping;
    // Normal maps tile in world space through a second UV set (metres / tile).
    const mat = new THREE.MeshPhysicalMaterial({
      map: color, roughness: 0.12, metalness: 0, ior: 1.33,
      normalMap: n1, normalScale: new THREE.Vector2(0.35, 0.35),
      clearcoat: 1, clearcoatRoughness: 0.05, clearcoatNormalMap: n2, clearcoatNormalScale: new THREE.Vector2(0.25, 0.25),
      envMapIntensity: 1.0,
    });
    n1.channel = 1;
    n2.channel = 1;
    this.waterTex = [n1, n2];
    const worldUV1 = (geo, tile) => {
      const p = geo.attributes.position;
      const uv = new Float32Array(p.count * 2);
      for (let i = 0; i < p.count; i++) { uv[i * 2] = p.getX(i) / tile; uv[i * 2 + 1] = p.getZ(i) / tile; }
      geo.setAttribute('uv1', new THREE.BufferAttribute(uv, 2));
      return geo;
    };
    // Sea: from the coast out to the horizon.
    const coast = [];
    for (let z = LAND_FAR.maxZ; z >= LAND_FAR.minZ; z -= z > 6000 || z < -14000 ? 1000 : 40) coast.push([coastX(z), z]);
    const seaGeo = flatShape([[SEA_FAR_X, LAND_FAR.maxZ], ...coast, [SEA_FAR_X, LAND_FAR.minZ]], SEA_LEVEL);
    planarUV(seaGeo, BOUNDS);
    worldUV1(seaGeo, 60);
    const sea = new THREE.Mesh(seaGeo, mat);
    sea.receiveShadow = true;
    sea.name = 'sea';
    g.add(sea);
    // Marina canal and the downtown lake: water laid over the land.
    const inlandMat = mat.clone();
    inlandMat.polygonOffset = true;
    inlandMat.polygonOffsetFactor = -2;
    inlandMat.polygonOffsetUnits = -6;
    inlandMat.normalMap = n1; inlandMat.clearcoatNormalMap = n2;
    const canalGeo = planarUV(ribbon(this.canal, MARINA.canalWidth, 0.03, 50), BOUNDS);
    worldUV1(canalGeo, 40);
    const L = DOWNTOWN.lake;
    const lake = [];
    for (let a = 0; a < Math.PI * 2; a += 0.08) lake.push([L.x + Math.cos(a) * L.rx, L.z + Math.sin(a) * L.rz]);
    const lakeGeo = planarUV(flatShape(lake, 0.03), BOUNDS);
    worldUV1(lakeGeo, 40);
    const inland = new THREE.Mesh(mergeGeometries([canalGeo.toNonIndexed(), lakeGeo.toNonIndexed()]), inlandMat);
    inland.receiveShadow = true;
    g.add(inland);
    // Quay walls along the canal.
    const quay = new THREE.MeshStandardMaterial({ color: 0xd8d2c4, roughness: 0.8 });
    for (const side of [-1, 1]) {
      const q = ribbon(this.canal, 3, 0.25, 20);
      const p = q.attributes.position;
      const P = new THREE.Vector3(), N = new THREE.Vector3();
      for (let i = 0; i < this.canal.pts.length; i++) {
        pathAt(this.canal, this.canal.cum[i], P, N);
        for (const k of [0, 1]) {
          const off = side * (MARINA.canalWidth / 2 + (k ? 1.5 : -1.5));
          p.setXYZ(i * 2 + k, P.x + N.x * off, 0.25, P.z + N.z * off);
        }
      }
      q.computeVertexNormals();
      const m = new THREE.Mesh(q, quay);
      m.material.polygonOffset = true; m.material.polygonOffsetFactor = -3; m.material.polygonOffsetUnits = -8;
      g.add(m);
    }
  }

  buildRoads() {
    const tex = canvasTex(256, (ctx, w, h) => {
      ctx.fillStyle = '#3a3c3f'; ctx.fillRect(0, 0, w, h);
      speckle(ctx, w, h, 14);
      ctx.fillStyle = '#b9b3a4'; ctx.fillRect(w / 2 - 6, 0, 12, h);           // median barrier
      ctx.fillStyle = '#efeee8';
      for (const side of [-1, 1]) {
        ctx.fillRect(w / 2 + side * 10 - 1, 0, 2, h);
        ctx.fillRect(w / 2 + side * (w / 2 - 6) - 1, 0, 2, h);
        for (let l = 1; l < 6; l++) {
          const x = w / 2 + side * (10 + l * ((w / 2 - 16) / 6));
          for (let y = 0; y < h; y += 64) ctx.fillRect(x - 1, y, 2, 28);
        }
      }
    }, { w: 256, h: 256 });
    const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
    const hw = new THREE.Mesh(ribbon(this.highway, HIGHWAY.width, 0.05, 32), mat);
    hw.receiveShadow = true;
    hw.name = 'highway';
    this.group.add(hw);
    this.buildStreets();
  }

  /**
   * Local streets (asphalt, centre dashes, kerbs and sidewalks) on the district grid around the
   * start and along the coast district, plus the vertiport access roads.
   */
  buildStreets() {
    const G = DubaiWorld.GRID, W = G.street;
    const tex = streetTexture();
    const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -5 });
    const B = new GeoBuilder();
    const white = new THREE.Color(1, 1, 1);
    const regions = [{ x0: -1900, x1: 1500, z0: -2650, z1: 260 }, { x0: -200, x1: 1300, z0: -7600, z1: -2650 }];
    const ok = (x, z) => {
      if (x > coastX(z) - 60) return false;
      if (x > -2500 && x < 1600 && z > 240) return false;
      if (distToPath(this.highway, x, z) < HIGHWAY.width / 2 + 10) return false;
      for (const q of this.reserved) if (x > q.x0 - 8 && x < q.x1 + 8 && z > q.z0 - 8 && z < q.z1 + 8) return false;
      if (this.onGolf(x, z)) return false;
      return true;
    };
    const P = new THREE.Vector3();
    const seg = (ax, az, bx, bz, y) => {
      const L = Math.hypot(bx - ax, bz - az), ux = (bx - ax) / L, uz = (bz - az) / L, nx = -uz * W / 2, nz = ux * W / 2;
      const v = L / 12;
      B.quad([ax - nx, y, az - nz], [ax + nx, y, az + nz], [bx + nx, y, bz + nz], [bx - nx, y, bz - nz], [[0, 0], [1, 0], [1, v], [0, v]], white, [0, 1, 0]);
    };
    let segs = 0;
    for (const R of regions) {
      const i0 = Math.ceil((R.x0 - G.x0) / G.step), i1 = Math.floor((R.x1 - G.x0) / G.step);
      const j0 = Math.ceil((G.z0 - R.z1) / G.step), j1 = Math.floor((G.z0 - R.z0) / G.step);
      for (let i = i0; i <= i1; i++) {
        const x = G.x0 + i * G.step;
        for (let j = j0; j < j1; j++) {
          const za = G.z0 - j * G.step, zb = za - G.step;
          if (ok(x, (za + zb) / 2) && ok(x, za) && ok(x, zb)) { seg(x, za, x, zb, 0.06); segs++; }
        }
      }
      for (let j = j0; j <= j1; j++) {
        const z = G.z0 - j * G.step;
        for (let i = i0; i < i1; i++) {
          const xa = G.x0 + i * G.step + W / 2, xb = xa + G.step - W;
          if (ok((xa + xb) / 2, z) && ok(xa, z) && ok(xb, z)) { seg(xa, z, xb, z, 0.06); segs++; }
        }
      }
    }
    const streets = new THREE.Mesh(B.build(), mat);
    streets.name = 'streets';
    streets.receiveShadow = true;
    this.group.add(streets);
    // Vertiport access roads.
    const roadMat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -7 });
    for (const rd of this.localRoads) {
      const m = new THREE.Mesh(ribbon(rd.path, rd.width, 0.07, 12), roadMat);
      m.name = 'access-road';
      m.receiveShadow = true;
      this.group.add(m);
      for (let s2 = 8; s2 < rd.path.length; s2 += 20) {
        const N = new THREE.Vector3();
        pathAt(rd.path, s2, P, N);
        for (const sd of [-1, 1]) this.trees.push({ x: P.x + N.x * sd * (rd.width / 2 + 3), z: P.z + N.z * sd * (rd.width / 2 + 3), s: 0.8 });
      }
    }
    this.streetSegments = segs;
  }

  static carGeometry() {
    const body = new THREE.BoxGeometry(1.9, 1.3, 4.5);
    body.translate(0, 0.75, 0);
    const cabin = new THREE.BoxGeometry(1.7, 0.6, 2.4);
    cabin.translate(0, 1.6, 0.2);
    return mergeGeometries([body, cabin]);
  }

  buildTraffic() {
    const geo = DubaiWorld.carGeometry();
    const n = 700;
    const mesh = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ roughness: 0.35, metalness: 0.4 }), n);
    const cols = [0xf2f2f2, 0xd8dadd, 0x1c1e22, 0x9ba1a8, 0x8a1d1d, 0x24436e, 0xe8e2d0];
    const c = new THREE.Color();
    this.cars = [];
    const rnd = this.rnd;
    for (let i = 0; i < n; i++) {
      const dir = i % 2 ? 1 : -1;
      const lane = 1 + Math.floor(rnd() * 5);
      this.cars.push({ s: rnd() * this.highway.length, dir, off: dir * (5 + lane * 3.6), v: 22 + rnd() * 12 - lane });
      mesh.setColorAt(i, c.setHex(cols[Math.floor(rnd() * cols.length)]));
    }
    mesh.frustumCulled = false;
    this.traffic = mesh;
    this.group.add(mesh);
    this._m = new THREE.Matrix4();
    this._p = new THREE.Vector3();
    this._n = new THREE.Vector3();
    this._q = new THREE.Quaternion();
    this.updateTraffic(0);
  }

  updateTraffic(dt) {
    const path = this.highway, L = path.length;
    const P = this._p, N = this._n, m = this._m, q = this._q, one = new THREE.Vector3(1, 1, 1);
    this.cars.forEach((car, i) => {
      car.s = (car.s + car.v * dt * car.dir + L) % L;
      pathAt(path, car.s, P, N);
      P.addScaledVector(N, car.off);
      q.setFromAxisAngle(_Y, Math.atan2(car.dir * N.z, -car.dir * N.x));   // car +Z along travel
      m.compose(P, q, one);
      this.traffic.setMatrixAt(i, m);
    });
    this.traffic.instanceMatrix.needsUpdate = true;
  }

  mergeTowers() {
    for (const [style, geos] of Object.entries(this.styleGeos)) {
      if (!geos.length) continue;
      const merged = mergeGeometries(geos.map((x) => (x.index ? x.toNonIndexed() : x)).map((x) => {
        if (!x.attributes.normal) x.computeVertexNormals();
        for (const k of Object.keys(x.attributes)) if (!['position', 'normal', 'uv'].includes(k)) x.deleteAttribute(k);
        return x;
      }));
      const mesh = new THREE.Mesh(merged, this.mats[style]);
      mesh.name = `towers-${style}`;
      this.group.add(mesh);
    }
  }

  buildInstanced() {
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), c = new THREE.Color();
    // Low-rise buildings: merged per facade style and per 1.2 km tile (so off-screen tiles are culled).
    const mats = lowRiseMaterials();
    const builders = new Map();
    const get = (key) => { if (!builders.has(key)) builders.set(key, new GeoBuilder()); return builders.get(key); };
    const rnd = mulberry32(4242);
    const wall = new THREE.Color(), roof = new THREE.Color(), cap = new THREE.Color();
    const kit = { ac: new THREE.Color(0xd9dcdf), tank: new THREE.Color(0xf2f2f0), solar: new THREE.Color(0x243a5a), stair: new THREE.Color(0xe7e2d8) };
    let built = 0;
    for (const b of this.lowrise) {
      if (b.skipMesh || !LOW_TILE[b.kind]) continue;
      const tile = `${Math.floor(b.x / 2000)},${Math.floor(b.z / 2000)}`;
      const B = get(`${b.kind}|${tile}`), K = get(`plain|${tile}`);
      const tints = LOW_TINTS[b.kind];
      wall.setHex(tints[Math.floor(rnd() * tints.length)]);
      roof.copy(wall).multiplyScalar(0.84);
      const y0 = b.y0 ?? 0, T = LOW_TILE[b.kind];
      const cs = Math.cos(b.rot), sn = Math.sin(b.rot);
      const at = (lx, lz) => [b.x + lx * cs + lz * sn, b.z - lx * sn + lz * cs];
      if (b.kind === 'villa' && rnd() < 0.55) {
        // Main house + a lower annex inside the same footprint.
        const mw = b.w * 0.68;
        const [mx, mz] = at(-b.w / 2 + mw / 2, 0);
        B.box(mx, mz, mw, b.d, y0, b.h, b.rot, T, wall, roof);
        const [ax, az] = at(b.w / 2 - (b.w - mw) / 2, b.d * 0.12);
        B.box(ax, az, b.w - mw, b.d * 0.76, y0, 3.5, b.rot, T, wall, roof);
      } else {
        B.box(b.x, b.z, b.w, b.d, y0, b.h, b.rot, T, wall, roof);
      }
      const top = y0 + b.h;
      if (b.kind !== 'villa') {
        // Roof edge (parapet cap) on most blocks.
        if (rnd() < 0.6) {
          cap.copy(wall).multiplyScalar(1.03);
          K.box(b.x, b.z, b.w + 0.5, b.d + 0.5, top, 0.7, b.rot, { w: 1, h: 1 }, cap, roof);
        }
        // Rooftop equipment: AC units, water tank, stair housing, solar rows on some.
        const n = Math.floor(rnd() * 3);
        for (let k = 0; k < n; k++) {
          const [ux, uz] = at((rnd() - 0.5) * (b.w - 4), (rnd() - 0.5) * (b.d - 4));
          K.box(ux, uz, 1.8, 1.2, top + 0.7, 1.1, b.rot, { w: 1, h: 1 }, kit.ac, kit.ac);
        }
        if (rnd() < 0.35) { const [ux, uz] = at(b.w * 0.25, -b.d * 0.25); K.box(ux, uz, 1.6, 1.6, top + 0.7, 1.7, b.rot, { w: 1, h: 1 }, kit.tank, kit.tank); }
        if (rnd() < 0.35) { const [ux, uz] = at(-b.w * 0.28, b.d * 0.22); K.box(ux, uz, 3, 3.6, top, 3, b.rot, { w: 1, h: 1 }, kit.stair, kit.stair); }
        if (b.kind === 'commercial' && rnd() < 0.3) {
          for (let r = -1; r <= 1; r++) {
            const [ux, uz] = at(0, r * Math.min(4, b.d / 5));
            K.box(ux, uz, b.w * 0.6, 1.8, top + 0.9, 0.12, b.rot, { w: 1, h: 1 }, kit.solar, kit.solar);
          }
        }
      } else if (rnd() < 0.35) {
        // Villa roof terrace water tank.
        const [ux, uz] = at(-b.w * 0.2, 0);
        K.box(ux, uz, 1.3, 1.3, top, 1.4, b.rot, { w: 1, h: 1 }, kit.tank, kit.tank);
      }
      built++;
    }
    for (const [key, B] of builders) {
      if (!B.count) continue;
      const style = key.split('|')[0];
      const mesh = new THREE.Mesh(B.build(), mats[style]);
      mesh.name = `lowrise-${key}`;
      this.group.add(mesh);
    }

    // Palm trees (instanced).
    const trees = new THREE.InstancedMesh(palmTreeGeometry(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, side: THREE.DoubleSide }), this.trees.length);
    this.trees.forEach((t, i) => {
      q.setFromAxisAngle(_Y, rnd() * 6.28);
      m.compose(new THREE.Vector3(t.x, t.y ?? (this.onPalm(t.x, t.z) ? 0.5 : 0), t.z), q, new THREE.Vector3(t.s, t.s * (0.9 + rnd() * 0.3), t.s));
      trees.setMatrixAt(i, m);
    });
    trees.name = 'trees';
    this.group.add(trees);

    // Parked cars at the vertiports (instanced).
    if (this.parked.length) {
      const cols = [0xf2f2f2, 0xd8dadd, 0x1c1e22, 0x9ba1a8, 0x8a1d1d, 0x24436e, 0xe8e2d0, 0xf2f2f2];
      const cars = new THREE.InstancedMesh(DubaiWorld.carGeometry(), new THREE.MeshStandardMaterial({ roughness: 0.35, metalness: 0.4 }), this.parked.length);
      this.parked.forEach((p, i) => {
        q.setFromAxisAngle(_Y, p.rot);
        m.compose(new THREE.Vector3(p.x, (p.y ?? 0) + 0.03, p.z), q, new THREE.Vector3(1, 1, 1));
        cars.setMatrixAt(i, m);
        cars.setColorAt(i, c.setHex(cols[Math.floor(rnd() * cols.length)]));
      });
      cars.name = 'parked-cars';
      cars.castShadow = true;
      this.group.add(cars);
    }
    this.counts = { towers: this.towers.length, lowrise: this.lowrise.length, lowriseMeshed: built, trees: this.trees.length, cars: this.cars.length, parked: this.parked.length };
  }

  // --- Queries --------------------------------------------------------------------------------

  onPalm(x, z) {
    const P = PALM;
    if (!this.palm) return false;
    if (x > P.x0 - 60 && x < P.x1 + 40 && Math.abs(z - P.z) < P.trunkWidth / 2) return true;
    for (const f of this.palm.fronds) {
      const dx = f.bx - f.ax, dz = f.bz - f.az;
      const t = Math.max(0, Math.min(1, ((x - f.ax) * dx + (z - f.az) * dz) / (dx * dx + dz * dz)));
      if (Math.hypot(f.ax + dx * t - x, f.az + dz * t - z) < f.w / 2) return true;
    }
    const C = this.palm.crescent;
    const r = Math.hypot(x - C.x, z - C.z), a = Math.atan2(z - C.z, x - C.x);
    return Math.abs(r - C.r) < C.w / 2 && a > C.a0 && a < C.a1;
  }

  /** Height of the surface (pad, apron, ground, island or water) at x/z. */
  groundHeightAt(x, z) {
    for (const p of this.pads) {
      const dx = x - p.x, dz = z - p.z;
      if (dx * dx + dz * dz <= p.radius * p.radius) return (p.base ?? 0) + p.height;
    }
    for (const a of this.aprons) if (Math.abs(x - a.x) <= a.sx / 2 && Math.abs(z - a.z) <= a.sz / 2) return a.base + 0.02;
    if (x > coastX(z) - 1) return this.onPalm(x, z) ? 0.5 : SEA_LEVEL;
    return 0;
  }

  /** Nearest tower the aircraft is too close to (within margin m horizontally and below its roof). */
  obstacleNear(x, y, z, margin = 18) {
    const cx = Math.floor(x / 100), cz = Math.floor(z / 100);
    let best = null, bestD = Infinity;
    for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) {
      const list = this.grid.get(`${cx + i},${cz + j}`);
      if (!list) continue;
      for (const t of list) {
        const d = Math.hypot(t.x - x, t.z - z) - t.r;
        if (d < margin && y < t.h + 15 && d < bestD) { best = t; bestD = d; }
      }
    }
    return best ? { tower: best, distance: Math.max(bestD, 0) } : null;
  }

  update(dt) {
    this.time += dt;
    const [n1, n2] = this.waterTex;
    n1.offset.set(this.time * 0.012, this.time * 0.007);
    n2.offset.set(-this.time * 0.009, this.time * 0.013);
    this.updateTraffic(dt);
  }
}

const _Y = new THREE.Vector3(0, 1, 0);
