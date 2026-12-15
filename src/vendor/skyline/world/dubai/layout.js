// Map layout of the Dubai-inspired route (Phase 4). A compressed, stylised geography that keeps
// the real order of places — airport → highway corridor → downtown with the supertall →
// coastline and the palm island → marina — over about 9.5 km instead of ~30 km.
// Nothing here is real survey data; positions are chosen for gameplay.
//
// Game axes: +X east, -Z north (heading 0). The route runs north (-Z) with the sea to the
// east (+X) — the real route runs south-west with the sea on the right, so it reads the same
// from the cockpit. Units: metres.

import { pchip } from '../../aircraft/geometry.js';

// --- Coastline: x of the shore as a function of z (sea is east of it) -----------------------
const COAST_Z = [3500, 1500, -500, -2500, -4500, -6000, -7500, -9000, -10500, -12500];
const COAST_X = [3300, 2900, 2300, 1700, 1250, 1000, 880, 800, 760, 760];
const coastFn = pchip(COAST_Z.slice().reverse(), COAST_X.slice().reverse());
export const coastX = (z) => coastFn(z) + 25 * Math.sin(z * 0.0021) + 12 * Math.sin(z * 0.0067 + 1);

export const BOUNDS = { minX: -5000, maxX: 9000, minZ: -13000, maxZ: 4000 };
export const LAND_BOUNDS = { minX: -5000, maxX: 3600, minZ: -13000, maxZ: 4000 };   // macro texture area

// --- Main highway (corridor of towers), polyline in (x, z) -----------------------------------
export const HIGHWAY = {
  width: 56,
  // Passes west of the airport, then runs north along the coast (the corridor of towers).
  points: [[-2900, 3200], [-2850, 1700], [-2650, 300], [-1700, -250], [-600, -650], [-200, -1500], [-170, -2600], [-180, -3200], [-120, -4600], [20, -6000], [120, -7400], [160, -8600], [160, -10200], [140, -12500]],
};

// --- Airport (departure) ---------------------------------------------------------------------
export const AIRPORT = {
  runway: { x0: -2200, x1: 1300, z: 1150, width: 60 },
  taxiway: { z: 1000, width: 24 },
  terminal: { x0: -1200, x1: 200, z: 620, depth: 90, height: 26 },
  piers: [-1000, -650, -300],               // concourse x positions (extend south to the taxiway)
  tower: { x: 520, z: 520, height: 88 },
  hangars: [[-1700, 640], [-1560, 640], [-1420, 640]],
};

// --- Vertiports --------------------------------------------------------------------------------
// base: ground level the vertiport stands on (the palm island is 0.5 m above the sea).
export const VERTIPORTS = {
  // apron: size of the cleared site (keeps buildings back from the vertiport).
  airport: { name: 'AIRPORT VERTIPORT', x: 0, z: 0, apron: 90 },
  marina: { name: 'MARINA VERTIPORT', x: 520, z: -8780, apron: 50 },
  palm: { name: 'PALM VERTIPORT', x: 2440, z: -6100, apron: 50, base: 0.5 },          // Phase 5 (Mission 03/04)
  downtown: { name: 'DOWNTOWN VERTIPORT', x: -380, z: -3290, apron: 50 },             // Phase 5 (Mission 04)
};
export const PADS = [
  { name: 'AIRPORT 1', x: 0, z: 0, radius: 11, height: 0.12 },
  { name: 'AIRPORT 2', x: 0, z: 46, radius: 11, height: 0.12 },
  { name: 'MARINA 1', x: 520, z: -8780, radius: 12, height: 0.12 },
  { name: 'PALM 1', x: 2440, z: -6100, radius: 12, height: 0.12, base: 0.5 },
  { name: 'DOWNTOWN 1', x: -380, z: -3290, radius: 12, height: 0.12 },
];

// --- Downtown: supertall + cluster around a lake ----------------------------------------------
export const DOWNTOWN = { x: -820, z: -3500, radius: 650, supertall: { x: -820, z: -3560, height: 760 }, lake: { x: -700, z: -3420, rx: 170, rz: 120 } };

// --- Palm island (stylised): trunk out to sea, fronds parallel to the coast, a crescent ----------
export const PALM = { z: -6100, x0: 980, x1: 2550, trunkWidth: 90, frondLen: 520, frondWidth: 34, fronds: 8, crescentR: 1250, crescentWidth: 70 };

// --- Marina: towers along a curved canal parallel to the coast ---------------------------------
export const MARINA = {
  canal: [[640, -7650], [560, -8100], [470, -8500], [420, -8900], [430, -9300], [500, -9700], [620, -10050], [770, -10250]],
  canalWidth: 70,
  zFrom: -7700, zTo: -10300,
};

// --- Route: gates (x, z, altitude AGL) then the landing pad -----------------------------------
export const ROUTE = {
  name: 'AIRPORT VERTIPORT → MARINA VERTIPORT',
  gates: [
    { name: 'DEPARTURE', x: -40, z: -700, alt: 70 },
    { name: 'HIGHWAY', x: -150, z: -2200, alt: 140 },
    { name: 'DOWNTOWN', x: -300, z: -3700, alt: 200 },
    { name: 'COAST', x: 420, z: -5200, alt: 160 },
    { name: 'PALM VIEW', x: 760, z: -6600, alt: 140 },
    { name: 'MARINA', x: 650, z: -7900, alt: 100 },
    { name: 'FINAL', x: 560, z: -8450, alt: 60 },
  ],
  pad: PADS[2],
};

export const SPAWN = { x: 0, z: 0, heading: 0 };
