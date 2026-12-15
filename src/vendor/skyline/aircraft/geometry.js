import * as THREE from 'three';

// Procedural geometry helpers for the code-built aircraft.
//   pchip            — monotone cubic interpolation (no overshoot between control points)
//   loftGeometry     — closed tube through superellipse cross-sections along +Z
//   surfaceGeometry  — airfoil-section surface along +X (wings, tail, propeller blades)
//   spinnerGeometry  — bullet-shaped spinner along +Y

export function pchip(xs, ys) {
  const n = xs.length;
  const h = [], d = [];
  for (let i = 0; i < n - 1; i++) {
    h[i] = xs[i + 1] - xs[i];
    d[i] = (ys[i + 1] - ys[i]) / h[i];
  }
  const m = new Array(n);
  m[0] = d[0];
  m[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i++) {
    if (d[i - 1] * d[i] <= 0) m[i] = 0;
    else {
      const w1 = 2 * h[i] + h[i - 1], w2 = h[i] + 2 * h[i - 1];
      m[i] = (w1 + w2) / (w1 / d[i - 1] + w2 / d[i]);
    }
  }
  return (x) => {
    if (x <= xs[0]) return ys[0];
    if (x >= xs[n - 1]) return ys[n - 1];
    let i = 0;
    while (x > xs[i + 1]) i++;
    const t = (x - xs[i]) / h[i], t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * ys[i] + (t3 - 2 * t2 + t) * h[i] * m[i]
      + (-2 * t3 + 3 * t2) * ys[i + 1] + (t3 - t2) * h[i] * m[i + 1];
  };
}

/** Point on a superellipse ring. θ = 0 at the bottom, π/2 at +X (right), π at the top. */
export function ringPoint(r, theta, out = new THREE.Vector3()) {
  const s = Math.sin(theta), c = -Math.cos(theta);
  const e = 2 / (r.n ?? 2);
  const x = (r.cx ?? 0) + r.w * Math.sign(s) * Math.abs(s) ** e;
  const y = r.cy + (c >= 0 ? r.hTop : r.hBot) * Math.sign(c) * Math.abs(c) ** e;
  return out.set(x, y, r.z);
}

/**
 * Closed tube along +Z. rings: [{ z, cx?, cy, w, hTop, hBot, n? }] ordered by z.
 * UV: u = around (0 bottom, 0.25 right, 0.5 top, 0.75 left), v = (z - z0) / length.
 */
