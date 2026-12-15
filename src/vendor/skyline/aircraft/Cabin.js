import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { ringPoint } from './geometry.js';

// Passenger cabin seen through the glass: pilot seat, four passenger seats in two rows, floor
// and the rear bulkhead. Seats have dark fabric cushions on light alloy frames with X-braced
// legs (as seen through the windows of the reference render). Approximate layout, not a
// documented seating plan.

/** Interpolated loft ring at z (works inside the nose/tail caps too). */
export function ringAtZ(rings, z) {
  let i = 0;
  while (i < rings.length - 2 && rings[i + 1].z < z) i++;
  const a = rings[i], b = rings[i + 1];
  const t = THREE.MathUtils.clamp((z - a.z) / Math.max(b.z - a.z, 1e-6), 0, 1);
  const L = (k) => a[k] + ((b[k] ?? a[k]) - a[k]) * t;
  return { z, cy: L('cy'), w: L('w'), hTop: L('hTop'), hBot: L('hBot'), n: (a.n ?? 2) + ((b.n ?? 2) - (a.n ?? 2)) * t, cx: 0 };
}

/** Half-width of the fuselage section at height y (lower half), by bisection on the ring angle. */
function halfWidthAt(ring, y) {
  let lo = 0, hi = Math.PI / 2;
  const p = new THREE.Vector3();
  for (let i = 0; i < 30; i++) {
    const mid = (lo + hi) / 2;
    ringPoint(ring, mid, p);
    if (p.y < y) lo = mid; else hi = mid;
  }
  return ringPoint(ring, lo, p).x;
}

export function buildCabin(rings, { floorY = 0.8, zFrom = -1.85, zTo = 0.95 } = {}) {
  const group = new THREE.Group();
  group.name = 'cabin';
  const mats = {
    fabric: new THREE.MeshStandardMaterial({ color: 0x2b2f35, roughness: 0.9 }),
    frame: new THREE.MeshStandardMaterial({ color: 0xb9bec4, roughness: 0.35, metalness: 0.8 }),
    floor: new THREE.MeshStandardMaterial({ color: 0x33373d, roughness: 0.85 }),
    wall: new THREE.MeshStandardMaterial({ color: 0x8b9098, roughness: 0.7 }),
  };

  // Floor: a strip following the hull's width at floor height.
  {
    const pos = [], idx = [];
    const n = 40;
    for (let i = 0; i <= n; i++) {
      const z = zFrom + ((zTo - zFrom) * i) / n;
      const hw = halfWidthAt(ringAtZ(rings, z), floorY) - 0.02;
      pos.push(-hw, floorY, z, hw, floorY, z);
      if (i < n) idx.push(i * 2, i * 2 + 2, i * 2 + 1, i * 2 + 1, i * 2 + 2, i * 2 + 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    group.add(new THREE.Mesh(g, mats.floor));
  }

  // Rear bulkhead: closes the cabin so the windows show a lit wall, not the dark tail boom.
  {
    const r = ringAtZ(rings, zTo);
    const shape = new THREE.Shape();
    const p = new THREE.Vector3();
    for (let i = 0; i <= 64; i++) {
      ringPoint({ ...r, w: r.w * 0.97, hTop: r.hTop * 0.97, hBot: r.hBot * 0.97 }, (i / 64) * Math.PI * 2, p);
      if (i === 0) shape.moveTo(p.x, p.y); else shape.lineTo(p.x, p.y);
    }
    const g = new THREE.ShapeGeometry(shape, 4);
    g.rotateY(Math.PI);          // faces forward (-Z)
    g.translate(0, 0, zTo);
    group.add(new THREE.Mesh(g, mats.wall));
  }

  const cushionGeo = new RoundedBoxGeometry(0.46, 0.1, 0.46, 3, 0.04);
  const backGeo = new RoundedBoxGeometry(0.46, 0.6, 0.09, 3, 0.04);
  const headGeo = new RoundedBoxGeometry(0.28, 0.15, 0.09, 3, 0.04);
  const railGeo = new THREE.BoxGeometry(0.025, 0.025, 0.46);
  const seat = (x, zBack, cushionY) => {
    const s = new THREE.Group();
    s.position.set(x, cushionY, zBack);
    const cushion = new THREE.Mesh(cushionGeo, mats.fabric);
    cushion.position.set(0, -0.05, -0.25);
    s.add(cushion);
    const back = new THREE.Group();
    back.rotation.x = 0.2;                       // reclined: top leans aft
    const bk = new THREE.Mesh(backGeo, mats.fabric);
    bk.position.set(0, 0.32, 0);
    back.add(bk);
    const hr = new THREE.Mesh(headGeo, mats.fabric);
    hr.position.set(0, 0.7, 0.01);
    back.add(hr);
    // Alloy shell frame behind the backrest with an X brace.
    for (const sx of [-0.22, 0.22]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.66, 0.03), mats.frame);
      post.position.set(sx, 0.32, 0.06);
      back.add(post);
    }
    for (const a of [-0.62, 0.62]) {
      const brace = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.68, 0.018), mats.frame);
      brace.position.set(0, 0.32, 0.065);
      brace.rotation.z = a;
      back.add(brace);
    }
    s.add(back);
    // Side rails and X-braced legs down to the floor.
    const legH = cushionY - 0.1 - floorY;
    for (const sx of [-0.2, 0.2]) {
      const rail = new THREE.Mesh(railGeo, mats.frame);
      rail.position.set(sx, -0.11, -0.25);
      s.add(rail);
      const len = Math.hypot(legH, 0.4);
      for (const a of [-1, 1]) {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.02, len, 0.025), mats.frame);
        leg.position.set(sx, -0.11 - legH / 2, -0.25);
        leg.rotation.x = a * Math.atan2(0.4, legH);
        s.add(leg);
      }
    }
    group.add(s);
    return s;
  };

  const cushionY = floorY + 0.4;
  seat(0, -1.42, cushionY);                       // pilot (centre, behind the console)
  for (const x of [-0.33, 0.33]) {
    seat(x, -0.42, cushionY);                     // passenger row 1
    seat(x, 0.48, cushionY + 0.02);               // passenger row 2
  }
  return { group, materials: mats };
}
