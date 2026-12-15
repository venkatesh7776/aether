import * as THREE from 'three';

// Procedural canvas textures shared by the test range and the Dubai world. No image assets.

export function mulberry32(seed) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const rand = mulberry32(11);

export function canvasTex(size, draw, { repeat = 1, srgb = true, w = size, h = size, wrap = true } = {}) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (wrap) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat, repeat);
  t.anisotropy = 8;
  return t;
}

export function speckle(ctx, w, h, amount, alpha = 1, rnd = rand) {
  const img = ctx.getImageData(0, 0, w, h);
  for (let i = 0; i < img.data.length; i += 4) {
    const n = (rnd() - 0.5) * amount;
    img.data[i] += n; img.data[i + 1] += n; img.data[i + 2] += n * 0.9;
    img.data[i + 3] = 255 * alpha;
  }
  ctx.putImageData(img, 0, 0);
}

export function blotches(ctx, w, h, count, color, rMin, rMax, rnd = rand) {
  for (let i = 0; i < count; i++) {
    const x = rnd() * w, y = rnd() * h, r = rMin + rnd() * (rMax - rMin);
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, color);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    // drawn wrapped so the texture tiles
    for (const dx of [-w, 0, w]) for (const dy of [-h, 0, h]) {
      ctx.save(); ctx.translate(dx, dy); ctx.fillRect(x - r, y - r, 2 * r, 2 * r); ctx.restore();
    }
  }
}

export const sandTexture = () => canvasTex(1024, (ctx, w, h) => {
  ctx.fillStyle = '#c8b392';
  ctx.fillRect(0, 0, w, h);
  blotches(ctx, w, h, 40, 'rgba(150,122,88,0.1)', 80, 260);
  blotches(ctx, w, h, 40, 'rgba(228,210,178,0.1)', 80, 260);
  speckle(ctx, w, h, 18);
});

/** 1024 px = 20 m → 5 m slabs. */
export const concreteTexture = () => canvasTex(1024, (ctx, w, h) => {
  ctx.fillStyle = '#b9b7b0';
  ctx.fillRect(0, 0, w, h);
  blotches(ctx, w, h, 40, 'rgba(120,115,105,0.18)', 30, 120);
  blotches(ctx, w, h, 25, 'rgba(240,238,230,0.2)', 30, 120);
  speckle(ctx, w, h, 16);
  ctx.strokeStyle = 'rgba(70,66,60,0.65)';
  ctx.lineWidth = 3;
  for (let i = 0; i <= 4; i++) {
    const p = (i * w) / 4;
    ctx.beginPath(); ctx.moveTo(p, 0); ctx.lineTo(p, h); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, p); ctx.lineTo(w, p); ctx.stroke();
  }
});

/** Vertiport touchdown pad marking with a name. */
export function padTexture(name) {
  return canvasTex(2048, (ctx, s) => {
    const c = s / 2;
    ctx.fillStyle = '#9d9b96';
    ctx.fillRect(0, 0, s, s);
    blotches(ctx, s, s, 30, 'rgba(90,86,80,0.18)', 60, 220);
    speckle(ctx, s, s, 14);
    ctx.strokeStyle = 'rgba(40,40,40,0.08)';
    ctx.lineWidth = 30;
    for (let i = 0; i < 6; i++) {
      ctx.beginPath(); ctx.arc(c + (rand() - 0.5) * 300, c + (rand() - 0.5) * 300, 300 + rand() * 300, rand() * 6, rand() * 6 + 1.2); ctx.stroke();
    }
    ctx.strokeStyle = '#f4f4f2';
    ctx.lineWidth = 34;
    ctx.beginPath(); ctx.arc(c, c, s * 0.475, 0, Math.PI * 2); ctx.stroke();
    ctx.setLineDash([60, 50]);
    ctx.lineWidth = 16;
    ctx.beginPath(); ctx.arc(c, c, s * 0.44, 0, Math.PI * 2); ctx.stroke();
    ctx.setLineDash([]);
    ctx.strokeStyle = '#f0c23a';
    ctx.lineWidth = 46;
    ctx.beginPath(); ctx.arc(c, c, s * 0.3, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = '#f4f4f2';
    ctx.beginPath();
    const vw = s * 0.15, vh = s * 0.2, t = s * 0.045;
    ctx.moveTo(c - vw, c - vh); ctx.lineTo(c - vw + t, c - vh); ctx.lineTo(c, c + vh - t * 1.6);
    ctx.lineTo(c + vw - t, c - vh); ctx.lineTo(c + vw, c - vh); ctx.lineTo(c + t * 0.7, c + vh); ctx.lineTo(c - t * 0.7, c + vh);
    ctx.closePath(); ctx.fill();
    ctx.font = 'bold 110px "Helvetica Neue", Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(name, c, s * 0.9);
  });
}

/** Simple window-grid facade: one tile = one 4 m × 3.5 m bay. */
export const facadeTexture = () => canvasTex(256, (ctx, w, h) => {
  ctx.fillStyle = '#d9cdb6';
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#2b3a46';
  ctx.fillRect(w * 0.12, h * 0.2, w * 0.76, h * 0.55);
  ctx.fillStyle = 'rgba(160,190,210,0.35)';
  ctx.fillRect(w * 0.12, h * 0.2, w * 0.76, h * 0.12);
  speckle(ctx, w, h, 8);
});

/**
 * Tileable water normal map (sum of directional waves → height → normals).
 */
export function waterNormalTexture(size = 512, seed = 5) {
  const rnd = mulberry32(seed);
  const waves = [];
  for (let i = 0; i < 14; i++) {
    const a = rnd() * Math.PI * 2;
    const k = 1 + Math.floor(rnd() * 9);           // integer wavenumbers keep it tileable
    waves.push({ kx: Math.round(Math.cos(a) * k), ky: Math.round(Math.sin(a) * k), amp: 1 / (k + 1.5), ph: rnd() * Math.PI * 2 });
  }
  const hgt = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let v = 0;
      for (const w of waves) v += w.amp * Math.sin(((w.kx * x + w.ky * y) / size) * Math.PI * 2 + w.ph);
      hgt[y * size + x] = v;
    }
  }
  return canvasTex(size, (ctx) => {
    const img = ctx.createImageData(size, size);
    const s = 2.2;
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const hx = hgt[y * size + ((x + 1) % size)] - hgt[y * size + ((x - 1 + size) % size)];
        const hy = hgt[((y + 1) % size) * size + x] - hgt[((y - 1 + size) % size) * size + x];
        let nx = -hx * s, ny = -hy * s;
        const nz = 1, l = Math.hypot(nx, ny, nz);
        const i = (y * size + x) * 4;
        img.data[i] = (nx / l * 0.5 + 0.5) * 255;
        img.data[i + 1] = (ny / l * 0.5 + 0.5) * 255;
        img.data[i + 2] = (nz / l * 0.5 + 0.5) * 255;
        img.data[i + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
  }, { srgb: false });
}

