import * as THREE from 'three';

// Procedural livery + surface maps painted in the fuselage loft's UV space.
//   u (canvas x): around the body — 0 belly, 0.25 right side, 0.5 roof, 0.75 left side.
//   v (canvas y, flipped): along the body — v = (z - z0) / length (z0 = nose tip).
// Produces colour, roughness, bump (panel seams), clearcoat, and masks that cut the windows
// out of the exterior skin (bodyMask) and the cabin lining (interiorMask), and shape the
// separate transparent glass (glassMask).

const W = 2048;
const H = 2048;

function hex(c) {
  return '#' + c.toString(16).padStart(6, '0');
}

function makeCanvas(w = W, h = H) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

/**
 * Canopy frames as chains of cubic Béziers in (u, z) for the right side (left is mirrored):
 * [start, c1, c2, end, c1, c2, end, …]. Shared by the painted frames and the 3D frame tubes.
 */
export const CANOPY_FRAMES = [
  // A-pillar: frames a front windscreen narrower than the nose (as seen head-on in the render).
  [[0.445, -1.35], [0.41, -1.8], [0.37, -2.2], [0.33, -2.45], [0.27, -2.62], [0.15, -2.66], [0.04, -2.66]],
  // Door front frame.
  [[0.44, -0.05], [0.38, -0.1], [0.25, -0.15], [0.2, -0.18]],
];

/**
 * fus: { z0, length, circumferenceAt(z) }
 * Glass/door layout estimated from reference photos (right side; left is mirrored).
 */
