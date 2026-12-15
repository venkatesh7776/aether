import * as THREE from 'three';
import { VENDOR_CONFIG as CONFIG } from '../config/aether.js';
import { profileRings, ringPoint } from '../vendor/skyline/aircraft/geometry.js';
import { ringAtZ } from '../vendor/skyline/aircraft/Cabin.js';

// Measurements of the vendor fuselage, recomputed with exactly the vendor's inputs
// (AircraftModel builds the same rings: profileRings(F.keys, {..., step: 0.04})).
// Everything that must fit inside the aircraft (interior, door, seat cameras, tests) uses these.

const F = CONFIG.aircraft.fuselage;
const { rings } = profileRings(F.keys, {
  noseCap: F.noseCap, nosePoint: F.nosePoint, tailCap: F.tailCap, noseTipY: F.noseTipY, tailTipY: F.tailTipY, step: 0.04,
});
export const HULL = {
  rings,
  z0: rings[0].z,
  length: rings[rings.length - 1].z - rings[0].z,
};

export const ring = (z) => ringAtZ(rings, z);

/** Surface point at loft coordinates (u around: 0 bottom, 0.25 right, 0.5 top; z along). */
export function surfacePoint(u, z, out = new THREE.Vector3()) {
  return ringPoint(ring(z), u * Math.PI * 2, out);
}

/** Outward surface normal at (u, z), by finite differences. */
export function surfaceNormal(u, z, out = new THREE.Vector3()) {
  const a = surfacePoint(u + 0.001, z), b = surfacePoint(u - 0.001, z);
  const c = surfacePoint(u, z + 0.005), d = surfacePoint(u, z - 0.005);
  const tu = a.sub(b), tz = c.sub(d);
  out.crossVectors(tu, tz).normalize();
  const p = surfacePoint(u, z);
  const r = ring(z);
  if (out.x * p.x + out.y * (p.y - r.cy) < 0) out.negate();
  return out;
}

/** Loft uv of a model-frame z (matches loftGeometry). */
export const vOf = (z) => (z - HULL.z0) / HULL.length;

/** u (0..0.5, right side) at which the hull reaches height y at station z. */
export function uAtHeight(z, y) {
  const r = ring(z);
  const p = new THREE.Vector3();
  let lo = 0, hi = 0.5;
  for (let i = 0; i < 32; i++) {
    const mid = (lo + hi) / 2;
    ringPoint(r, mid * Math.PI * 2, p);
    if (p.y < y) lo = mid; else hi = mid;
  }
  return (lo + hi) / 2;
}

/** Inner half-width of the cabin at (z, y): outer skin minus a skin/structure allowance. */
export function halfWidth(z, y, skin = 0.035) {
  const p = surfacePoint(uAtHeight(z, y), z);
  return Math.max(0, p.x - skin);
}

/** Inner roof height at station z and lateral offset x. */
export function roofAt(z, x, skin = 0.04) {
  const r = ring(z);
  const p = new THREE.Vector3();
  // Search the upper half (u from 0.25 → 0.5) for the point with this x.
  let lo = 0.25, hi = 0.5;
  for (let i = 0; i < 32; i++) {
    const mid = (lo + hi) / 2;
    ringPoint(r, mid * Math.PI * 2, p);
    if (p.x > Math.abs(x)) lo = mid; else hi = mid;
  }
  ringPoint(r, ((lo + hi) / 2) * Math.PI * 2, p);
  return p.y - skin;
}

// Door seam (right side), as painted by the vendor livery (Livery.js → doorSeam).
export const DOOR = { zf: -1.7, za: 0.82, ul: 0.15, uh: 0.452 };
// The seam's top strip (u > 0.40) lies under the dorsal wing fairing, so the opening panel stops
// at the fairing/hull junction and hinges there (tests/cabin-fit verifies: no overlap closed,
// no contact with wing/fairing/flaperons at the open angle, flaperons neutral when parked).
DOOR.uTop = 0.385;
DOOR.hingeZ = [-1.2, 0.6];
