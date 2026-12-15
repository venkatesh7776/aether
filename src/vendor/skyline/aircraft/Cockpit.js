import * as THREE from 'three';

// Cockpit interior seen from the cockpit camera, laid out after the reference photo of the
// aircraft's flight deck (inspo/Screenshot 2026-12-08 at 12.10.43 PM.png): a tall, narrow dark
// centre console under a curved hood, a portrait flight display on the left, six green motor
// bar gauges on the right, a small display below and a side-stick with a red grip on the left.
// The displays are LIVE game instruments (drawn from the simulation), not real avionics.

const W = (w, h) => {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
};

function screen(canvas, w, h) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: tex }));
  mesh.userData.noShadow = true;
  return { mesh, tex, ctx: canvas.getContext('2d'), w: canvas.width, h: canvas.height };
}

export class Cockpit {
  constructor() {
    this.group = new THREE.Group();
    const black = new THREE.MeshStandardMaterial({ color: 0x0b0c0e, roughness: 0.6, metalness: 0.1 });
    const hoodMat = new THREE.MeshPhysicalMaterial({ color: 0x0e1013, roughness: 0.32, clearcoat: 0.6, clearcoatRoughness: 0.2, side: THREE.DoubleSide });
    const bezel = new THREE.MeshStandardMaterial({ color: 0x050607, roughness: 0.3, metalness: 0.2 });

    // Centre console: tall and narrow, leaning forward at the top so the displays face the pilot.
    // Sized and placed to fit inside the narrow nose (it is visible through the glass).
    // Kept low so the pilot looks over it: the hood top sits about 20° below the horizon.
    const H = 0.7, Wc = 0.44, D = 0.26;
    const consoleMesh = new THREE.Mesh(new THREE.BoxGeometry(Wc, H, D), black);
    consoleMesh.position.set(0, 1.2, -2.15);
    consoleMesh.rotation.x = -0.62;     // displays tilted back to face the pilot
    this.group.add(consoleMesh);
    const face = D / 2 + 0.003;

    // Curved hood (glare shield) over the displays, overhanging toward the pilot.
    // Solid visor: flat underside, rounded top, overhanging the displays toward the pilot.
    const hs = new THREE.Shape();
    hs.moveTo(-0.26, 0);
    hs.lineTo(-0.24, 0.06);
    hs.quadraticCurveTo(0, 0.13, 0.24, 0.06);
    hs.lineTo(0.26, 0);
    hs.closePath();
    const hoodGeo = new THREE.ExtrudeGeometry(hs, { depth: 0.32, bevelEnabled: true, bevelThickness: 0.015, bevelSize: 0.015, bevelSegments: 3, curveSegments: 20 });
    hoodGeo.translate(0, 0, -D / 2 - 0.02);
    const hood = new THREE.Mesh(hoodGeo, hoodMat);
    hood.position.set(0, H / 2 - 0.02, 0);
    consoleMesh.add(hood);

    // Displays (bezels + live screens).
    const addScreen = (canvas, w, h, x, y) => {
      const b = new THREE.Mesh(new THREE.BoxGeometry(w + 0.02, h + 0.02, 0.012), bezel);
      b.position.set(x, y, face);
      consoleMesh.add(b);
      const s = screen(canvas, w, h);
      s.mesh.position.set(x, y, face + 0.007);
      consoleMesh.add(s.mesh);
      return s;
    };
    const top = H / 2;
    this.pfd = addScreen(W(256, 400), 0.17, 0.265, -0.112, top - 0.16);
    this.eng = addScreen(W(288, 400), 0.19, 0.265, 0.108, top - 0.16);
    this.low = addScreen(W(256, 320), 0.15, 0.17, 0, top - 0.42);

    // Side-stick on the left with a red grip.
    const stick = new THREE.Group();
    stick.position.set(-0.34, 1.22, -1.9);
    const base = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.08, 0.2), black);
    stick.add(base);
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.018, 0.14, 12), bezel);
    shaft.position.y = 0.1;
    stick.add(shaft);
    const grip = new THREE.Mesh(new THREE.SphereGeometry(0.045, 16, 12), new THREE.MeshStandardMaterial({ color: 0xb3161b, roughness: 0.45 }));
    grip.scale.set(0.85, 1.35, 1);
    grip.position.y = 0.2;
    stick.add(grip);
    this.group.add(stick);
    this.stick = stick;

    this.frame = 0;
    this.update({ pitch: 0, roll: 0, airspeed: 0, alt: 0, vs: 0, heading: 0, units: [], soc: 1, mode: 'OFF', motorsOn: false });
  }

  /** data: { pitch, roll (rad), airspeed (m/s), alt (m AGL), vs (m/s), heading (deg), units: [{ f, tilt }], soc, mode, motorsOn } */
  update(d) {
    this.drawPfd(d);
    this.drawEng(d);
    this.drawLow(d);
    this.pfd.tex.needsUpdate = this.eng.tex.needsUpdate = this.low.tex.needsUpdate = true;
  }

  drawPfd(d) {
    const { ctx, w, h } = this.pfd;
    const cx = w / 2, cy = h * 0.45;
    const ppd = 5;   // pixels per degree of pitch
    ctx.save();
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, w, h);
    ctx.beginPath();
    ctx.rect(8, 8, w - 16, h - 16);
    ctx.clip();
    ctx.translate(cx, cy);
    ctx.rotate(d.roll);
    ctx.translate(0, (d.pitch * 180 / Math.PI) * ppd);
    const sky = ctx.createLinearGradient(0, -400, 0, 0);
    sky.addColorStop(0, '#1d3fa8');
    sky.addColorStop(1, '#3f78e0');
    ctx.fillStyle = sky;
    ctx.fillRect(-400, -800, 800, 800);
    ctx.fillStyle = '#8a5a2b';
    ctx.fillRect(-400, 0, 800, 800);
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(-400, 0); ctx.lineTo(400, 0); ctx.stroke();
    ctx.font = '600 12px Menlo, monospace';
    ctx.fillStyle = '#fff';
    for (let p = -30; p <= 30; p += 5) {
      if (!p) continue;
      const y = -p * ppd, half = p % 10 ? 14 : 28;
      ctx.beginPath(); ctx.moveTo(-half, y); ctx.lineTo(half, y); ctx.stroke();
      if (!(p % 10)) ctx.fillText(String(Math.abs(p)), half + 4, y + 4);
    }
    ctx.restore();
    // Aircraft symbol.
    ctx.strokeStyle = '#ffd21f';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(cx - 60, cy); ctx.lineTo(cx - 22, cy); ctx.lineTo(cx, cy + 14); ctx.lineTo(cx + 22, cy); ctx.lineTo(cx + 60, cy);
    ctx.stroke();
    // Speed (left) and altitude (right) boxes, V/S and heading.
    ctx.fillStyle = 'rgba(0,0,0,0.6)';
    ctx.fillRect(8, cy - 18, 62, 36);
    ctx.fillRect(w - 70, cy - 18, 62, 36);
    ctx.fillStyle = '#fff';
    ctx.font = '700 20px Menlo, monospace';
    ctx.textAlign = 'center';
    ctx.fillText(String(Math.round(d.airspeed * 1.94384)), 39, cy + 7);
    ctx.fillText(String(Math.round(d.alt * 3.28084)), w - 39, cy + 7);
    ctx.font = '600 13px Menlo, monospace';
    ctx.fillStyle = '#d7e6ff';
    ctx.fillText('KT', 39, cy - 24);
    ctx.fillText('FT', w - 39, cy - 24);
    ctx.fillStyle = 'rgba(0,0,0,0.6)';
    ctx.fillRect(cx - 34, 12, 68, 26);
    ctx.fillStyle = '#fff';
    ctx.font = '700 17px Menlo, monospace';
    ctx.fillText(String(Math.round(d.heading) % 360).padStart(3, '0'), cx, 31);
    ctx.fillStyle = '#3fe07a';
    ctx.font = '700 15px Menlo, monospace';
    ctx.fillText(d.mode, cx, h - 50);
    ctx.fillStyle = '#fff';
    ctx.font = '600 14px Menlo, monospace';
    ctx.fillText(`VS ${d.vs >= 0 ? '+' : ''}${Math.round(d.vs * 196.85)}`, cx, h - 26);
    ctx.textAlign = 'left';
  }

  drawEng(d) {
    const { ctx, w, h } = this.eng;
    ctx.fillStyle = '#020403';
    ctx.fillRect(0, 0, w, h);
    const n = 6, gap = w / n;
    const top = 40, bot = 270, green = '#36e46e';
    ctx.font = '600 12px Menlo, monospace';
    ctx.textAlign = 'center';
    for (let i = 0; i < n; i++) {
      const u = d.units[i] ?? { f: 0, tilt: 0 };
      const x = gap * (i + 0.5);
      const f = Math.min(Math.max(u.f, 0), 1);
      ctx.strokeStyle = '#1b5a2f';
      ctx.lineWidth = 2;
      ctx.strokeRect(x - 13, top, 26, bot - top);
      ctx.fillStyle = green;
      const bh = (bot - top) * f;
      ctx.fillRect(x - 11, bot - bh, 22, bh);
      ctx.beginPath();
      ctx.arc(x, bot + 32, 11, 0, Math.PI * 2);
      ctx.lineWidth = 3;
      ctx.strokeStyle = green;
      ctx.stroke();
      if (d.motorsOn) { ctx.fillStyle = green; ctx.fill(); }
      ctx.fillStyle = '#9fe9b5';
      ctx.fillText(String(Math.round(u.tilt)), x, bot + 66);
    }
    ctx.fillStyle = '#9fe9b5';
    ctx.font = '700 14px Menlo, monospace';
    ctx.fillText('THR %', w / 2, 24);
    ctx.fillText(`BATT ${Math.round(d.soc * 100)}%`, w / 2, h - 22);
    ctx.textAlign = 'left';
  }

  drawLow(d) {
    const { ctx, w, h } = this.low;
    ctx.fillStyle = '#03060b';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#1f4fb8';
    ctx.fillRect(0, 0, w, 54);
    ctx.fillStyle = '#fff';
    ctx.font = '700 16px Menlo, monospace';
    ctx.textAlign = 'center';
    ctx.fillText(d.mode, w / 2, 28);
    // Transition progress (propeller angle: hover → cruise).
    const p = Math.min(Math.max(d.progress ?? 0, 0), 1);
    ctx.fillStyle = 'rgba(255,255,255,0.25)';
    ctx.fillRect(20, 38, w - 40, 8);
    ctx.fillStyle = '#3fe07a';
    ctx.fillRect(20, 38, (w - 40) * p, 8);
    // Compass rose.
    const cx = w / 2, cy = 190, r = 92;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.strokeStyle = '#2fd16b';
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.stroke();
    ctx.rotate((-d.heading * Math.PI) / 180);
    ctx.fillStyle = '#e8d34a';
    ctx.font = '700 15px Menlo, monospace';
    ['N', 'E', 'S', 'W'].forEach((l, i) => {
      ctx.save();
      ctx.rotate((i * Math.PI) / 2);
      ctx.fillText(l, 0, -r + 22);
      ctx.restore();
    });
    for (let a = 0; a < 36; a++) {
      ctx.save();
      ctx.rotate((a * Math.PI) / 18);
      ctx.beginPath(); ctx.moveTo(0, -r); ctx.lineTo(0, -r + (a % 3 ? 6 : 12)); ctx.stroke();
      ctx.restore();
    }
    ctx.restore();
    ctx.fillStyle = '#fff';
    ctx.beginPath(); ctx.moveTo(cx, cy - 18); ctx.lineTo(cx - 10, cy + 12); ctx.lineTo(cx + 10, cy + 12); ctx.closePath(); ctx.fill();
    ctx.textAlign = 'left';
  }
}