export function createFuselageMaps(livery, fus) {
  const X = (u) => u * W;
  const Y = (z) => (1 - (z - fus.z0) / fus.length) * H;
  const mirror = (u) => 1 - u;

  const color = makeCanvas();
  const rough = makeCanvas();
  const bump = makeCanvas();
  const mask = makeCanvas(1024, 1024);
  const glassMask = makeCanvas(1024, 1024);
  const bodyMask = makeCanvas(1024, 1024);       // exterior skin: opaque body, windows cut out
  const bm = bodyMask.getContext('2d');
  bm.scale(0.5, 0.5);
  bm.fillStyle = '#fff';
  bm.fillRect(0, 0, W, H);
  const coat = makeCanvas(1024, 1024);          // clearcoat strength: full on paint, low on glass
  const cm = coat.getContext('2d');
  cm.scale(0.5, 0.5);
  cm.fillStyle = '#fff';
  cm.fillRect(0, 0, W, H);
  const gm = glassMask.getContext('2d');
  gm.scale(0.5, 0.5);
  gm.fillStyle = '#000';
  gm.fillRect(0, 0, W, H);
  const c = color.getContext('2d');
  const r = rough.getContext('2d');
  const b = bump.getContext('2d');
  const m = mask.getContext('2d');
  m.scale(0.5, 0.5);

  c.fillStyle = hex(livery.paint);
  c.fillRect(0, 0, W, H);
  r.fillStyle = 'rgb(0,77,0)';         // paint roughness ≈ 0.3 (G channel)
  r.fillRect(0, 0, W, H);
  b.fillStyle = '#fff';
  b.fillRect(0, 0, W, H);
  m.fillStyle = '#fff';
  m.fillRect(0, 0, W, H);

  // Paths are defined in (u, z) for the right side and replayed mirrored for the left.
  // One continuous black glass band: the whole nose (down to a small white chin) and the
  // windscreen, running back past the door to an oval rear edge — as on the reference render.
  const canopy = (ctx, side) => {
    const U = side > 0 ? (u) => X(u) : (u) => X(mirror(u));
    ctx.beginPath();
    ctx.moveTo(U(0.5), Y(-3.3));
    ctx.lineTo(U(0), Y(-3.3));
    ctx.lineTo(U(0), Y(-2.7));                  // the whole nose cap is glass…
    ctx.bezierCurveTo(U(0.04), Y(-2.55), U(0.07), Y(-2.42), U(0.1), Y(-2.3));   // …above a small white chin
    ctx.bezierCurveTo(U(0.14), Y(-2.15), U(0.2), Y(-2.05), U(0.2), Y(-1.75));
    ctx.lineTo(U(0.2), Y(0.12));
    ctx.bezierCurveTo(U(0.2), Y(0.45), U(0.25), Y(0.6), U(0.32), Y(0.6));
    ctx.bezierCurveTo(U(0.41), Y(0.6), U(0.435), Y(0.42), U(0.437), Y(0.1));
    ctx.lineTo(U(0.437), Y(-1.2));
    ctx.bezierCurveTo(U(0.44), Y(-1.42), U(0.475), Y(-1.5), U(0.5), Y(-1.5));
    ctx.closePath();
  };
  // White frames on the glass (A-pillar and door front frame), painted under the raised 3D
  // frames built from the same curves (see CANOPY_FRAMES).
  const pillars = (ctx, side) => {
    const U = side > 0 ? (u) => X(u) : (u) => X(mirror(u));
    ctx.beginPath();
    for (const pts of CANOPY_FRAMES) {
      ctx.moveTo(U(pts[0][0]), Y(pts[0][1]));
      for (let i = 1; i + 2 < pts.length; i += 3) {
        ctx.bezierCurveTo(U(pts[i][0]), Y(pts[i][1]), U(pts[i + 1][0]), Y(pts[i + 1][1]), U(pts[i + 2][0]), Y(pts[i + 2][1]));
      }
    }
    ctx.stroke();
  };
  const doorSeam = (ctx, side) => {
    const U = side > 0 ? (u) => X(u) : (u) => X(mirror(u));
    const zf = -1.7, za = 0.82, ul = 0.15, uh = 0.452;
    ctx.beginPath();
    ctx.moveTo(U(ul), Y(zf + 0.3));
    ctx.quadraticCurveTo(U(ul), Y(zf), U(ul + 0.06), Y(zf));
    ctx.lineTo(U(uh - 0.05), Y(zf + 0.1));
    ctx.quadraticCurveTo(U(uh), Y(zf + 0.2), U(uh), Y(zf + 0.5));
    ctx.lineTo(U(uh), Y(za - 0.3));
    ctx.quadraticCurveTo(U(uh), Y(za), U(uh - 0.06), Y(za));
    ctx.lineTo(U(ul + 0.06), Y(za));
    ctx.quadraticCurveTo(U(ul), Y(za), U(ul), Y(za - 0.3));
    ctx.closePath();
  };

  for (const side of [1, -1]) {
    // Glass with a thin dark frame and faint interior structure.
    c.fillStyle = hex(livery.glass ?? 0x06090d);
    canopy(c, side);
    c.fill();
    c.strokeStyle = '#1b1f24';
    c.lineWidth = 8;
    c.stroke();
    c.strokeStyle = hex(livery.paint);
    c.lineWidth = 22;
    pillars(c, side);
    r.fillStyle = 'rgb(0,20,0)';        // glossy glass
    canopy(r, side);
    r.fill();
    r.strokeStyle = 'rgb(0,77,0)';      // painted frames
    r.lineWidth = 22;
    pillars(r, side);
    m.fillStyle = '#000';               // interior: windows are open
    canopy(m, side);
    m.fill();
    gm.fillStyle = '#fff';
    canopy(gm, side);
    gm.fill();
    cm.fillStyle = 'rgb(30,30,30)';
    canopy(cm, side);
    cm.fill();
    m.strokeStyle = '#fff';             // ...apart from the frames (thick and black from inside)
    m.lineWidth = 34;
    pillars(m, side);
    gm.strokeStyle = '#000';
    gm.lineWidth = 22;
    pillars(gm, side);
    bm.fillStyle = '#000';
    canopy(bm, side);
    bm.fill();
    bm.strokeStyle = '#fff';
    bm.lineWidth = 22;
    pillars(bm, side);
    // Panel seams (bump grooves + slightly rougher)
    for (const ctx of [b, r]) {
      ctx.strokeStyle = ctx === b ? '#000' : 'rgb(0,150,0)';
      ctx.lineWidth = 3;
      doorSeam(ctx, side);
      ctx.stroke();
    }
  }

  // Aft fuselage: azure from a diagonal line (high and forward on the roof, low and aft on the
  // belly) back to the tail, as on the photographed aircraft.
  if (livery.tailAccent != null) {
    const zb = (u) => 2.95 - 1.05 * (1 - Math.abs(u - 0.5) * 2);
    c.fillStyle = hex(livery.tailAccent);
    c.beginPath();
    for (let i = 0; i <= 100; i++) c.lineTo(X(i / 100), Y(zb(i / 100)));
    c.lineTo(X(1), Y(5));
    c.lineTo(X(0), Y(5));
    c.closePath();
    c.fill();
    c.fillStyle = hex(livery.tail);   // deeper blue on the tail cone
    c.beginPath();
    for (let i = 0; i <= 100; i++) c.lineTo(X(i / 100), Y(zb(i / 100) + 0.45));
    c.lineTo(X(1), Y(5));
    c.lineTo(X(0), Y(5));
    c.closePath();
    c.fill();
  }

  // Circumferential seams (nose cone, aft cabin, tail cone) and small access panels.
  for (const ctx of [b, r]) {
    ctx.strokeStyle = ctx === b ? '#000' : 'rgb(0,150,0)';
    ctx.lineWidth = 3;
    for (const z of [-2.42, 1.05, 2.85]) {
      ctx.beginPath();
      ctx.moveTo(0, Y(z));
      ctx.lineTo(W, Y(z));
      ctx.stroke();
    }
    for (const side of [1, -1]) {
      const U = side > 0 ? (u) => X(u) : (u) => X(mirror(u));
      ctx.strokeRect(Math.min(U(0.12), U(0.17)), Y(2.6), Math.abs(U(0.17) - U(0.12)), Y(2.15) - Y(2.6));
    }
  }

  // Registration (aft fuselage, both sides) and placard under the door.
  const text = (str, u, z, heightM, sideAngle, weight = 700, font = '"Helvetica Neue", Arial, sans-serif') => {
    const pxAroundPerM = W / fus.circumferenceAt(z);
    const pxAlongPerM = H / fus.length;
    const sizePx = heightM * pxAroundPerM;
    c.save();
    c.translate(X(u), Y(z));
    c.rotate(sideAngle);
    c.scale(pxAlongPerM / pxAroundPerM, 1);
    c.fillStyle = hex(livery.text);
    c.font = `${weight} ${sizePx}px ${font}`;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText(str, 0, 0);
    c.restore();
  };
  // Right side reads tail→nose (nose to the viewer's right); left side reads nose→tail.
  text(livery.registration, 0.3, 1.4, 0.3, Math.PI / 2);
  text(livery.registration, mirror(0.3), 1.4, 0.3, -Math.PI / 2);
  if (livery.placard) {
    text(livery.placard, 0.172, -0.75, 0.045, Math.PI / 2, 600);
    text(livery.placard, mirror(0.172), -0.75, 0.045, -Math.PI / 2, 600);
  }

  const tex = (canvas, srgb) => {
    const t = new THREE.CanvasTexture(canvas);
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    return t;
  };
  return { map: tex(color, true), roughnessMap: tex(rough, false), bumpMap: tex(bump, false), interiorMask: tex(mask, false), glassMask: tex(glassMask, false), bodyMask: tex(bodyMask, false), clearcoatMap: tex(coat, false) };
}

