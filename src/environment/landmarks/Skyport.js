import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { prismGeometry, chamferedRect, ngon } from '../prism.js';

// Downtown skyport: a fictional rooftop vertiport on a slim glass tower facing the
// Burj Khalifa. Deck markings follow the general logic of published vertiport guidance
// (touchdown and lift-off area circle, a larger final-approach area, perimeter lights, a
// windsock, safety netting below the deck edge) but are a design, not a certified layout.

function deckTexture(R, extent) {
  const S = 2048;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const ctx = c.getContext('2d');
  const px = S / extent;                    // pixels per metre (extent = deck size)
  const C = S / 2;
  // Concrete with soft weathering.
  ctx.fillStyle = '#8d8a86';
  ctx.fillRect(0, 0, S, S);
  for (let i = 0; i < 9000; i++) {
    const v = 120 + Math.random() * 40;
    ctx.fillStyle = `rgba(${v},${v - 3},${v - 8},0.05)`;
    const s = 2 + Math.random() * 18;
    ctx.fillRect(Math.random() * S, Math.random() * S, s, s);
  }
  // Expansion joints every 6 m.
  ctx.strokeStyle = 'rgba(40,40,40,0.25)';
  ctx.lineWidth = 2;
  for (let m = -extent / 2; m <= extent / 2; m += 6) {
    ctx.beginPath(); ctx.moveTo(C + m * px, 0); ctx.lineTo(C + m * px, S); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, C + m * px); ctx.lineTo(S, C + m * px); ctx.stroke();
  }
  // FATO: dark resin disc.
  ctx.fillStyle = '#2f3438';
  ctx.beginPath(); ctx.arc(C, C, R * px, 0, Math.PI * 2); ctx.fill();
  // FATO dashed perimeter.
  ctx.strokeStyle = '#f4f1ea';
  ctx.lineWidth = 0.3 * px;
  ctx.setLineDash([1.6 * px, 1.2 * px]);
  ctx.beginPath(); ctx.arc(C, C, (R - 0.5) * px, 0, Math.PI * 2); ctx.stroke();
  ctx.setLineDash([]);
  // TLOF: solid white circle.
  const tlof = R * 0.62;
  ctx.lineWidth = 0.45 * px;
  ctx.beginPath(); ctx.arc(C, C, tlof * px, 0, Math.PI * 2); ctx.stroke();
  // Touchdown/positioning circle (champagne).
  ctx.strokeStyle = '#c8ad7f';
  ctx.lineWidth = 0.5 * px;
  ctx.beginPath(); ctx.arc(C, C, tlof * 0.55 * px, 0, Math.PI * 2); ctx.stroke();
  // "V" vertiport identification marking.
  ctx.strokeStyle = '#f4f1ea';
  ctx.lineWidth = 0.9 * px;
  ctx.lineJoin = 'miter';
  ctx.beginPath();
  ctx.moveTo(C - 2.6 * px, C - 3.2 * px);
  ctx.lineTo(C, C + 3.2 * px);
  ctx.lineTo(C + 2.6 * px, C - 3.2 * px);
  ctx.stroke();
  // Weight / dimension box (fictional demo values) by the FATO edge.
  ctx.fillStyle = '#f4f1ea';
  ctx.font = `600 ${1.1 * px}px "Avenir Next", "Helvetica Neue", sans-serif`;
  ctx.textAlign = 'center';
  ctx.fillText('DOWNTOWN · VERTIPORT', C, C - (R - 2.2) * px);
  // Walkway (yellow-edged) from the lounge to the FATO edge.
  ctx.fillStyle = '#6f6c68';
  ctx.fillRect(C - 1.4 * px, C + R * px, 2.8 * px, (extent / 2 - R) * px);
  ctx.fillStyle = '#d9b54a';
  ctx.fillRect(C - 1.5 * px, C + R * px, 0.12 * px, (extent / 2 - R) * px);
  ctx.fillRect(C + 1.38 * px, C + R * px, 0.12 * px, (extent / 2 - R) * px);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 16;
  return t;
}

