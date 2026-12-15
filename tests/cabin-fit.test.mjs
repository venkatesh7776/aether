// Cabin fit and door-swing verification against the real (vendor) airframe geometry.
// Run: node tests/cabin-fit.test.mjs
import * as THREE from 'three';
import { VENDOR_CONFIG as CONFIG, SEATS, SEAT_GEOMETRY } from '../src/config/aether.js';
import { halfWidth, roofAt, surfacePoint, surfaceNormal, uAtHeight, DOOR } from '../src/aircraft/hull.js';
import { SEAT_DIMS, CABIN } from '../src/aircraft/AircraftInterior.js';
import { surfaceGeometry, panelStations, profileRings, loftGeometry } from '../src/vendor/skyline/aircraft/geometry.js';

let pass = 0, fail = 0;
const results = [];
function check(name, ok, detail) {
  results.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  — ${detail}` : ''}`);
  ok ? pass++ : fail++;
}
const f = (v, d = 3) => v.toFixed(d);

const D = SEAT_DIMS;
const cushionTop = SEAT_GEOMETRY.cushionTop;
const passengers = SEATS.filter((s) => !s.pilot);

// --- 1. Lateral clearance: outermost seat parts vs the inner skin ---------------------------
for (const s of SEATS) {
  const outer = Math.abs(s.x);
  const back = (h) => s.z + Math.sin(D.recline) * h;     // backrest station at height h above the cushion
  const parts = [
    ['cushion', outer + D.width / 2, cushionTop - 0.05, s.z - D.depth, s.z],
    ['armrest', outer + D.width / 2 + D.armGap + D.armWidth, cushionTop + D.armHeight + 0.025, s.z - 0.37, s.z - 0.03],
    ['bolster (shoulder)', outer + D.width / 2 + 0.01, cushionTop + 0.55, back(0.55) - 0.1, back(0.55) + 0.06],
    ['headrest', outer + D.headrest[0] / 2, cushionTop + D.backHeight + 0.14, back(D.backHeight + 0.14) - 0.06, back(D.backHeight + 0.14) + 0.06],
  ];
  let worst = Infinity, where = '';
  for (const [name, x, y, za, zb] of parts) {
    for (let z = za; z <= zb + 1e-6; z += 0.02) {
      const c = halfWidth(z, y) - x;
      if (c < worst) { worst = c; where = `${name} @ z=${f(z, 2)} y=${f(y, 2)}`; }
    }
  }
  check(`seat ${s.id}: side clearance ≥ 20 mm`, worst >= 0.02, `min ${f(worst * 1000, 0)} mm (${where})`);
}

// --- 2. Seats do not overlap each other ---------------------------------------------------------
for (let i = 0; i < SEATS.length; i++) {
  for (let j = i + 1; j < SEATS.length; j++) {
    const a = SEATS[i], b = SEATS[j];
    const halfW = D.width / 2 + D.armGap + D.armWidth;
    const dx = Math.abs(a.x - b.x) - 2 * halfW;
    const az = [a.z - D.depth, a.z + 0.15], bz = [b.z - D.depth, b.z + 0.15];
    const dz = Math.max(az[0] - bz[1], bz[0] - az[1]);
    check(`seats ${a.id}/${b.id} footprints separate`, dx >= 0.0 || dz >= 0.0, `dx ${f(dx)} m, dz ${f(dz)} m`);
  }
}

// --- 3. Headroom over each occupant (head top ≈ eye + 0.13 m) -----------------------------------
for (const s of SEATS) {
  const eyeY = cushionTop + SEAT_GEOMETRY.eyeAboveCushion;
  const headTop = eyeY + 0.13;
  const roof = roofAt(s.z - 0.06, s.x);
  check(`seat ${s.id}: headroom ≥ 50 mm`, roof - headTop >= 0.05, `roof ${f(roof, 2)} m, head top ${f(headTop, 2)} m → ${f((roof - headTop) * 1000, 0)} mm`);
}

// --- 4. Knee room (cushion front of the row behind → back shell of the row in front) -----------
const shellAft = (s) => s.z + D.backThick / 2 + 0.035 + Math.sin(D.recline) * 0.35;  // at knee height
for (const r2 of passengers.filter((s) => s.row === 2)) {
  const r1 = passengers.find((s) => s.row === 1 && s.side === r2.side);
  const knee = (r2.z - D.depth) - shellAft(r1);
  check(`seat ${r2.id}: knee room ≥ 0.28 m`, knee >= 0.28, `${f(knee, 2)} m to the back of ${r1.id}`);
}
const pilot = SEATS.find((s) => s.pilot);
for (const r1 of passengers.filter((s) => s.row === 1)) {
  const knee = (r1.z - D.depth) - shellAft(pilot);
  // Row-1 knees sit beside the narrow pilot seat (lateral offset), so check lateral overlap too.
  const lateral = Math.abs(r1.x) - 0.12 - (D.width / 2 + D.armWidth + D.armGap);
  check(`seat ${r1.id}: knee room past the pilot seat`, knee >= 0.28 || lateral >= -0.08, `${f(knee, 2)} m longitudinal, knee overlap with pilot seat ${f(-lateral * 1000, 0)} mm`);
}

// --- 5. Window sightlines (eye-level outboard view inside the glass band) ------------------------
for (const s of passengers) {
  const eye = new THREE.Vector3(s.x, cushionTop + SEAT_GEOMETRY.eyeAboveCushion, s.z - 0.06);
  const u = uAtHeight(eye.z, eye.y);
  const inBand = u > 0.205 && u < 0.43 && eye.z < 0.5;
  const sillY = surfacePoint(0.2, eye.z).y;
  const dist = halfWidth(eye.z, eye.y, 0) - Math.abs(eye.x);
  const down = THREE.MathUtils.radToDeg(Math.atan2(eye.y - sillY, dist));
  check(`seat ${s.id}: eye-level window view`, inBand, `hull u=${f(u)} at eye height ${f(eye.y, 2)} m; sill ${f(sillY, 2)} m → can look ${f(down, 0)}° below the horizon`);
}

console.log(results.join('\n'));
console.log(`\ncabin-fit: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
