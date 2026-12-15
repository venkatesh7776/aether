import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { SEATS, SEAT_GEOMETRY } from '../config/aether.js';
import { halfWidth, roofAt, ring, DOOR, surfacePoint, surfaceNormal } from './hull.js';
import { ringPoint } from '../vendor/skyline/aircraft/geometry.js';

// Premium, minimalist cabin for the vendor Joby S4 airframe: 1 pilot + 4 passengers.
// Every surface is generated from the fuselage cross-sections (hull.js), so it fits the real
// airframe; tests/cabin-fit.test.mjs checks clearances, headroom, knee room and sightlines.
//
// Seat frame: group origin at (x, cushionTop, zBack); forward is -Z.

export const SEAT_DIMS = {
  width: 0.48,           // cushion width
  depth: 0.5,            // cushion depth (front edge at zBack - depth)
  backHeight: 0.74,
  backThick: 0.1,
  recline: 0.2,          // rad, backrest top leans aft
  armHeight: 0.21,       // above cushion top
  armWidth: 0.06,
  armGap: 0.015,         // armrest inner face to cushion side
  headrest: [0.34, 0.2, 0.1],
};
export const CABIN = {
  floorY: SEAT_GEOMETRY.floorY,
  zFront: -1.95,         // forward end of the cabin floor (under the console)
  zAft: 0.98,            // rear bulkhead
  sidewallTop: 1.06,     // dado panels stop below the window band (glass starts ~1.10 m)
};

// --- Procedural textures -----------------------------------------------------------------------
function canvasTexture(size, draw, srgb = true, repeat = 1) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  draw(c.getContext('2d'), size);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat, repeat);
  t.anisotropy = 8;
  return t;
}

/** Leather grain + horizontal quilted channels with stitching, as a bump map. */
function quiltBump(channels) {
  return canvasTexture(512, (ctx, S) => {
    ctx.fillStyle = '#808080';
    ctx.fillRect(0, 0, S, S);
    for (let i = 0; i < 9000; i++) {
      const v = 118 + Math.random() * 20;
      ctx.fillStyle = `rgb(${v},${v},${v})`;
      ctx.fillRect(Math.random() * S, Math.random() * S, 2, 2);
    }
    if (channels) {
      const h = S / channels;
      for (let i = 0; i < channels; i++) {
        const g = ctx.createLinearGradient(0, i * h, 0, (i + 1) * h);
        g.addColorStop(0, 'rgba(0,0,0,0.55)');
        g.addColorStop(0.18, 'rgba(255,255,255,0.18)');
        g.addColorStop(0.82, 'rgba(255,255,255,0.18)');
        g.addColorStop(1, 'rgba(0,0,0,0.55)');
        ctx.fillStyle = g;
        ctx.fillRect(0, i * h, S, h);
        ctx.fillStyle = 'rgba(0,0,0,0.6)';
        for (let x = 0; x < S; x += 10) ctx.fillRect(x, i * h + 5, 5, 2);   // stitch line
      }
    }
  }, false);
}

function carpetTexture() {
  return canvasTexture(512, (ctx, S) => {
    ctx.fillStyle = '#272b33';
    ctx.fillRect(0, 0, S, S);
    for (let i = 0; i < 26000; i++) {
      const v = 30 + Math.random() * 26;
      ctx.fillStyle = `rgba(${v},${v + 3},${v + 9},0.55)`;
      ctx.fillRect(Math.random() * S, Math.random() * S, 1.5, 1.5);
    }
  }, true, 3);
}

