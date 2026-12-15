import * as THREE from 'three';
import { canvasTex, speckle, mulberry32 } from '../textures.js';

// Stylised building generators for the Dubai-inspired city. Every tower is plain geometry with
// facade UVs in metres (u: around, v: up) so one tiling texture per facade style works for any
// size; all towers of a style are merged into a single mesh (one draw call per style).
// Roof faces sample the texture's corner (mullion/roof colour).

const ROOF_UV = 0.004;

// --- Facade textures (one tile = TILE_W × TILE_H metres) ------------------------------------
export const TILE = { w: 16, h: 14 };      // 4 bays × 4 floors

function curtainWall(base, tintVar, mullion, seed, { spandrel = 0.18, vertical = false } = {}) {
  const rnd = mulberry32(seed);
  return canvasTex(512, (ctx, w, h) => {
    const bays = 4, floors = 4;
    const bw = w / bays, fh = h / floors;
    ctx.fillStyle = mullion;
    ctx.fillRect(0, 0, w, h);
    for (let f = 0; f < floors; f++) {
      for (let b = 0; b < bays; b++) {
        const k = 1 + (rnd() - 0.5) * tintVar;
        const c = base.map((v) => Math.round(Math.min(255, v * k)));
        const x = b * bw + 3, y = f * fh + 3;
        const pw = bw - 6, ph = fh - 6;
        const g = ctx.createLinearGradient(0, y, 0, y + ph);
        g.addColorStop(0, `rgb(${c[0] + 18},${c[1] + 22},${c[2] + 26})`);
        g.addColorStop(1, `rgb(${c[0]},${c[1]},${c[2]})`);
        ctx.fillStyle = g;
        ctx.fillRect(x, y, pw, ph * (1 - spandrel));
        ctx.fillStyle = `rgb(${Math.round(c[0] * 0.75)},${Math.round(c[1] * 0.75)},${Math.round(c[2] * 0.78)})`;
        ctx.fillRect(x, y + ph * (1 - spandrel), pw, ph * spandrel);
        if (vertical) {
          ctx.fillStyle = mullion;
          for (let i = 1; i < 4; i++) ctx.fillRect(x + (pw * i) / 4 - 1, y, 2, ph);
        }
      }
    }
    speckle(ctx, w, h, 6, 1, rnd);
  });
}

function punched(wall, glass, seed) {
  const rnd = mulberry32(seed);
  return canvasTex(512, (ctx, w, h) => {
    ctx.fillStyle = wall;
    ctx.fillRect(0, 0, w, h);
    const bays = 4, floors = 4, bw = w / bays, fh = h / floors;
    for (let f = 0; f < floors; f++) {
      for (let b = 0; b < bays; b++) {
        const k = 0.85 + rnd() * 0.3;
        ctx.fillStyle = glass;
        ctx.globalAlpha = k;
        ctx.fillRect(b * bw + bw * 0.16, f * fh + fh * 0.22, bw * 0.68, fh * 0.56);
        ctx.globalAlpha = 1;
        ctx.fillStyle = 'rgba(0,0,0,0.12)';
        ctx.fillRect(b * bw + bw * 0.16, f * fh + fh * 0.78, bw * 0.68, fh * 0.05);
      }
    }
    ctx.fillStyle = wall;
    ctx.fillRect(0, 0, 8, 8);
    speckle(ctx, w, h, 10, 1, rnd);
  });
}

function ribbon(wall, glass, seed) {
  const rnd = mulberry32(seed);
  return canvasTex(512, (ctx, w, h) => {
    ctx.fillStyle = wall;
    ctx.fillRect(0, 0, w, h);
    const floors = 4, fh = h / floors;
    for (let f = 0; f < floors; f++) {
      ctx.fillStyle = glass;
      ctx.fillRect(0, f * fh + fh * 0.18, w, fh * 0.55);
      ctx.fillStyle = 'rgba(255,255,255,0.55)';
      ctx.fillRect(0, f * fh + fh * 0.73, w, fh * 0.07);     // balcony edge
      ctx.fillStyle = 'rgba(0,0,0,0.25)';
      for (let b = 0; b < 8; b++) ctx.fillRect((b * w) / 8, f * fh + fh * 0.18, 2, fh * 0.55);
    }
    ctx.fillStyle = wall;
    ctx.fillRect(0, 0, 8, 8);
    speckle(ctx, w, h, 8, 1, rnd);
  });
}