/**
 * V-tail paint in chord/span UV space (u: 0 leading edge → 1 trailing edge, v: root → tip):
 * blue panel with two curved light swooshes, dark ruddervators and a thin red trailing edge.
 */
export function createTailMap(livery) {
  const S = 512;
  const cv = makeCanvas(S, S);
  const ctx = cv.getContext('2d');
  const P = (u, v) => [u * S, (1 - v) * S];
  ctx.fillStyle = hex(livery.tail);
  ctx.fillRect(0, 0, S, S);
  // Root blends into the azure tail cone.
  const g = ctx.createLinearGradient(0, S, 0, S * 0.72);
  g.addColorStop(0, hex(livery.tailAccent ?? livery.tail));
  g.addColorStop(1, hex(livery.tail));
  ctx.fillStyle = g;
  ctx.fillRect(0, S * 0.72, S, S * 0.28);
  ctx.strokeStyle = hex(livery.tailSwoosh ?? livery.paint);
  ctx.lineCap = 'round';
  for (const [a, cp, b, w] of [
    [[1.0, 0.1], [0.5, 0.16], [0.05, 0.6], 0.045],
    [[1.0, 0.36], [0.55, 0.42], [0.08, 0.9], 0.035],
  ]) {
    ctx.lineWidth = w * S;
    ctx.beginPath();
    ctx.moveTo(...P(...a));
    ctx.quadraticCurveTo(...P(...cp), ...P(...b));
    ctx.stroke();
  }
  ctx.fillStyle = hex(livery.ruddervator ?? livery.tail);
  ctx.fillRect(0.74 * S, 0, 0.26 * S, 0.94 * S);
  ctx.fillStyle = hex(livery.tailEdge ?? livery.tail);
  ctx.fillRect(0.955 * S, 0, 0.045 * S, 0.94 * S);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** Text decal (transparent background) — e.g. the brand name on the inboard nacelles. */
export function createTextDecal(str, colorHex, { font = '"Avenir Next", "Helvetica Neue", Arial, sans-serif', weight = 600, px = 180 } = {}) {
  const canvas = makeCanvas(1024, 256);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = hex(colorHex);
  ctx.font = `${weight} ${px}px ${font}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(str, 512, 136);
  const metrics = ctx.measureText(str);
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return { texture: t, aspect: 1024 / 256, textWidthFrac: metrics.width / 1024 };
}

/** Soft translucent disc standing in for a fast-spinning propeller. */
export function createRotorDiscTexture(bladeHex, tipHex) {
  const size = 256;
  const canvas = makeCanvas(size, size);
  const ctx = canvas.getContext('2d');
  const cc = size / 2;
  const col = new THREE.Color(bladeHex);
  const rgb = `${Math.round(col.r * 255)},${Math.round(col.g * 255)},${Math.round(col.b * 255)}`;
  const g = ctx.createRadialGradient(cc, cc, size * 0.07, cc, cc, cc);
  g.addColorStop(0, `rgba(${rgb},0)`);
  g.addColorStop(0.18, `rgba(${rgb},0.35)`);
  g.addColorStop(0.45, `rgba(${rgb},0.6)`);
  g.addColorStop(0.85, `rgba(${rgb},0.45)`);
  if (tipHex != null) {
    g.addColorStop(0.9, 'rgba(240,240,240,0.7)');
    g.addColorStop(0.97, 'rgba(240,240,240,0.3)');
  } else {
    g.addColorStop(0.96, `rgba(${rgb},0.2)`);
  }
  g.addColorStop(1, `rgba(${rgb},0)`);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