export function loftGeometry(rings, radial = 64) {
  const pos = [], uv = [], idx = [];
  const z0 = rings[0].z;
  const L = rings[rings.length - 1].z - z0;
  const p = new THREE.Vector3();
  for (const r of rings) {
    for (let i = 0; i <= radial; i++) {
      ringPoint(r, (i / radial) * Math.PI * 2, p);
      pos.push(p.x, p.y, p.z);
      uv.push(i / radial, (r.z - z0) / L);
    }
  }
  const row = radial + 1;
  for (let j = 0; j < rings.length - 1; j++) {
    for (let i = 0; i < radial; i++) {
      const a = j * row + i, b = a + 1, c = a + row, d = c + 1;
      idx.push(a, b, c, b, d, c);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();

  // Weld seam normals and give collapsed end rings a single axial normal.
  const nrm = geo.attributes.normal;
  const n = new THREE.Vector3(), m = new THREE.Vector3();
  rings.forEach((r, j) => {
    const a = j * row, b = a + radial;
    if (r.w < 1e-4 && r.hTop < 1e-4) {
      n.set(0, 0, 0);
      for (let i = 0; i < radial; i++) n.add(m.fromBufferAttribute(nrm, a + i));
      if (n.lengthSq() < 1e-8) n.set(0, 0, j === 0 ? -1 : 1);
      n.normalize();
      for (let i = 0; i <= radial; i++) nrm.setXYZ(a + i, n.x, n.y, n.z);
    } else {
      n.fromBufferAttribute(nrm, a).add(m.fromBufferAttribute(nrm, b)).normalize();
      nrm.setXYZ(a, n.x, n.y, n.z);
      nrm.setXYZ(b, n.x, n.y, n.z);
    }
  });
  return geo;
}

/**
 * Build loft rings from profile control points. keys: [{ z, yTop, yBot, w, n? }].
 * Elliptical caps are added beyond the first and last keys so the ends are rounded, not pointed.
 */
export function profileRings(keys, { step = 0.05, noseCap = 0.5, tailCap = 0.15, noseTipY, tailTipY, widthBias = 0.45, nosePoint = 0 } = {}) {
  const zs = keys.map((k) => k.z);
  const f = {
    yTop: pchip(zs, keys.map((k) => k.yTop)),
    yBot: pchip(zs, keys.map((k) => k.yBot)),
    w: pchip(zs, keys.map((k) => k.w)),
    n: pchip(zs, keys.map((k) => k.n ?? 2)),
  };
  const zA = zs[0], zB = zs[zs.length - 1];
  const at = (z) => {
    const yTop = f.yTop(z), yBot = f.yBot(z);
    const cy = yBot + widthBias * (yTop - yBot);
    return { z, cy, w: f.w(z), hTop: yTop - cy, hBot: cy - yBot, n: f.n(z) };
  };
  const rings = [];
  // Elliptical nose cap
  const capFrom = (zBase, len, dir, tipY, samples) => {
    const base = at(zBase);
    const out = [];
    for (let i = 0; i <= samples; i++) {
      const phi = (i / samples) * (Math.PI / 2);   // 0 = tip, π/2 = base
      const z = zBase - dir * len * Math.cos(phi);  // elliptical: distance from base = len·cosφ
      const c = Math.sin(phi);                      // section scale: 0 at tip → 1 at base
      const cy = base.cy + ((tipY ?? base.cy) - base.cy) * (1 - c);
      out.push({ z, cy, w: base.w * c, hTop: base.hTop * c, hBot: base.hBot * c, n: 2 + (base.n - 2) * c });
    }
    return out;
  };
  // Caps extend beyond the first/last key: nose tip at zA - noseCap, tail tip at zB + tailCap.
  // Pointed nose (nosePoint = exponent p > 0): section scale 1 − u^p along the cap, which
  // meets the body smoothly but ends in a finite-slope tip instead of a round dome.
  const pointedFrom = (zBase, len, tipY, p, samples) => {
    const base = at(zBase);
    const out = [];
    for (let i = 0; i <= samples; i++) {
      const u = 1 - i / samples;                    // 1 = tip, 0 = base
      const c = 1 - u ** p;
      const cy = base.cy + ((tipY ?? base.cy) - base.cy) * (1 - c);
      out.push({ z: zBase - len * u, cy, w: base.w * c, hTop: base.hTop * c, hBot: base.hBot * c, n: 2 + (base.n - 2) * c });
    }
    return out;
  };
  const nose = nosePoint > 0 ? pointedFrom(zA, noseCap, noseTipY, nosePoint, 20) : capFrom(zA, noseCap, 1, noseTipY, 14);
  rings.push(...nose);
  const count = Math.max(2, Math.ceil((zB - zA) / step));
  for (let i = 1; i < count; i++) rings.push(at(zA + ((zB - zA) * i) / count));
  const tail = capFrom(zB, tailCap, -1, tailTipY, 8).reverse();
  rings.push(...tail);
  return { rings, at };
}

function airfoil(m) {
  // Symmetric NACA 00xx thickness, unit chord. Returns closed loop (upper TE→LE, lower LE→TE).
  const yt = (x) => 5 * (0.2969 * Math.sqrt(x) - 0.126 * x - 0.3516 * x * x + 0.2843 * x ** 3 - 0.1036 * x ** 4);
  const pts = [];
  for (let i = 0; i <= m; i++) {
    const x = (1 + Math.cos((Math.PI * i) / m)) / 2;
    pts.push([x, yt(x)]);
  }
  for (let i = 1; i < m; i++) {
    const x = (1 - Math.cos((Math.PI * i) / m)) / 2;
    pts.push([x, -yt(x)]);
  }
  return pts;
}

/**
 * Lifting surface along +X. stations: [{ x, le, chord, thick, y?, pitch?, pivot? }]
 *   le     — z of the leading edge (forward is -Z)
 *   thick  — thickness ratio (t/c); 0 collapses the section (closed tip)
 *   pitch  — rotation about the span axis (positive raises the leading edge)
 *   pivot  — chord fraction the pitch rotation is applied around (default 0.3)
 * colorFn(x) optional → THREE.Color for vertex colours.
 * chordUV: uv = (chord fraction 0 LE → 1 TE, span fraction), same on both skins (for paint).
 */
export function surfaceGeometry(stations, { m = 18, colorFn, chordUV = false } = {}) {
  const foil = airfoil(m);
  const P = foil.length;
  const pos = [], uv = [], idx = [], col = [];
  const x0 = stations[0].x, span = stations[stations.length - 1].x - x0;
  for (const s of stations) {
    const pitch = s.pitch ?? 0, pv = s.pivot ?? 0.3;
    const cos = Math.cos(pitch), sin = Math.sin(pitch);
    const pivZ = s.le + pv * s.chord;
    const c = colorFn ? colorFn(s.x) : null;
    foil.forEach(([fx, fy], k) => {
      const z = s.le + fx * s.chord - pivZ;
      const y = fy * s.thick * s.chord;
      pos.push(s.x, (s.y ?? 0) + y * cos - z * sin, pivZ + y * sin + z * cos);
      uv.push(chordUV ? fx : k / P, (s.x - x0) / span);
      if (c) col.push(c.r, c.g, c.b);
    });
  }
  for (let j = 0; j < stations.length - 1; j++) {
    for (let k = 0; k < P; k++) {
      const a = j * P + k, b = j * P + ((k + 1) % P), c = a + P, d = b + P;
      idx.push(a, c, b, b, c, d);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  if (colorFn) geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  // Collapsed sections (tips) get a clean span-wise normal.
  const nrm = geo.attributes.normal;
  stations.forEach((s, j) => {
    if (s.thick > 1e-4) return;
    const dir = j === 0 ? -1 : 1;
    for (let k = 0; k < P; k++) nrm.setXYZ(j * P + k, dir, 0, 0);
  });
  return geo;
}

/** Wing/tail stations from root/tip parameters with a rounded tip. */
export function panelStations({ x0 = 0, span, rootLe, rootChord, tipLe, tipChord, rootThick, tipThick, y = 0, tipRound = 0.12, stationsCount = 10 }) {
  const out = [];
  const lerp = (a, b, t) => a + (b - a) * t;
  const body = span - tipRound;
  for (let i = 0; i <= stationsCount; i++) {
    const t = (i / stationsCount) * (body / span);
    out.push({ x: x0 + span * t, le: lerp(rootLe, tipLe, t), chord: lerp(rootChord, tipChord, t), thick: lerp(rootThick, tipThick, t), y });
  }
  for (let i = 1; i <= 5; i++) {
    const phi = (i / 5) * (Math.PI / 2);
    const xr = body + tipRound * Math.sin(phi);
    const t = xr / span;
    const chord = lerp(rootChord, tipChord, t) * (1 - 0.35 * (1 - Math.cos(phi)));
    const le = lerp(rootLe, tipLe, t) + (lerp(rootChord, tipChord, t) - chord) * 0.5;
    out.push({ x: x0 + xr, le, chord, thick: i === 5 ? 0 : lerp(rootThick, tipThick, t) * Math.cos(phi), y });
  }
  return out;
}

/** Bullet-shaped spinner along +Y, base radius r, length len. */
export function spinnerGeometry(r, len, segments = 32) {
  const pts = [];
  const n = 16;
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    pts.push(new THREE.Vector2(Math.max(r * Math.pow(1 - Math.pow(t, 1.9), 0.55), 0.0001), t * len));
  }
  pts[n].x = 0;
  return new THREE.LatheGeometry(pts, segments);
}

/** Axisymmetric streamlined body along +Y from y0 (rear) to y1 (front), radius profile r(t). */
export function podGeometry(y0, y1, radiusAt, { radial = 32, samples = 40 } = {}) {
  const pts = [];
  for (let i = 0; i <= samples; i++) {
    const t = i / samples;
    pts.push(new THREE.Vector2(Math.max(radiusAt(t), 0.0001), y0 + (y1 - y0) * t));
  }
  return new THREE.LatheGeometry(pts, radial);
}
