import * as THREE from 'three';
import { pchip } from '../vendor/skyline/aircraft/geometry.js';
import { SKYPORT, BURJ } from '../config/aether.js';

// The S4's flight, as a pure function of the journey progress p ∈ [0, 1]. Deterministic, so
// scrolling backwards or jumping to a section gives exactly the same state.
//
//   0.00–0.07  hero: wing-borne cruise just above the cloud tops, crossing the frame
//   0.07–0.21  descending turn toward the city, down through the cloud deck
//   0.21–0.45  low cruise past the Marina, over the Palm, inland to Downtown
//   0.45–0.55  passes the Burj Khalifa, circles west onto the final approach
//   0.555–0.665 converts to hover (propellers swing from 0° to 90°) while slowing
//   0.695      hovers over the rooftop pad, descends vertically, touches down at 0.72
//   0.72–0.77  motors spool down; parked for the rest of the journey

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const S = V(SKYPORT.x, SKYPORT.height, SKYPORT.z);
const F = V(...SKYPORT.forward);
const along = (d, up) => S.clone().addScaledVector(F, -d).add(V(0, up, 0));

export const P = {
  hero: 0.07, cloudsFrom: 0.1, cloudsTo: 0.17, burj: 0.5, approach: 0.61, convertFrom: 0.555, convertTo: 0.665,
  hover: 0.695, touchdown: 0.72, spoolDown: 0.77,
};

// Control points (world, metres): the wheel-contact point of the aircraft.
// Code-built map. The segment from 0.45 on is shared with the Google-tiles path (Burj anchor).
const TAIL = [
  [0.45, V(380, 400, -3835)],
  [0.5, V(-430, 345, -3885)],
  [0.545, V(-1060, 292, -3480)],
  [0.58, V(-1010, 266, -3010)],
  [0.61, V(-720, 232, -2775)],
  [0.64, along(260, 76)],
  [0.67, along(70, 42)],
  [0.695, along(0, 12)],
  [0.72, along(0, 0)],
];
const CODE_KEYS = [
  [0.0, V(1700, 2350, -16600)],      // hero: over the cloud deck, heading for the city
  [0.07, V(1700, 2340, -16200)],
  [0.12, V(1660, 1900, -14700)],     // nose down…
  [0.165, V(1600, 900, -13000)],     // …through the deck
  [0.22, V(1500, 520, -11000)],
  [0.28, V(1250, 420, -9200)],       // along the Marina skyline (seaward side)
  [0.34, V(1500, 400, -7300)],
  [0.39, V(1350, 410, -5900)],       // over the Palm Jumeirah trunk
  ...TAIL,
];

function buildPath(keys) {
  const curve = new THREE.CatmullRomCurve3(keys.map((k) => k[1]), false, 'centripetal');
  const N = keys.length - 1;
  // p → curve parameter t (each key sits at t = i/N); monotone so the aircraft never backs up.
  const pToT = pchip(keys.map((k) => k[0]), keys.map((_, i) => i / N));
  return { curve, pToT, keys };
}

let path = buildPath(CODE_KEYS);

/**
 * Real-geography waypoints for the Google-tiles flight (scenes before the Burj): a function
 * (lat, lon, h) → world Vector3 from GoogleTiles.geoToWorld. Pass null to return to the code map.
 */
export function useGeoPath(geoToWorld) {
  if (!geoToWorld) { path = buildPath(CODE_KEYS); return; }
  const G = (lat, lon, h) => geoToWorld(lat, lon, h);
  path = buildPath([
    [0.0, G(25.035, 55.085, 2350)],     // over the Gulf, west of the Marina, above the cloud deck
    [0.07, G(25.038, 55.089, 2340)],
    [0.12, G(25.047, 55.096, 1900)],    // descent through the deck (over the sea)
    [0.165, G(25.058, 55.105, 900)],
    [0.22, G(25.070, 55.114, 520)],
    [0.28, G(25.085, 55.128, 420)],     // Dubai Marina skyline (seaward side)
    [0.33, G(25.112, 55.122, 400)],     // over the Palm Jumeirah trunk
    [0.39, G(25.160, 55.205, 410)],     // inland along Sheikh Zayed Road (real distances: faster here)
    ...TAIL,
  ]);
}

const smooth = (x, a, b) => THREE.MathUtils.smoothstep(x, a, b);
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const headingOf = (d) => Math.atan2(-d.x, -d.z);

export function aircraftState(p, out = {}) {
  const { curve, pToT } = path;
  const pc = THREE.MathUtils.clamp(p, 0, P.touchdown);
  const t = pToT(pc);
  const pos = curve.getPoint(t);
  // Heading from the flight direction; blends to the parked heading over the final approach.
  const dir = curve.getPoint(Math.min(1, t + 0.004)).sub(curve.getPoint(Math.max(0, t - 0.004)));
  const climb = dir.y / Math.max(1e-3, Math.hypot(dir.x, dir.z));
  dir.y = 0;
  let heading = headingOf(dir);
  const final = SKYPORT.aircraftHeading;
  const k = smooth(pc, P.approach, P.hover);
  heading = final + wrap(heading - final) * (1 - k);
  // Bank into turns: from the change of heading a little further along the path.
  const a2 = curve.getPoint(Math.min(1, t + 0.02)).sub(curve.getPoint(Math.min(1, t + 0.012)));
  const turn = wrap(headingOf(a2) - headingOf(dir));
  const cruise = 1 - smooth(pc, P.convertFrom, P.convertTo);
  // Bank: +Z roll (three.js) is left wing down, into a left turn; fades out for the hover.
  const bank = THREE.MathUtils.clamp(turn * 5.5, -0.42, 0.42) * (0.25 + 0.75 * cruise) * (1 - k);
  // Pitch follows the flight-path angle in cruise (nose down in the descent), nose-up while
  // decelerating through the conversion, level in the hover.
  const decel = smooth(pc, P.convertFrom, 0.62) * (1 - smooth(pc, 0.65, P.hover));
  const pitch = THREE.MathUtils.clamp(climb, -0.22, 0.12) * cruise + 0.06 * decel - 0.02 * cruise;

  out.position = pos;
  out.heading = heading;
  out.bank = bank;
  out.pitch = pitch;
  out.tilt = (Math.PI / 2) * cruise;                       // 90° cruise → 0° hover
  out.rps = 11 * (1 - smooth(p, P.touchdown + 0.005, P.spoolDown));
  out.flapDroop = 1 - smooth(p, P.touchdown, P.spoolDown - 0.01);
  out.door = 0;
  out.visible = true;
  out.onDeck = p >= P.touchdown - 0.0001;
  out.agl = pos.y - S.y;
  return out;
}

/** Debug: the path as a line (for authoring). */
export function pathLine(color = 0xffaa33) {
  const g = new THREE.BufferGeometry().setFromPoints(path.curve.getPoints(600));
  return new THREE.Line(g, new THREE.LineBasicMaterial({ color, depthTest: false }));
}

export const flightCurve = () => path.curve;
export { BURJ };