/** Tiling lawn / planted grass (1024 px ≈ 16 m). */
export const grassTexture = () => canvasTex(512, (ctx, w, h) => {
  ctx.fillStyle = '#6f9448';
  ctx.fillRect(0, 0, w, h);
  blotches(ctx, w, h, 50, 'rgba(60,96,40,0.35)', 20, 70);
  blotches(ctx, w, h, 40, 'rgba(150,170,80,0.25)', 20, 60);
  speckle(ctx, w, h, 26);
});

/** Local street, u across (14 m: 2 m sidewalks + 2 lanes), v along (one tile = 12 m). */
export const streetTexture = () => canvasTex(256, (ctx, w, h) => {
  const px = w / 14;
  ctx.fillStyle = '#45474a';
  ctx.fillRect(0, 0, w, h);
  speckle(ctx, w, h, 12);
  ctx.fillStyle = '#c9c3b6';                       // sidewalks
  ctx.fillRect(0, 0, 2 * px, h);
  ctx.fillRect(w - 2 * px, 0, 2 * px, h);
  ctx.fillStyle = '#9d988d';                       // kerbs
  ctx.fillRect(2 * px - 2, 0, 3, h);
  ctx.fillRect(w - 2 * px - 1, 0, 3, h);
  ctx.fillStyle = '#e9e7df';                       // centre dashes
  ctx.fillRect(w / 2 - 1.5, 0, 3, h * 0.45);
  ctx.fillStyle = 'rgba(0,0,0,0.12)';
  for (let y = 0; y < h; y += 32) ctx.fillRect(0, y, 2 * px, 1);   // paving joints
}, { w: 256, h: 220 });

/**
 * Vertiport apron: concrete slabs, yellow edge line, taxi / walkway markings.
 * W, D in metres; opts.pads: [[x, z, r]] relative to the apron centre (metres);
 * opts.walk: 'west' | 'east' | 'north' | 'south' (side the passenger walkway comes from).
 */
