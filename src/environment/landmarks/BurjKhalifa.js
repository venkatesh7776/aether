import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { prismGeometry, orient, ngon } from '../prism.js';

// Burj Khalifa (828 m), built from its published architectural logic rather than a generic
// supertall: a Y-shaped ("Hymenocallis") plan of three wings around a hexagonal core, with the
// wings stepping back one at a time in a spiral (26 setbacks) up to the top of the occupied
// tower (~585 m), then the central core continuing as the pinnacle and the tapering spire.
// Dimensions are architectural approximations, not survey data.

const WING_ANGLES = [Math.PI / 2, Math.PI / 2 + (2 * Math.PI) / 3, Math.PI / 2 + (4 * Math.PI) / 3];

/** Y-plan outline: three wings (length from centre L[k], half-width hw) meeting at 120°. */
function yPlan(L, hw) {
  const pts = [];
  for (let k = 0; k < 3; k++) {
    const a = WING_ANGLES[k];
    const d = [Math.cos(a), Math.sin(a)], n = [-Math.sin(a), Math.cos(a)];
    const P = (t, s) => [d[0] * t + n[0] * s, d[1] * t + n[1] * s];
    const tipCut = hw * 0.42;          // characteristic faceted wing ends
    pts.push(P(L[k] - tipCut, -hw));
    pts.push(P(L[k], -hw * 0.45));
    pts.push(P(L[k], hw * 0.45));
    pts.push(P(L[k] - tipCut, hw));
    // Inner junction with the next wing, on the bisector.
    const b = a + Math.PI / 3;
    const r = hw / Math.sin(Math.PI / 3);
    pts.push([Math.cos(b) * r, Math.sin(b) * r]);
  }
  return orient(pts);
}

function facadeTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const ctx = c.getContext('2d');
  // Tile = 12 m wide × 12 m tall: 8 vertical stainless fins, 3 floors.
  const g = ctx.createLinearGradient(0, 0, 0, 512);
  g.addColorStop(0, '#9fb1c2');
  g.addColorStop(1, '#7f93a8');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 512, 512);
  for (let f = 0; f < 3; f++) {
    const y = (f * 512) / 3;
    ctx.fillStyle = 'rgba(40,52,66,0.55)';           // spandrel band
    ctx.fillRect(0, y + 512 / 3 - 26, 512, 22);
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    ctx.fillRect(0, y + 4, 512, 60);
  }
  for (let i = 0; i < 8; i++) {
    const x = (i * 512) / 8;
    ctx.fillStyle = '#d8dde2';                      // stainless fins
    ctx.fillRect(x, 0, 7, 512);
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    ctx.fillRect(x + 7, 0, 3, 512);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

function roughnessTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const ctx = c.getContext('2d');
  ctx.fillStyle = 'rgb(0,72,0)';             // glass: satin-glossy (spreads the low-sun glint)
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 8; i++) {
    ctx.fillStyle = 'rgb(0,95,0)';           // brushed fins
    ctx.fillRect((i * 256) / 8, 0, 5, 256);
  }
  for (let f = 0; f < 3; f++) {
    ctx.fillStyle = 'rgb(0,140,0)';
    ctx.fillRect(0, ((f + 1) * 256) / 3 - 13, 256, 11);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

export function buildBurjKhalifa({ x, z, height = 828 }) {
  const group = new THREE.Group();
  group.name = 'burj-khalifa';
  group.position.set(x, 0, z);

  const mat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    map: facadeTexture(),
    roughnessMap: roughnessTexture(),
    roughness: 1,
    metalness: 0.3,              // lower than before: the low sun's glint was blowing the shaft out
    envMapIntensity: 0.55,
    specularIntensity: 0.35,
  });
  const steel = new THREE.MeshStandardMaterial({ color: 0xc8cdd3, metalness: 0.92, roughness: 0.24 });
  const podiumMat = new THREE.MeshStandardMaterial({ color: 0x8c949c, metalness: 0.5, roughness: 0.35 });

  // --- Tower body: 27 tiers; wing lengths step back in a spiral (wing k at tiers k, k+3, …).
  const parts = [];
  const occupiedTop = 585;
  const tiers = 27;
  const L = [64, 64, 64];
  const hwBase = 15.5;
  let y = 0;
  const heights = [];
  // Lower tiers are taller (more floors between setbacks).
  let sum = 0;
  for (let i = 0; i < tiers; i++) { heights.push(1.45 - i * 0.028); sum += heights[i]; }
  for (let i = 0; i < tiers; i++) {
    const h = (heights[i] / sum) * occupiedTop;
    const hw = hwBase * (1 - (i / tiers) * 0.38);
    parts.push(prismGeometry(yPlan(L, hw), y, y + h, { tileW: 12, tileH: 12 }));
    y += h;
    const k = i % 3;
    L[k] = Math.max(hw * 1.35, L[k] - 5.1);   // this wing steps back at the next tier
  }
  // Pinnacle core: hexagonal, then round, narrowing.
  let r = 15.5;
  const pinnacleTop = 640;
  while (y < pinnacleTop - 0.5) {
    const h = Math.min(11, pinnacleTop - y);
    parts.push(prismGeometry(ngon(0, 0, r, 12, Math.PI / 12), y, y + h, { tileW: 12, tileH: 12 }));
    y += h;
    r *= 0.955;
  }
  const body = new THREE.Mesh(mergeGeometries(parts), mat);
  body.name = 'burj-body';
  body.castShadow = body.receiveShadow = true;
  group.add(body);

  // Spire: steel lattice reading as a slim tapering needle from 640 m to the tip.
  const spire = [];
  let rs = 8.5;
  while (y < height - 0.5) {
    const h = Math.min(14, height - y);
    const r1 = Math.max(0.35, rs * 0.9);
    const g = new THREE.CylinderGeometry(r1, rs, h, 12, 1);
    g.translate(0, y + h / 2, 0);
    spire.push(g);
    // Ring frames every section (catch the low sun).
    const ring = new THREE.TorusGeometry(rs * 1.04, 0.22, 4, 16);
    ring.rotateX(Math.PI / 2);
    ring.translate(0, y + 0.3, 0);
    spire.push(ring);
    y += h;
    rs = r1;
  }
  const spireMesh = new THREE.Mesh(mergeGeometries(spire.map((g) => g.toNonIndexed())), steel);
  spireMesh.castShadow = true;
  group.add(spireMesh);

  // Aviation obstruction light at the tip.
  const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.9, 10, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(1, 0.12, 0.08).multiplyScalar(8), toneMapped: false }));
  beacon.position.y = height + 0.4;
  group.add(beacon);
  group.userData.beacon = beacon;

  // Podium and the low curved annex at the base.
  const podium = new THREE.Mesh(prismGeometry(yPlan([86, 86, 86], 26), 0, 9, { tileW: 12, tileH: 12 }), podiumMat);
  podium.receiveShadow = true;
  group.add(podium);

  return { group, materials: { mat, steel, podiumMat }, height };
}