function towerFacade() {
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const ctx = c.getContext('2d');
  // Tile: 12 m × 12 m — 4 bays, 3 floors of navy-silver glass with slim mullions.
  ctx.fillStyle = '#c3c8cf';
  ctx.fillRect(0, 0, 512, 512);
  for (let f = 0; f < 3; f++) {
    for (let b = 0; b < 4; b++) {
      const x = b * 128 + 3, y = f * (512 / 3) + 3;
      const g = ctx.createLinearGradient(0, y, 0, y + 512 / 3 - 6);
      g.addColorStop(0, '#4c6079');
      g.addColorStop(1, '#22324a');
      ctx.fillStyle = g;
      ctx.fillRect(x, y, 122, 512 / 3 - 30);
      ctx.fillStyle = '#1b2638';
      ctx.fillRect(x, y + 512 / 3 - 30, 122, 24);
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

export function buildSkyport({ x, z, height, footprint, deckRadius, deckRotation = 0 }) {
  const group = new THREE.Group();
  group.name = 'skyport';
  group.position.set(x, 0, z);
  group.rotation.y = deckRotation;
  const W = footprint;
  const mats = {
    glass: new THREE.MeshPhysicalMaterial({ map: towerFacade(), metalness: 0.65, roughness: 0.16, envMapIntensity: 1.3, clearcoat: 0.5 }),
    concrete: new THREE.MeshStandardMaterial({ color: 0xb7b2aa, roughness: 0.85 }),
    deck: new THREE.MeshStandardMaterial({ map: deckTexture(deckRadius, W), roughness: 0.82 }),
    metal: new THREE.MeshStandardMaterial({ color: 0xc4c9d0, metalness: 0.85, roughness: 0.3 }),
    darkMetal: new THREE.MeshStandardMaterial({ color: 0x2a2f36, metalness: 0.6, roughness: 0.45 }),
    balustrade: new THREE.MeshPhysicalMaterial({ color: 0xbfd2dc, roughness: 0.05, transmission: 0, transparent: true, opacity: 0.28, metalness: 0.1, depthWrite: false }),
    net: new THREE.MeshStandardMaterial({ color: 0x3a3f45, roughness: 0.8, transparent: true, opacity: 0.55, side: THREE.DoubleSide }),
    lounge: new THREE.MeshStandardMaterial({ color: 0x3a3430, emissive: 0xffcf96, emissiveIntensity: 0.14, roughness: 0.6 }),
    loungeGlass: new THREE.MeshPhysicalMaterial({ color: 0x9fb4c2, metalness: 0.2, roughness: 0.04, transparent: true, opacity: 0.35, envMapIntensity: 1.6, depthWrite: false }),
    edgeLight: new THREE.MeshBasicMaterial({ color: new THREE.Color(0.2, 1.0, 0.45).multiplyScalar(4), toneMapped: false }),
    padLight: new THREE.MeshBasicMaterial({ color: new THREE.Color(1.0, 0.85, 0.55).multiplyScalar(5), toneMapped: false }),
    sock: new THREE.MeshStandardMaterial({ color: 0xf06a28, roughness: 0.7, side: THREE.DoubleSide }),
  };

  // Tower: chamfered square shaft, a slight taper in two steps, and a crown ring below the deck.
  const shaft = [];
  const top = height - 4.5;
  shaft.push(prismGeometry(chamferedRect(0, 0, W, W, 6), 0, top * 0.55, { tileW: 12, tileH: 12 }));
  shaft.push(prismGeometry(chamferedRect(0, 0, W - 2, W - 2, 6), top * 0.55, top, { tileW: 12, tileH: 12, uOffset: 3 }));
  const tower = new THREE.Mesh(mergeGeometries(shaft), mats.glass);
  tower.name = 'skyport-tower';
  tower.castShadow = tower.receiveShadow = true;
  group.add(tower);

  // Deck slab (cantilevers 3 m past the shaft) with a dark edge fascia.
  const deckW = W + 6;
  const slab = new THREE.Mesh(prismGeometry(chamferedRect(0, 0, deckW, deckW, 7), top, height, { tileW: 4, tileH: 4 }), mats.darkMetal);
  slab.castShadow = slab.receiveShadow = true;
  group.add(slab);
  const deckTop = new THREE.Mesh(new THREE.PlaneGeometry(deckW, deckW), mats.deck);
  deckTop.rotation.x = -Math.PI / 2;
  deckTop.position.y = height + 0.02;
  deckTop.receiveShadow = true;
  deckTop.name = 'skyport-deck';
  group.add(deckTop);
  // The deck texture was drawn for a W-wide area; stretch UVs so 1 m = 1 m.
  {
    const uv = deckTop.geometry.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, 0.5 + (uv.getX(i) - 0.5) * (deckW / W), 0.5 + (uv.getY(i) - 0.5) * (deckW / W));
  }

  // Safety net shelf below the deck edge, all round.
  {
    const r = deckW / 2;
    const geos = [];
    const o = new THREE.Object3D();
    for (let side = 0; side < 4; side++) {
      // Net strip 1.6 m deep, hanging 0.6 m below the deck edge and tilted up 20° outward.
      const g = new THREE.PlaneGeometry(deckW - 6, 1.6);
      g.rotateX(-Math.PI / 2);          // horizontal, depth along z
      g.translate(0, 0, 0.8);           // inner edge at the slab
      g.rotateX(-0.35);                 // outer edge rises
      o.rotation.set(0, (side * Math.PI) / 2, 0);
      o.position.set(0, height - 0.6, 0);
      o.updateMatrix();
      g.translate(0, 0, 0);
      g.applyMatrix4(new THREE.Matrix4().makeTranslation(0, 0, r).premultiply(o.matrix));
      geos.push(g);
    }
    const net = new THREE.Mesh(mergeGeometries(geos), mats.net);
    group.add(net);
  }

  // Glass balustrade on three sides of the deck (open toward the approach side, -Z).
  {
    const r = deckW / 2 - 0.4;
    const posts = [];
    const panels = [];
    const runs = [[[-r, r], [r, r]], [[-r, -r * 0.3], [-r, r]], [[r, -r * 0.3], [r, r]]];
    for (const [[x0, z0], [x1, z1]] of runs) {
      const len = Math.hypot(x1 - x0, z1 - z0);
      const p = new THREE.PlaneGeometry(len, 1.1);
      p.rotateY(Math.atan2(-(z1 - z0), x1 - x0));
      p.translate((x0 + x1) / 2, height + 0.55, (z0 + z1) / 2);
      panels.push(p);
      const rail = new THREE.BoxGeometry(len, 0.06, 0.08);
      rail.rotateY(Math.atan2(-(z1 - z0), x1 - x0));
      rail.translate((x0 + x1) / 2, height + 1.12, (z0 + z1) / 2);
      posts.push(rail);
    }
    group.add(new THREE.Mesh(mergeGeometries(panels), mats.balustrade));
    group.add(new THREE.Mesh(mergeGeometries(posts), mats.metal));
  }

  // FATO perimeter lights (green, flush) and TLOF floodlight pucks.
  {
    const geos = [], pads = [];
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      const g = new THREE.CylinderGeometry(0.11, 0.13, 0.07, 10);
      g.translate(Math.cos(a) * deckRadius, height + 0.04, Math.sin(a) * deckRadius);
      geos.push(g);
    }
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
      const g = new THREE.CylinderGeometry(0.16, 0.18, 0.06, 10);
      g.translate(Math.cos(a) * deckRadius * 0.66, height + 0.04, Math.sin(a) * deckRadius * 0.66);
      pads.push(g);
    }
    group.add(new THREE.Mesh(mergeGeometries(geos), mats.edgeLight));
    group.add(new THREE.Mesh(mergeGeometries(pads), mats.padLight));
  }

  // Passenger lounge pavilion at the +Z edge: glass box under a thin cantilevered roof.
  {
    const lz = deckW / 2 - 5.2;
    const lounge = new THREE.Group();
    lounge.position.set(0, height, lz);
    const core = new THREE.Mesh(new THREE.BoxGeometry(12, 3.2, 6), mats.lounge);
    core.position.y = 1.6;
    lounge.add(core);
    const skin = new THREE.Mesh(new THREE.BoxGeometry(12.2, 3.3, 6.2), mats.loungeGlass);
    skin.position.y = 1.65;
    skin.renderOrder = 3;
    lounge.add(skin);
    const roof = new THREE.Mesh(new THREE.BoxGeometry(16, 0.28, 10.5), mats.metal);
    roof.position.set(0, 3.45, -1.6);
    roof.castShadow = roof.receiveShadow = true;
    lounge.add(roof);
    for (const sx of [-7.6, 7.6]) {
      const col = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 3.3, 10), mats.metal);
      col.position.set(sx, 1.65, -6.4);
      lounge.add(col);
    }
    group.add(lounge);
  }

  // Windsock on a mast at a deck corner.
  {
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.07, 5, 8), mats.metal);
    mast.position.set(-deckW / 2 + 2, height + 2.5, deckW / 2 - 2);
    group.add(mast);
    const sock = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.38, 2.2, 14, 1, true), mats.sock);
    sock.rotation.z = Math.PI / 2 + 0.25;
    sock.position.set(-deckW / 2 + 2 + 1.1, height + 4.7, deckW / 2 - 2);
    group.add(sock);
    group.userData.sock = sock;
  }

  // Crown uplight ring just below the deck (warm).
  {
    const ring = new THREE.Mesh(prismGeometry(chamferedRect(0, 0, W + 0.3, W + 0.3, 6), top - 0.8, top - 0.5, { cap: false }), new THREE.MeshBasicMaterial({ color: new THREE.Color(1, 0.86, 0.66).multiplyScalar(1.6), toneMapped: false }));
    group.add(ring);
  }

  group.traverse((o) => { if (o.isMesh && o.receiveShadow === false && o.material !== mats.balustrade) o.receiveShadow = true; });
  return { group, deckY: height, mats, deckRadius };
}

export { ngon };