// --- Geometry helpers -----------------------------------------------------------------------------
/** Flat strap along a polyline (points in seat space), lying on surfaces with the given up hint. */
function strapGeometry(points, width, upHint) {
  const pos = [], idx = [], nrm = [], uv = [];
  const t = new THREE.Vector3(), side = new THREE.Vector3(), n = new THREE.Vector3();
  let acc = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[Math.max(0, i - 1)], b = points[Math.min(points.length - 1, i + 1)];
    t.subVectors(b, a).normalize();
    side.crossVectors(t, upHint).normalize();
    n.crossVectors(side, t).normalize();
    const p = points[i];
    pos.push(p.x - side.x * width / 2, p.y - side.y * width / 2, p.z - side.z * width / 2);
    pos.push(p.x + side.x * width / 2, p.y + side.y * width / 2, p.z + side.z * width / 2);
    nrm.push(n.x, n.y, n.z, n.x, n.y, n.z);
    if (i > 0) acc += points[i].distanceTo(points[i - 1]);
    uv.push(0, acc * 8, 1, acc * 8);
    if (i < points.length - 1) {
      const k = i * 2;
      idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

/** Surface following the hull between two heights, inset from the skin (one side, x sign s). */
function hullBand(s, zA, zB, yA, yB, inset, nz = 48, ny = 10) {
  const pos = [], uv = [], idx = [];
  for (let j = 0; j <= nz; j++) {
    const z = zA + ((zB - zA) * j) / nz;
    for (let i = 0; i <= ny; i++) {
      const y = yA + ((yB - yA) * i) / ny;
      const x = halfWidth(z, y, inset);
      pos.push(s * x, y, z);
      uv.push((z - zA) * 2, y * 2);
    }
  }
  const row = ny + 1;
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < ny; i++) {
      const a = j * row + i, b = a + 1, c = a + row, d = c + 1;
      if (s > 0) idx.push(a, b, c, b, d, c); else idx.push(a, c, b, b, c, d);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

export class AircraftInterior {
  /** model: the vendor model group (model frame); vendorInterior: vendor interior group. */
  constructor(model, vendorInterior) {
    this.group = new THREE.Group();
    this.group.name = 'aether-interior';
    model.add(this.group);
    // Replace the vendor's simple seats/floor/bulkhead (kept in the vendor file, just hidden).
    const vendorCabin = vendorInterior.getObjectByName('cabin');
    if (vendorCabin) vendorCabin.visible = false;
    // Warm the vendor lining (the shell with the window cut-outs) to the cabin's ivory.
    const shell = vendorInterior.children[0];
    shell.material.color.set(0xd9d2c5);
    shell.material.roughness = 0.88;

    const leatherBump = quiltBump(6);
    const plainBump = quiltBump(0);
    this.mats = {
      leather: new THREE.MeshPhysicalMaterial({ color: 0xe8dfcf, roughness: 0.52, bumpMap: leatherBump, bumpScale: 1.6, sheen: 0.4, sheenRoughness: 0.6, sheenColor: 0xffffff }),
      leatherPlain: new THREE.MeshPhysicalMaterial({ color: 0xe8dfcf, roughness: 0.5, bumpMap: plainBump, bumpScale: 0.6, sheen: 0.3, sheenRoughness: 0.6 }),
      pilotLeather: new THREE.MeshPhysicalMaterial({ color: 0x1c2333, roughness: 0.48, bumpMap: leatherBump, bumpScale: 1.6, sheen: 0.5, sheenColor: 0x8899bb }),
      shell: new THREE.MeshPhysicalMaterial({ color: 0x15213a, roughness: 0.35, metalness: 0.2, clearcoat: 0.6, clearcoatRoughness: 0.2 }),
      aluminium: new THREE.MeshStandardMaterial({ color: 0xc8ccd1, metalness: 0.92, roughness: 0.3 }),
      champagne: new THREE.MeshStandardMaterial({ color: 0xc8ad7f, metalness: 0.85, roughness: 0.32 }),
      belt: new THREE.MeshStandardMaterial({ color: 0x2e3542, roughness: 0.82, side: THREE.DoubleSide, bumpMap: plainBump, bumpScale: 0.4 }),
      carpet: new THREE.MeshStandardMaterial({ map: carpetTexture(), roughness: 0.97 }),
      panel: new THREE.MeshPhysicalMaterial({ color: 0xeeeae2, roughness: 0.62, bumpMap: plainBump, bumpScale: 0.3, side: THREE.DoubleSide }),
      trim: new THREE.MeshStandardMaterial({ color: 0x9aa0a8, metalness: 0.8, roughness: 0.35 }),
      led: new THREE.MeshBasicMaterial({ color: new THREE.Color(1.0, 0.9, 0.76).multiplyScalar(2.2), toneMapped: false }),
      reading: new THREE.MeshBasicMaterial({ color: new THREE.Color(1.0, 0.93, 0.82).multiplyScalar(1.3), toneMapped: false }),
    };

    this.buildFloor();
    this.buildSidewalls();
    this.buildHeadliner();
    this.buildBulkhead();
    this.buildDoorFrame();
    this.seats = new Map();
    for (const def of SEATS) this.seats.set(def.id, this.buildSeat(def));
    this.buildLights();

    this.group.traverse((o) => {
      if (o.isMesh && !o.material.isMeshBasicMaterial) { o.castShadow = true; o.receiveShadow = true; }
    });
  }

  buildFloor() {
    const { floorY, zFront, zAft } = CABIN;
    const pos = [], uv = [], idx = [];
    const n = 48;
    for (let i = 0; i <= n; i++) {
      const z = zFront + ((zAft - zFront) * i) / n;
      const hw = halfWidth(z, floorY, 0.03);
      pos.push(-hw, floorY, z, hw, floorY, z);
      uv.push(-hw, z, hw, z);
      if (i < n) idx.push(i * 2, i * 2 + 2, i * 2 + 1, i * 2 + 1, i * 2 + 2, i * 2 + 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    const floor = new THREE.Mesh(g, this.mats.carpet);
    floor.name = 'cabin-floor';
    this.group.add(floor);
    // Brushed aluminium threshold along the door sill (right side).
    const sill = [];
    for (let z = DOOR.zf + 0.15; z <= DOOR.za - 0.15; z += 0.05) sill.push(new THREE.Vector3(halfWidth(z, floorY + 0.01, 0.06), floorY + 0.012, z));
    this.group.add(new THREE.Mesh(strapGeometry(sill, 0.1, new THREE.Vector3(0, 1, 0)), this.mats.aluminium));
  }

  buildSidewalls() {
    const { floorY, sidewallTop } = CABIN;
    const geos = [];
    for (const s of [-1, 1]) geos.push(hullBand(s, -1.85, 0.94, floorY, sidewallTop, 0.045));
    const walls = new THREE.Mesh(mergeGeometries(geos), this.mats.panel);
    walls.name = 'cabin-sidewalls';
    this.group.add(walls);
    // Champagne capping rail along the top of the dado panels.
    const rails = [];
    for (const s of [-1, 1]) {
      const pts = [];
      for (let z = -1.8; z <= 0.92; z += 0.04) pts.push(new THREE.Vector3(s * halfWidth(z, sidewallTop, 0.06), sidewallTop + 0.008, z));
      rails.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 80, 0.014, 8));
    }
    this.group.add(new THREE.Mesh(mergeGeometries(rails), this.mats.champagne));
  }

  buildHeadliner() {
    // Central roof panel between the two window bands, with a warm LED line and reading lights.
    const pos = [], idx = [];
    const xs = [-0.27, -0.14, 0, 0.14, 0.27];
    const zs = [];
    for (let z = -1.45; z <= 0.92; z += 0.06) zs.push(z);
    for (const z of zs) for (const x of xs) pos.push(x, roofAt(z, x, 0.05), z);
    const row = xs.length;
    for (let j = 0; j < zs.length - 1; j++) {
      for (let i = 0; i < row - 1; i++) {
        const a = j * row + i, b = a + 1, c = a + row, d = c + 1;
        idx.push(a, c, b, b, c, d);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    const head = new THREE.Mesh(g, this.mats.panel);
    head.name = 'cabin-headliner';
    this.group.add(head);
    // LED line.
    const led = [];
    for (let z = -1.35; z <= 0.85; z += 0.05) led.push(new THREE.Vector3(0, roofAt(z, 0, 0.056), z));
    this.group.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(led), 60, 0.006, 6), this.mats.led));
    // Reading lights above each passenger seat.
    const pucks = [];
    for (const s of SEATS.filter((q) => !q.pilot)) {
      const z = s.z - 0.25, x = s.x * 0.55;
      const p = new THREE.CylinderGeometry(0.03, 0.03, 0.012, 16);
      p.translate(x, roofAt(z, x, 0.058), z);
      pucks.push(p);
    }
    this.group.add(new THREE.Mesh(mergeGeometries(pucks), this.mats.reading));
  }

  buildBulkhead() {
    const { zAft, floorY } = CABIN;
    const r = ring(zAft);
    const shape = new THREE.Shape();
    const p = new THREE.Vector3();
    let first = true;
    for (let i = 0; i <= 64; i++) {
      ringPoint({ ...r, w: r.w - 0.04, hTop: r.hTop - 0.04, hBot: r.hBot - 0.04 }, (i / 64) * Math.PI * 2, p);
      const y = Math.max(p.y, floorY);
      if (first) { shape.moveTo(p.x, y); first = false; } else shape.lineTo(p.x, y);
    }
    const g = new THREE.ShapeGeometry(shape, 6);
    g.rotateY(Math.PI);
    g.translate(0, 0, zAft);
    const wall = new THREE.Mesh(g, this.mats.panel);
    wall.name = 'cabin-bulkhead';
    this.group.add(wall);
    // Navy upholstered panel with a horizontal champagne accent line and a soft cove light.
    const pad = new THREE.Mesh(new RoundedBoxGeometry(0.98, 0.62, 0.04, 3, 0.02), this.mats.shell);
    pad.position.set(0, floorY + 0.95, zAft - 0.03);
    this.group.add(pad);
    const accent = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.008, 0.01), this.mats.champagne);
    accent.position.set(0, floorY + 1.3, zAft - 0.055);
    this.group.add(accent);
    const cove = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.006, 0.01), this.mats.led);
    cove.position.set(0, floorY + 1.34, zAft - 0.05);
    this.group.add(cove);
  }

  buildDoorFrame() {
    // Inner trim around the door aperture (seen when the door is open), on the airframe side.
    const pts = [];
    const { zf, za, ul, uh } = DOOR;
    const edge = [];
    for (let z = zf + 0.3; z <= za - 0.3; z += 0.08) edge.push([ul, z]);
    for (let u = ul + 0.02; u <= DOOR.uTop - 0.02; u += 0.02) edge.push([u, za - 0.02]);
    for (let z = za - 0.05; z >= zf + 0.12; z -= 0.08) edge.push([DOOR.uTop, z]);
    for (let u = DOOR.uTop - 0.02; u >= ul + 0.03; u -= 0.02) edge.push([u, zf + 0.02 + 0.1 * (u - ul) / (uh - ul)]);
    const p = new THREE.Vector3(), n = new THREE.Vector3();
    for (const [u, z] of edge) {
      surfacePoint(u, z, p);
      surfaceNormal(u, z, n);
      pts.push(p.clone().addScaledVector(n, -0.03));
    }
    const curve = new THREE.CatmullRomCurve3(pts, true);
    this.doorFrame = new THREE.Mesh(new THREE.TubeGeometry(curve, 220, 0.018, 8, true), this.mats.trim);
    this.doorFrame.name = 'door-frame';
    this.group.add(this.doorFrame);
  }

  buildSeat(def) {
    const D = SEAT_DIMS;
    const pilot = !!def.pilot;
    const cushionTop = SEAT_GEOMETRY.cushionTop;
    const g = new THREE.Group();
    g.name = `seat-${def.id}`;
    g.position.set(def.x, cushionTop, def.z);
    g.userData.seatId = def.id;

    const leather = pilot ? this.mats.pilotLeather : this.mats.leather.clone();
    const leatherPlain = pilot ? this.mats.pilotLeather : this.mats.leatherPlain.clone();
    const add = (geo, mat, x, y, z, rx = 0) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      m.rotation.x = rx;
      g.add(m);
      return m;
    };

    // Cushion with a rolled front edge.
    add(new RoundedBoxGeometry(D.width, 0.1, D.depth, 4, 0.04), leather, 0, -0.05, -D.depth / 2);
    const roll = new THREE.CapsuleGeometry(0.055, D.width - 0.12, 6, 14);
    roll.rotateZ(Math.PI / 2);
    add(roll, leatherPlain, 0, -0.045, -D.depth + 0.04);

    // Backrest (reclined about its base), side bolsters, headrest with wings, rear shell.
    const back = new THREE.Group();
    back.rotation.x = D.recline;
    g.add(back);
    const b = (geo, mat, x, y, z, ry = 0) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      m.rotation.y = ry;
      back.add(m);
      return m;
    };
    b(new RoundedBoxGeometry(D.width - 0.1, D.backHeight - 0.12, D.backThick, 4, 0.035), leather, 0, D.backHeight / 2 - 0.02, 0);
    for (const sx of [-1, 1]) {
      b(new RoundedBoxGeometry(0.075, D.backHeight - 0.2, 0.15, 4, 0.034), leatherPlain, sx * (D.width / 2 - 0.04), D.backHeight / 2 - 0.06, -0.02, -sx * 0.22);
    }
    const [hw, hh, hd] = D.headrest;
    b(new RoundedBoxGeometry(hw, hh, hd, 4, 0.04), leatherPlain, 0, D.backHeight + 0.04, -0.005);
    const shell = b(new RoundedBoxGeometry(D.width + 0.02, D.backHeight + 0.18, 0.035, 3, 0.016), this.mats.shell, 0, D.backHeight / 2 + 0.05, D.backThick / 2 + 0.016);
    shell.name = 'seat-shell';

    // Seat number on the back shell (seen by the row behind) — champagne inlay.
    if (!pilot) {
      const c = document.createElement('canvas');
      c.width = 256; c.height = 128;
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#c8ad7f';
      ctx.font = '500 84px "Avenir Next", "Helvetica Neue", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(def.id, 128, 68);
      const t = new THREE.CanvasTexture(c);
      t.colorSpace = THREE.SRGBColorSpace;
      const label = new THREE.Mesh(new THREE.PlaneGeometry(0.12, 0.06), new THREE.MeshStandardMaterial({ map: t, transparent: true, metalness: 0.6, roughness: 0.35 }));
      label.position.set(0, D.backHeight - 0.02, D.backThick / 2 + 0.035);
      back.add(label);
    }

    // Armrests (passenger seats: both sides; pilot: outboard pads only).
    for (const sx of [-1, 1]) {
      const ax = sx * (D.width / 2 + D.armGap + D.armWidth / 2);
      add(new RoundedBoxGeometry(D.armWidth, 0.05, 0.34, 3, 0.02), leatherPlain, ax, D.armHeight, -0.2);
      add(new THREE.BoxGeometry(0.02, D.armHeight, 0.03), this.mats.aluminium, ax, D.armHeight / 2 - 0.02, -0.12);
    }

    // Frame: side rails, energy-absorbing legs, floor tracks.
    const legH = cushionTop - 0.1 - CABIN.floorY;
    for (const sx of [-1, 1]) {
      add(new THREE.BoxGeometry(0.03, 0.03, D.depth - 0.04), this.mats.aluminium, sx * (D.width / 2 - 0.05), -0.115, -D.depth / 2);
      for (const zz of [-0.08, -D.depth + 0.1]) {
        add(new THREE.BoxGeometry(0.035, legH, 0.05), this.mats.aluminium, sx * (D.width / 2 - 0.05), -0.1 - legH / 2, zz);
      }
      add(new THREE.BoxGeometry(0.05, 0.012, D.depth + 0.08), this.mats.trim, sx * (D.width / 2 - 0.05), CABIN.floorY - cushionTop + 0.006, -D.depth / 2);
    }

    // 4-point harness lying on the empty seat: shoulder straps down the backrest onto the
    // cushion, lap belts from the hips to a central buckle.
    const strapUp = new THREE.Vector3(0, 0, -1);
    const cosR = Math.cos(D.recline), sinR = Math.sin(D.recline);
    const onBack = (x, h) => new THREE.Vector3(x, h * cosR + 0.005, h * sinR - D.backThick / 2 - 0.012);
    const buckle = new THREE.Vector3(0, 0.012, -0.24);
    const straps = [];
    for (const sx of [-1, 1]) {
      const pts = [onBack(sx * 0.1, D.backHeight - 0.08), onBack(sx * 0.09, 0.45), onBack(sx * 0.07, 0.15), new THREE.Vector3(sx * 0.06, 0.02, -0.09), new THREE.Vector3(sx * 0.035, 0.014, -0.2), buckle.clone().setX(sx * 0.02)];
      straps.push(strapGeometry(pts, 0.044, strapUp));
      const lap = [new THREE.Vector3(sx * (D.width / 2 - 0.02), 0.03, -0.07), new THREE.Vector3(sx * 0.16, 0.016, -0.16), new THREE.Vector3(sx * 0.05, 0.013, -0.23), buckle.clone().setX(sx * 0.03)];
      straps.push(strapGeometry(lap, 0.046, new THREE.Vector3(0, 1, 0)));
    }
    add(mergeGeometries(straps), this.mats.belt, 0, 0, 0);
    add(new RoundedBoxGeometry(0.085, 0.016, 0.07, 2, 0.006), this.mats.aluminium, 0, 0.012, -0.24);
    add(new THREE.CylinderGeometry(0.016, 0.016, 0.006, 16), this.mats.champagne, 0, 0.022, -0.24);

    // Selection halo on the floor (passenger seats).
    if (!pilot) {
      const haloMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xc8ad7f), transparent: true, opacity: 0, depthWrite: false, toneMapped: false });
      const halo = new THREE.Mesh(new THREE.RingGeometry(0.26, 0.3, 48), haloMat);
      halo.rotation.x = -Math.PI / 2;
      halo.position.set(0, CABIN.floorY - cushionTop + 0.004, -D.depth / 2 + 0.02);
      halo.renderOrder = 2;
      g.add(halo);
      g.userData.halo = halo;
    }

    g.traverse((o) => { if (o.isMesh) o.userData.seatId = def.id; });
    g.userData.leather = [leather, leatherPlain];
    g.userData.def = def;
    this.group.add(g);
    return g;
  }

  buildLights() {
    // Two soft warm fills inside the cabin (no shadows). Intensity is driven by the scene state.
    this.lights = [];
    for (const z of [-1.0, 0.25]) {
      const l = new THREE.PointLight(0xffe2bd, 0, 3.2, 1.6);
      l.position.set(0, 2.2, z);
      this.group.add(l);
      this.lights.push(l);
    }
  }

  setCabinLight(k) {
    for (const l of this.lights) l.intensity = 1.6 * k;
  }

  /** Visual state of a passenger seat: 'available' | 'hover' | 'selected' | 'occupied'. */
  setSeatState(id, state, time = 0) {
    const g = this.seats.get(id);
    if (!g || g.userData.def.pilot) return;
    const [leather, plain] = g.userData.leather;
    const halo = g.userData.halo;
    const champagne = new THREE.Color(0xc8ad7f);
    let emissive = 0, haloOpacity = 0, tint = 0xe8dfcf;
    if (state === 'hover') { emissive = 0.07; haloOpacity = 0.55; }
    if (state === 'selected') { emissive = 0.05 + 0.03 * Math.sin(time * 3); haloOpacity = 0.95; tint = 0xeadcc2; }
    if (state === 'occupied') { tint = 0x9c978f; haloOpacity = 0.0; }
    for (const m of [leather, plain]) {
      m.color.set(tint);
      m.emissive.copy(champagne).multiplyScalar(emissive);
    }
    halo.material.opacity = haloOpacity;
    halo.material.color.set(state === 'occupied' ? 0x7d828a : 0xc8ad7f).multiplyScalar(state === 'selected' ? 2.2 : 1.4);
  }

  /** Model-frame eye point of a seat (seated adult, head against the headrest). */
  static eyeOf(def) {
    const cushionTop = SEAT_GEOMETRY.cushionTop;
    return new THREE.Vector3(def.x, cushionTop + SEAT_GEOMETRY.eyeAboveCushion, def.z - 0.06);
  }
}
