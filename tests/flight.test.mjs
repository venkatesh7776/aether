// Journey flight-path checks (pure functions). Run: node tests/flight.test.mjs
// The aircraft cruises above the cloud deck (hero), descends through it over the sea, flies the
// coast past the Marina, Palm and Burj Khalifa, and lands on the Downtown skyport.
import { readFileSync } from 'node:fs';
import { aircraftState, P } from '../src/animation/FlightPath.js';
import { SKYPORT, BURJ, CLOUDS } from '../src/config/aether.js';
import { coastX } from '../src/vendor/skyline/world/dubai/layout.js';

let pass = 0, fail = 0;
const check = (name, ok, detail = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`); ok ? pass++ : fail++; };
const towers = JSON.parse(readFileSync(new URL('./fixtures/towers.json', import.meta.url))).towers;
const f = (v, d = 1) => v.toFixed(d);
const sweep = (a, b, step = 0.0005) => { const out = []; for (let p = a; p <= b + 1e-9; p += step) out.push(p); return out; };

// Deterministic
const a = aircraftState(0.53), b = aircraftState(0.53);
check('state is a pure function of p', a.position.equals(b.position) && a.heading === b.heading);

// Hero: above the cloud deck, in cruise configuration.
const hero = sweep(0, P.hero);
check('hero flies above the cloud tops', hero.every((p) => aircraftState(p).position.y > CLOUDS.top + 150),
  `lowest ${f(Math.min(...hero.map((p) => aircraftState(p).position.y)))} m vs tops ${CLOUDS.top} m`);
check('hero in cruise (propellers forward)', hero.every((p) => aircraftState(p).tilt > 1.5));

// Descent through the deck happens over the sea (no desert under the clouds), and the aircraft is
// below the cloud base before the first feature caption (p 0.2).
const overSea = sweep(0.1, 0.27).every((p) => { const s = aircraftState(p).position; return s.x > coastX(s.z) + 100; });
check('descent and Marina approach stay over the sea', overSea);
check('below the cloud base by the first caption', aircraftState(0.2).position.y < CLOUDS.base - 200, `${f(aircraftState(0.2).position.y)} m`);

// Parked: on the pad, level, on the parked heading, motors winding down.
const parked = aircraftState(1);
check('parked on the skyport deck', parked.position.distanceTo({ x: SKYPORT.x, y: SKYPORT.height, z: SKYPORT.z }) < 1e-6);
check('parked level (no bank / pitch)', Math.abs(parked.bank) < 1e-9 && Math.abs(parked.pitch) < 1e-9, `bank ${parked.bank} pitch ${parked.pitch}`);
check('parked on the planned heading', Math.abs(parked.heading - SKYPORT.aircraftHeading) < 1e-6);
check('rotors stopped at the end', parked.rps < 1e-6);
check('hover is level', [P.hover, P.hover + 0.01, P.touchdown].every((p) => Math.abs(aircraftState(p).bank) < 1e-9 && Math.abs(aircraftState(p).pitch) < 1e-9));
check('propellers vertical for the landing', aircraftState(P.hover).tilt < 0.05 && aircraftState(P.convertFrom - 0.01).tilt > 1.4);

// Smooth and forward: no teleports.
let maxStep = 0, prev = aircraftState(0).position.clone();
for (const p of sweep(0.0005, P.touchdown)) {
  const pos = aircraftState(p).position;
  maxStep = Math.max(maxStep, pos.distanceTo(prev));
  prev = pos.clone();
}
check('path is continuous (≤ 25 m per 0.05% of scroll)', maxStep <= 25, `max step ${f(maxStep)} m`);
check('bank within ±25°', sweep(0, P.touchdown, 0.001).every((p) => Math.abs(aircraftState(p).bank) <= 0.43));

// Obstacle clearance: city towers and the Burj Khalifa.
let worst = { gap: Infinity };
for (const p of sweep(0, P.touchdown - 0.025)) {                         // until short final over the deck
  const { position: s } = aircraftState(p);
  for (const [x, z, r, h] of towers) {
    const horiz = Math.hypot(x - s.x, z - s.z) - r - 6.5;               // half-span of the aircraft
    if (horiz > 60) continue;
    const gap = Math.max(horiz, s.y - h);
    if (gap < worst.gap) worst = { gap, p, horiz, above: s.y - h };
  }
}
check('clears every city tower by ≥ 25 m (sideways or above)', worst.gap >= 25, `tightest ${f(worst.gap)} m at p ${f(worst.p ?? 0, 3)}`);
let burj = Infinity;
for (const p of sweep(0, P.touchdown)) { const { position: s } = aircraftState(p); burj = Math.min(burj, Math.hypot(s.x - BURJ.x, s.z - BURJ.z)); }
check('passes the Burj Khalifa ≥ 90 m from its axis', burj >= 90, `${f(burj)} m`);
check('never below 120 m above ground before the approach', sweep(0, P.approach).every((p) => aircraftState(p).position.y > 120));

console.log(`\nflight: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