function fins(seed) {
  const rnd = mulberry32(seed);
  return canvasTex(512, (ctx, w, h) => {
    ctx.fillStyle = '#c7ccd2';
    ctx.fillRect(0, 0, w, h);
    const cols = 16;
    for (let i = 0; i < cols; i++) {
      const x = (i * w) / cols;
      ctx.fillStyle = `rgb(${52 + rnd() * 10},${70 + rnd() * 10},${88 + rnd() * 12})`;
      ctx.fillRect(x + 5, 0, w / cols - 10, h);
    }
    ctx.fillStyle = 'rgba(210,215,222,0.9)';
    for (let f = 0; f < 4; f++) ctx.fillRect(0, (f * h) / 4, w, 4);
    ctx.fillStyle = '#c7ccd2';
    ctx.fillRect(0, 0, 8, 8);
  });
}

/** Facade styles: texture + material settings. */
export function facadeMaterials() {
  const glass = (map, metal = 0.55, rough = 0.16) => new THREE.MeshStandardMaterial({ map, metalness: metal, roughness: rough, envMapIntensity: 1.1 });
  const solid = (map) => new THREE.MeshStandardMaterial({ map, metalness: 0, roughness: 0.82 });
  return {
    glassBlue: glass(curtainWall([46, 72, 98], 0.18, '#9aa4ae', 1)),
    glassTeal: glass(curtainWall([40, 88, 92], 0.15, '#a9b3b6', 2)),
    glassSilver: glass(curtainWall([92, 104, 118], 0.12, '#c9cfd6', 3, { vertical: true }), 0.65, 0.14),
    glassBronze: glass(curtainWall([96, 78, 60], 0.15, '#7d6d5d', 4), 0.5, 0.2),
    stone: solid(punched('#d8c9ab', '#33414d', 5)),
    sand: solid(punched('#c9b58f', '#2d3a44', 6)),
    white: solid(ribbon('#eceae4', '#3a4a58', 7)),
    supertall: glass(fins(8), 0.6, 0.15),
  };
}

// --- Geometry helpers -------------------------------------------------------------------------

/** Set facade UVs (metres / tile) on a box-like geometry from its normals; roofs → corner. */
function facadeUV(geo) {
  const pos = geo.attributes.position, nrm = geo.attributes.normal, uv = geo.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    const nx = nrm.getX(i), ny = nrm.getY(i), nz = nrm.getZ(i);
    if (Math.abs(ny) > 0.7) { uv.setXY(i, ROOF_UV, ROOF_UV); continue; }
    // Horizontal coordinate along the face: project on the face tangent.
    const tx = -nz, tz = nx;
    const u = (pos.getX(i) * tx + pos.getZ(i) * tz) / TILE.w;
    uv.setXY(i, u, pos.getY(i) / TILE.h);
  }
  return geo;
}

/** Axis-aligned box (rotated about Y) standing on y0. */
export function boxTower(x, z, w, d, y0, h, rot = 0) {
  const g = new THREE.BoxGeometry(w, h, d);
  g.translate(0, h / 2 + y0, 0);
  g.rotateY(rot);
  facadeUV(g);
  g.translate(x, 0, z);
  return g;
}

/** Stepped tower: a few boxes shrinking with height (setbacks). */
export function steppedTower(x, z, w, d, h, rot, steps, rnd) {
  const parts = [];
  let y = 0, ww = w, dd = d;
  for (let s = 0; s < steps; s++) {
    const hh = s === steps - 1 ? h - y : h * (0.45 + rnd() * 0.2) / steps * (s === 0 ? 1.4 : 1);
    if (hh <= 2) break;
    parts.push(boxTower(x, z, ww, dd, y, Math.min(hh, h - y), rot));
    y += hh;
    ww *= 0.72 + rnd() * 0.12;
    dd *= 0.72 + rnd() * 0.12;
    if (y >= h) break;
  }
  return parts;
}

/** Round / elliptic tower; u around in metres of circumference. */
export function roundTower(x, z, rx, rz, h, y0 = 0, segs = 28) {
  const g = new THREE.CylinderGeometry(1, 1, h, segs, 1, false);
  const pos = g.attributes.position, uv = g.attributes.uv, nrm = g.attributes.normal;
  const circ = Math.PI * (rx + rz);
  for (let i = 0; i < pos.count; i++) {
    if (Math.abs(nrm.getY(i)) > 0.7) uv.setXY(i, ROOF_UV, ROOF_UV);
    else uv.setXY(i, (uv.getX(i) * circ) / TILE.w, ((pos.getY(i) + h / 2)) / TILE.h);
  }
  g.scale(rx, 1, rz);
  g.translate(x, h / 2 + y0, z);
  return g;
}