export function apronTexture(W, D, { pads = [], walk = 'west' } = {}) {
  const ppm = 12;
  const pw = Math.round(W * ppm), ph = Math.round(D * ppm);
  const rnd = mulberry32(Math.round(W * 31 + D));
  return canvasTex(pw, (ctx, w, h) => {
    const X = (x) => (x + W / 2) * ppm, Y = (z) => (z + D / 2) * ppm;
    ctx.fillStyle = '#bdbbb5';
    ctx.fillRect(0, 0, w, h);
    blotches(ctx, w, h, Math.round(W * D / 60), 'rgba(120,115,105,0.16)', 20, 90, rnd);
    blotches(ctx, w, h, Math.round(W * D / 90), 'rgba(240,238,230,0.18)', 20, 90, rnd);
    speckle(ctx, w, h, 14, 1, rnd);
    ctx.strokeStyle = 'rgba(80,76,70,0.45)';
    ctx.lineWidth = 2;
    for (let x = 0; x <= w; x += 5 * ppm) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke(); }
    for (let y = 0; y <= h; y += 5 * ppm) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke(); }
    // Edge line.
    ctx.strokeStyle = '#e8b62c';
    ctx.lineWidth = 0.35 * ppm;
    ctx.strokeRect(1.2 * ppm, 1.2 * ppm, w - 2.4 * ppm, h - 2.4 * ppm);
    // Safety-area squares around each pad and a taxi line joining the pads.
    ctx.lineWidth = 0.25 * ppm;
    ctx.setLineDash([1.5 * ppm, 1 * ppm]);
    for (const [x, z, r] of pads) ctx.strokeRect(X(x - r - 4), Y(z - r - 4), (2 * r + 8) * ppm, (2 * r + 8) * ppm);
    ctx.setLineDash([]);
    if (pads.length > 1) {
      ctx.lineWidth = 0.3 * ppm;
      for (let i = 1; i < pads.length; i++) {
        const [ax, az, ar] = pads[i - 1], [bx, bz, br] = pads[i];
        const L = Math.hypot(bx - ax, bz - az), ux = (bx - ax) / L, uz = (bz - az) / L;
        ctx.beginPath(); ctx.moveTo(X(ax + ux * (ar + 1)), Y(az + uz * (ar + 1))); ctx.lineTo(X(bx - ux * (br + 1)), Y(bz - uz * (br + 1))); ctx.stroke();
      }
    }
    // Passenger walkway (green-edged white stripes) from the terminal side to the first pad.
    if (pads.length) {
      const [px0, pz0, pr] = pads[0];
      const toward = { west: [-1, 0], east: [1, 0], north: [0, -1], south: [0, 1] }[walk];
      const ex = toward[0] ? toward[0] * W / 2 : px0, ez = toward[1] ? toward[1] * D / 2 : pz0;
      const sx = px0 + toward[0] * (pr + 2), sz = pz0 + toward[1] * (pr + 2);
      const len = Math.hypot(ex - sx, ez - sz);
      ctx.save();
      ctx.translate(X(sx), Y(sz));
      ctx.rotate(Math.atan2(ez - sz, ex - sx));
      ctx.fillStyle = '#3f8f5a';
      ctx.fillRect(0, -1.6 * ppm, len * ppm, 0.2 * ppm);
      ctx.fillRect(0, 1.4 * ppm, len * ppm, 0.2 * ppm);
      ctx.fillStyle = '#f2f1ec';
      for (let d = 0.5; d < len - 0.5; d += 1.2) ctx.fillRect(d * ppm, -1.2 * ppm, 0.6 * ppm, 2.4 * ppm);
      ctx.restore();
    }
  }, { w: pw, h: ph, wrap: false });
}

/** Car park surface: asphalt with white bay lines. W × D metres, bays along x in rows. */
export function carParkTexture(W, D) {
  const ppm = 8;
  return canvasTex(Math.round(W * ppm), (ctx, w, h) => {
    ctx.fillStyle = '#4a4c4f';
    ctx.fillRect(0, 0, w, h);
    speckle(ctx, w, h, 12);
    ctx.fillStyle = '#e6e4dc';
    const row = 5, aisle = 7;
    for (let z = 3; z + 2 * row + aisle <= D; z += 2 * row + aisle) {
      for (const zr of [z, z + row + aisle]) {
        for (let x = 3; x <= W - 3; x += 2.6) ctx.fillRect(x * ppm, zr * ppm, 0.12 * ppm, row * ppm);
        ctx.fillRect(3 * ppm, (zr + (zr === z ? row : 0)) * ppm, (W - 6) * ppm, 0.12 * ppm);
      }
      ctx.fillStyle = 'rgba(255,255,255,0.65)';
      for (let x = 6; x < W - 6; x += 6) ctx.fillRect(x * ppm, (z + row + aisle / 2) * ppm, 2.5 * ppm, 0.15 * ppm);
      ctx.fillStyle = '#e6e4dc';
    }
  }, { w: Math.round(W * ppm), h: Math.round(D * ppm), wrap: false });
}

/** Chain-link fence panel with posts (alpha in the texture; use alphaTest). One tile = 3 m × 2 m. */
export const fenceTexture = () => canvasTex(128, (ctx, w, h) => {
  ctx.clearRect(0, 0, w, h);
  ctx.strokeStyle = 'rgba(150,155,160,0.9)';
  ctx.lineWidth = 1;
  for (let i = -h; i < w + h; i += 6) {
    ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i + h, h); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(i + h, 0); ctx.lineTo(i, h); ctx.stroke();
  }
  ctx.fillStyle = '#8d9297';
  ctx.fillRect(0, 0, 4, h);
  ctx.fillRect(0, 0, w, 3);
  ctx.fillRect(0, h - 3, w, 3);
}, { w: 192, h: 128, srgb: true });