/** Twisting tower: rounded-square section rotating with height. */
export function twistTower(x, z, half, h, twist, rings = 36, around = 24) {
  const pos = [], uv = [], idx = [];
  const section = (t) => {
    const pts = [];
    for (let i = 0; i <= around; i++) {
      const a = (i / around) * Math.PI * 2;
      const c = Math.cos(a), s = Math.sin(a);
      const e = 2 / 4.5;                         // squircle
      pts.push([half * Math.sign(c) * Math.abs(c) ** e, half * Math.sign(s) * Math.abs(s) ** e]);
    }
    return pts;
  };
  const sec = section();
  let perim = 0;
  const cum = [0];
  for (let i = 1; i < sec.length; i++) { perim += Math.hypot(sec[i][0] - sec[i - 1][0], sec[i][1] - sec[i - 1][1]); cum.push(perim); }
  for (let r = 0; r <= rings; r++) {
    const t = r / rings, y = t * h, a = twist * t;
    const ca = Math.cos(a), sa = Math.sin(a);
    sec.forEach(([px, pz], i) => {
      pos.push(x + px * ca - pz * sa, y, z + px * sa + pz * ca);
      uv.push(cum[i] / TILE.w, y / TILE.h);
    });
  }
  const row = around + 1;
  for (let r = 0; r < rings; r++) {
    for (let i = 0; i < around; i++) {
      const a = r * row + i, b = a + 1, c = a + row, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
  }
  // Roof cap (fan).
  const top = rings * row, centre = pos.length / 3;
  pos.push(x, h, z);
  uv.push(ROOF_UV, ROOF_UV);
  const capStart = pos.length / 3;
  for (let i = 0; i <= around; i++) { pos.push(pos[(top + i) * 3], h, pos[(top + i) * 3 + 2]); uv.push(ROOF_UV, ROOF_UV); }
  for (let i = 0; i < around; i++) idx.push(centre, capStart + i + 1, capStart + i);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g.toNonIndexed();
}

/**
 * Supertall inspired by a Y-plan spiral-setback skyscraper (stylised, not a replica): a central
 * core with three wings that step back one by one as it rises, then a slender spire.
 */
export function supertall(x, z, H) {
  const parts = [];
  const body = H * 0.74;
  const tiers = 11;
  let y = 0;
  for (let i = 0; i < tiers; i++) {
    const hh = (body / tiers) * (i === 0 ? 1.25 : 1) * (1 - i * 0.02);
    const core = 26 * (1 - i / (tiers + 3));
    parts.push(roundTower(x, z, core, core, hh, y, 6));
    for (let k = 0; k < 3; k++) {
      const len = 62 * (1 - (i + k / 3) / (tiers - 1.5));
      if (len < 6) continue;
      const a = (k * 2 * Math.PI) / 3 + Math.PI / 2;
      const wing = boxTower(0, 0, 24 * (1 - i * 0.04), len + core * 0.6, y, hh, 0);
      wing.translate(0, 0, (len + core * 0.6) / 2);
      wing.rotateY(a);
      wing.translate(x, 0, z);
      parts.push(wing);
    }
    y += hh;
  }
  // Spire: tapering sections.
  let r = 12;
  while (y < H - 1) {
    const hh = Math.min(30, H - y);
    const g = new THREE.CylinderGeometry(r * 0.82, r, hh, 8);
    const uv = g.attributes.uv;
    for (let k = 0; k < uv.count; k++) uv.setXY(k, uv.getX(k) * 2, (g.attributes.position.getY(k) + y + hh / 2) / TILE.h);
    g.translate(x, y + hh / 2, z);
    parts.push(g);
    y += hh;
    r *= 0.82;
  }
  return parts;
}

/** Unit box with its base at y = 0 (for instanced low-rise buildings). */
export function unitBox() {
  const g = new THREE.BoxGeometry(1, 1, 1);
  g.translate(0, 0.5, 0);
  return g;
}

/** Low-poly palm tree (trunk + 7 fronds), vertex-coloured, base at y = 0, ~9 m tall. */
export function palmTreeGeometry() {
  const geos = [];
  const trunk = new THREE.CylinderGeometry(0.18, 0.3, 8.5, 5, 1, true);
  trunk.translate(0, 4.25, 0);
  geos.push([trunk, new THREE.Color(0x8a6a48)]);
  for (let i = 0; i < 7; i++) {
    const leaf = new THREE.PlaneGeometry(1.2, 4.2, 1, 2);
    const p = leaf.attributes.position;
    for (let k = 0; k < p.count; k++) {
      const yy = p.getY(k) + 2.1;                // 0..4.2 along the frond
      p.setXYZ(k, p.getX(k) * (1 - yy / 5), -0.12 * yy * yy, yy);   // droops
    }
    leaf.rotateY((i / 7) * Math.PI * 2);
    leaf.translate(0, 8.5, 0);
    geos.push([leaf, new THREE.Color(0x4f7a2e)]);
  }
  const pos = [], nor = [], col = [];
  for (const [g, c] of geos) {
    const gi = g.index ? g.toNonIndexed() : g;
    gi.computeVertexNormals();
    pos.push(...gi.attributes.position.array);
    nor.push(...gi.attributes.normal.array);
    for (let k = 0; k < gi.attributes.position.count; k++) col.push(c.r, c.g, c.b);
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  out.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return out;
}

/** Simple airliner (fictional, unbranded): ~60 m long, vertex-coloured, nose toward -Z. */
export function airlinerGeometry() {
  const white = new THREE.Color(0xf2f3f4), grey = new THREE.Color(0xb7bcc2), dark = new THREE.Color(0x3a4048), tail = new THREE.Color(0x2f6fa8);
  const parts = [];
  const fus = new THREE.CapsuleGeometry(2.9, 52, 6, 16);
  fus.rotateX(Math.PI / 2);
  fus.translate(0, 5, 0);
  parts.push([fus, white]);
  const wing = new THREE.BoxGeometry(60, 0.6, 7);
  const wp = wing.attributes.position;
  for (let k = 0; k < wp.count; k++) wp.setZ(k, wp.getZ(k) + Math.abs(wp.getX(k)) * 0.35);   // sweep
  wing.translate(0, 3.6, 2);
  parts.push([wing, grey]);
  const stab = new THREE.BoxGeometry(20, 0.4, 4);
  const sp = stab.attributes.position;
  for (let k = 0; k < sp.count; k++) sp.setZ(k, sp.getZ(k) + Math.abs(sp.getX(k)) * 0.4);
  stab.translate(0, 6, 27);
  parts.push([stab, grey]);
  const fin = new THREE.BoxGeometry(0.5, 11, 7);
  const fp = fin.attributes.position;
  for (let k = 0; k < fp.count; k++) fp.setZ(k, fp.getZ(k) + (fp.getY(k) + 5.5) * 0.55);
  fin.translate(0, 13, 26);
  parts.push([fin, tail]);
  for (const sx of [-10, 10]) {
    const eng = new THREE.CylinderGeometry(1.4, 1.2, 5, 14);
    eng.rotateX(Math.PI / 2);
    eng.translate(sx, 2.4, -1.5);
    parts.push([eng, grey]);
  }
  const win = new THREE.BoxGeometry(0.2, 0.5, 40);
  for (const sx of [-2.88, 2.88]) { const w = win.clone(); w.translate(sx, 5.8, -2); parts.push([w, dark]); }
  const pos = [], nor = [], col = [];
  for (const [g, c] of parts) {
    const gi = g.index ? g.toNonIndexed() : g;
    gi.computeVertexNormals();
    pos.push(...gi.attributes.position.array);
    nor.push(...gi.attributes.normal.array);
    for (let k = 0; k < gi.attributes.position.count; k++) col.push(c.r, c.g, c.b);
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  out.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return out;
}

// --- Low-rise buildings ---------------------------------------------------------------------
// Fast indexed geometry writer: thousands of small buildings are written straight into typed
// arrays (no per-building BufferGeometry), with facade UVs in metres and a per-building
// vertex colour (wall tint; roofs a little darker).

const _c = new THREE.Color();

export class GeoBuilder {
  constructor() { this.pos = []; this.nor = []; this.uv = []; this.col = []; this.idx = []; }
  get count() { return this.pos.length / 3; }

  /** Quad from 4 corners [x,y,z] in order; flipped if its normal does not match `out`. */
  quad(a, b, c, d, uvs, color, out) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l; ny /= l; nz /= l;
    const flip = out && nx * out[0] + ny * out[1] + nz * out[2] < 0;
    if (flip) { nx = -nx; ny = -ny; nz = -nz; }
    const base = this.count;
    for (const [p, t] of [[a, uvs[0]], [b, uvs[1]], [c, uvs[2]], [d, uvs[3]]]) {
      this.pos.push(p[0], p[1], p[2]);
      this.nor.push(nx, ny, nz);
      this.uv.push(t[0], t[1]);
      this.col.push(color.r, color.g, color.b);
    }
    if (flip) this.idx.push(base, base + 2, base + 1, base, base + 3, base + 2);
    else this.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }

  /**
   * Box (rotated about Y) standing on y0. Walls get facade UVs (u per face from 0, v = y / tileH);
   * the roof samples roofUV. wall/roof: THREE.Color.
   */
  box(x, z, w, d, y0, h, rot, tile, wall, roof, roofUV = [0.02, 0.97]) {
    const c = Math.cos(rot), s = Math.sin(rot);
    const P = (lx, lz, y) => [x + lx * c + lz * s, y, z - lx * s + lz * c];
    const hw = w / 2, hd = d / 2, y1 = y0 + h;
    const corners = [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]];
    for (let i = 0; i < 4; i++) {
      const [ax, az] = corners[i], [bx, bz] = corners[(i + 1) % 4];
      const len = Math.hypot(bx - ax, bz - az);
      const mx = (ax + bx) / 2, mz = (az + bz) / 2;
      const out = [mx * c + mz * s, 0, -mx * s + mz * c];
      const u1 = len / tile.w, v0 = y0 / tile.h, v1 = y1 / tile.h;
      this.quad(P(ax, az, y0), P(bx, bz, y0), P(bx, bz, y1), P(ax, az, y1), [[0, v0], [u1, v0], [u1, v1], [0, v1]], wall, out);
    }
    const r = roofUV;
    this.quad(P(-hw, -hd, y1), P(hw, -hd, y1), P(hw, hd, y1), P(-hw, hd, y1), [r, r, r, r], roof, [0, 1, 0]);
  }

  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setIndex(this.count > 65535 ? new THREE.Uint32BufferAttribute(this.idx, 1) : new THREE.Uint16BufferAttribute(this.idx, 1));
    g.computeBoundingSphere();
    return g;
  }
}

/** Facade tile sizes (metres) of the low-rise styles. */
export const LOW_TILE = { villa: { w: 12, h: 7 }, apartment: { w: 12, h: 6.4 }, commercial: { w: 16, h: 8 } };

function lowFacade(style) {
  const T = LOW_TILE[style], ppm = 32;
  const W = T.w * ppm, H = T.h * ppm;
  const rnd = mulberry32(style.length * 17);
  return canvasTex(W, (ctx, w, h) => {
    const Y = (m) => h - m * ppm;                    // metres above the ground → canvas y
    const wall = '#f4efe6';
    ctx.fillStyle = wall;
    ctx.fillRect(0, 0, w, h);
    const glass = (x, y0, ww, hh, frame = '#fbfaf7') => {
      ctx.fillStyle = frame;
      ctx.fillRect(x * ppm - 3, Y(y0 + hh) - 3, ww * ppm + 6, hh * ppm + 6);
      const g = ctx.createLinearGradient(0, Y(y0 + hh), 0, Y(y0));
      g.addColorStop(0, '#53687a'); g.addColorStop(1, '#25313b');
      ctx.fillStyle = g;
      ctx.fillRect(x * ppm, Y(y0 + hh), ww * ppm, hh * ppm);
      ctx.fillStyle = 'rgba(0,0,0,0.18)';
      ctx.fillRect(x * ppm - 3, Y(y0) + 3, ww * ppm + 6, 4);   // sill shadow
    };
    if (style === 'villa') {
      ctx.fillStyle = '#ded5c6';
      ctx.fillRect(0, Y(0.45), w, 0.45 * ppm);                  // plinth
      ctx.fillStyle = 'rgba(0,0,0,0.07)';
      ctx.fillRect(0, Y(3.6), w, 0.18 * ppm);                   // floor band
      ctx.fillStyle = '#6e4d34';                                // door
      ctx.fillRect(1.4 * ppm, Y(2.4), 1.1 * ppm, 2.4 * ppm);
      ctx.fillStyle = '#e6d8bf';
      ctx.fillRect(1.25 * ppm, Y(2.6), 1.4 * ppm, 0.2 * ppm);
      glass(5.2, 0.9, 2.6, 1.6);
      glass(9.0, 0.9, 1.6, 1.6);
      glass(2.0, 4.4, 1.6, 1.5);
      glass(6.0, 4.4, 2.4, 1.5);
      glass(9.6, 4.4, 1.2, 1.5);
    } else if (style === 'apartment') {
      for (const f of [0, 3.2]) {
        ctx.fillStyle = 'rgba(0,0,0,0.06)';
        ctx.fillRect(0, Y(f + 0.1), w, 0.12 * ppm);
        for (let b = 0; b < 4; b++) {
          const x = b * 3 + 0.6;
          glass(x, f + 0.8, 1.8, 1.7);
          if ((b + (f ? 1 : 0)) % 2 === 0) {                      // balcony slab + railing
            ctx.fillStyle = '#fbfaf6';
            ctx.fillRect((x - 0.3) * ppm, Y(f + 0.75), 2.4 * ppm, 0.22 * ppm);
            ctx.fillStyle = 'rgba(40,50,60,0.55)';
            ctx.fillRect((x - 0.3) * ppm, Y(f + 1.6), 2.4 * ppm, 2);
            for (let k = 0; k <= 8; k++) ctx.fillRect((x - 0.3 + k * 0.3) * ppm, Y(f + 1.6), 1, 0.85 * ppm);
          }
          ctx.fillStyle = 'rgba(0,0,0,0.12)';                     // sunshade
          ctx.fillRect((x - 0.2) * ppm, Y(f + 2.75), 2.2 * ppm, 0.1 * ppm);
        }
      }
    } else {
      ctx.strokeStyle = 'rgba(0,0,0,0.08)';
      ctx.lineWidth = 2;
      for (let m = 0.5; m < T.h; m += 0.9) { ctx.beginPath(); ctx.moveTo(0, Y(m)); ctx.lineTo(w, Y(m)); ctx.stroke(); }
      const g = ctx.createLinearGradient(0, Y(6.4), 0, Y(4.6));
      g.addColorStop(0, '#4d6475'); g.addColorStop(1, '#24303a');
      ctx.fillStyle = g;
      ctx.fillRect(0, Y(6.4), w, 1.8 * ppm);                     // ribbon window
      ctx.fillStyle = '#c9ccd0';
      for (let x = 0; x < T.w; x += 2) ctx.fillRect(x * ppm, Y(6.4), 3, 1.8 * ppm);
      ctx.fillStyle = '#9aa0a6';                                  // roller door
      ctx.fillRect(1.5 * ppm, Y(4.0), 4.5 * ppm, 4.0 * ppm);
      ctx.fillStyle = 'rgba(0,0,0,0.15)';
      for (let m = 0.2; m < 4; m += 0.25) ctx.fillRect(1.5 * ppm, Y(m), 4.5 * ppm, 1);
      ctx.fillStyle = '#3a4650';                                  // side door
      ctx.fillRect(10 * ppm, Y(2.2), 1 * ppm, 2.2 * ppm);
      ctx.fillStyle = '#d2a12a';                                  // bollard stripe
      ctx.fillRect(0, Y(0.25), w, 0.08 * ppm);
    }
    ctx.fillStyle = wall;
    ctx.fillRect(0, 0, w, 0.25 * ppm);                           // clean band at the top (roof samples it)
    speckle(ctx, w, h, 7, 1, rnd);
  }, { w: W, h: H });
}

/** Materials for low-rise facades (tinted by vertex colour) and rooftop equipment. */
export function lowRiseMaterials() {
  const m = (style) => new THREE.MeshStandardMaterial({ map: lowFacade(style), vertexColors: true, roughness: 0.86 });
  return {
    villa: m('villa'),
    apartment: m('apartment'),
    commercial: m('commercial'),
    plain: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.15 }),
  };
}

export const LOW_TINTS = {
  villa: [0xf1e6d0, 0xefe2c6, 0xf6f1e7, 0xe8d6b8, 0xf3ebdd],
  apartment: [0xf2ede4, 0xe6dccb, 0xdcd3c3, 0xefe4d2, 0xd9d4cc],
  commercial: [0xe3e5e7, 0xd9dcdf, 0xd4cbbd, 0xcfd6dc],
};
