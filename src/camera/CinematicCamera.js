import * as THREE from 'three';
import { SKYPORT } from '../config/aether.js';

// Journey camera: keyframes in four frames of reference, eased between keys.
//   H  heading frame: at the aircraft's centre of gravity, rotated by its heading only
//      (no bank/pitch), so chase shots stay level while the aircraft banks
//   A  aircraft model frame (y = 0 at the wheels, −Z forward, +X right)
//   D  skyport deck frame
//   W  world
// `shift` slides the subject across the frame through the projection offset (fraction of the
// screen width, + = subject to the right) so it sits opposite the text without turning the
// camera; on portrait screens the same amount lifts it above the text instead.

const H = (x, y, z) => ({ f: 'H', v: new THREE.Vector3(x, y, z) });
const A = (x, y, z) => ({ f: 'A', v: new THREE.Vector3(x, y, z) });
const D = (x, y, z) => ({ f: 'D', v: new THREE.Vector3(x, y, z) });   // (kept for deck-relative shots)

const KEYS = [
  // Hero — cruising over the cloud tops, the aircraft large and visually centred (nudged right:
  // the nose and propellers on the left carry more weight). Sun side-lights the clouds.
  { p: 0.0, pos: H(-17, 1.6, -9), tgt: H(0, 0.6, -0.15), fov: 21, shift: 0 },
  { p: 0.07, pos: H(-17.5, 2.6, -5), tgt: H(0, 0.6, -0.15), fov: 22, shift: 0 },
  // Diving through the cloud deck — high rear chase, looking down past the nose.
  { p: 0.12, pos: H(-6, 3.6, 10), tgt: H(0, 0, -3), fov: 40, shift: 0 },
  { p: 0.17, pos: H(5, 3, 10.5), tgt: H(0, 0, -3), fov: 40, shift: 0 },
  // Each caption's beat range (index.html data-beat) sits inside one camera hold; the camera only
  // moves in the gaps between captions, so a caption never slides over the aircraft. Holds are
  // ~14 m from the aircraft: it fills its half of the frame, leaving the other half for text.
  // 01 Speed — text left / aircraft right; rear 3/4 looking ahead at the Marina skyline.
  { p: 0.2, pos: H(-10, 3.6, 13), tgt: H(0, 0.4, -2), fov: 36, shift: 0.2 },
  { p: 0.285, pos: H(-14, 2.6, 8), tgt: H(0, 0.4, -2), fov: 36, shift: 0.2 },
  // 02 Quiet — text right / aircraft left, city below.
  { p: 0.315, pos: H(14.5, 6, -10), tgt: H(0, 0.6, 0), fov: 36, shift: -0.2 },
  { p: 0.385, pos: H(17, 6.5, 3.5), tgt: H(0, 0.6, 0), fov: 36, shift: -0.2 },
  // 03 Zero operating emissions — text left / aircraft right, looking ahead toward Downtown.
  { p: 0.41, pos: H(-8, 3.8, 15.5), tgt: H(0, 0.4, 0), fov: 36, shift: 0.2 },
  { p: 0.47, pos: H(-12, 2.8, 12), tgt: H(0, 0.4, 0), fov: 36, shift: 0.2 },
  // Passing the Burj Khalifa — no caption. Low behind-right chase looking past the aircraft at the
  // tower (≈500 m ahead-left at this point), so the city is seen across, not from above.
  { p: 0.5, pos: A(10, -0.6, 17), tgt: A(-5, 4, -10), fov: 46, shift: 0 },
  // 04 Tilting propellers — text right / aircraft left, 3/4 front through the conversion.
  { p: 0.545, pos: A(-10.5, 3.4, -12.5), tgt: A(0, 2.2, 0), fov: 36, shift: -0.2 },
  { p: 0.615, pos: A(-13.5, 3.6, -5.5), tgt: A(0, 2.4, 0), fov: 36, shift: -0.2 },
  // 05 Vertical landing — text left / aircraft right; the camera rides with the aircraft so it
  // stays the same size while the rooftop rises to meet it.
  { p: 0.645, pos: A(-15, 3.4, 3), tgt: A(0, 2, 0), fov: 36, shift: 0.2 },
  { p: 0.735, pos: A(17, 1.8, -15), tgt: A(0, 1.8, 0), fov: 36, shift: 0.2 },
  // Parked — information on the left, aircraft on the right. "Room for four" shows the right
  // side; between the two panels the camera swings round the tail to the left side for "Built
  // to keep flying", at the same distance (the deck canopy stands in front of the nose).
  { p: 0.79, pos: A(11.5, 2.4, -14.5), tgt: A(0, 1.6, 0), fov: 34, shift: 0.21 },
  { p: 0.855, pos: A(17.5, 2.3, -2.5), tgt: A(0, 1.6, 0), fov: 34, shift: 0.21 },
  { p: 0.885, pos: A(2.5, 2.8, 18), tgt: A(0, 1.6, 0), fov: 34, shift: 0.21 },
  { p: 0.915, pos: A(-15, 2.4, 10), tgt: A(0, 1.6, 0), fov: 34, shift: 0.21 },
  { p: 1.0, pos: A(-17.5, 2.3, -3), tgt: A(0, 1.6, 0), fov: 34, shift: 0.21 },
];

const ease = (t) => t * t * (3 - 2 * t);

/** Interpolate two points around a vertical axis through (0, cy, 0): azimuth, height, radius. */
function orbitLerp(a, b, t, cy, out) {
  const ra = Math.hypot(a.x, a.z), rb = Math.hypot(b.x, b.z);
  const aa = Math.atan2(a.x, a.z);
  let d = Math.atan2(b.x, b.z) - aa;
  d = Math.atan2(Math.sin(d), Math.cos(d));                 // shortest way round
  const az = aa + d * t;
  const r = THREE.MathUtils.lerp(ra, rb, t);
  // Keep at least 9 m from the aircraft's centre mid-move (propeller tips reach ~5.6 m).
  const rr = Math.max(r, Math.min(9, Math.min(ra, rb)));
  return out.set(Math.sin(az) * rr, THREE.MathUtils.lerp(a.y - cy, b.y - cy, t) + cy, Math.cos(az) * rr);
}

export class CinematicCamera {
  constructor(aircraft) {
    this.aircraft = aircraft;
    this.deck = new THREE.Object3D();
    this.deck.position.set(SKYPORT.x, SKYPORT.height, SKYPORT.z);
    this.deck.rotation.y = SKYPORT.deckRotation;
    this.deck.updateMatrixWorld(true);
    this.heading = 0;                         // set by the scene each frame (aircraft heading)
    this._a = new THREE.Vector3();
    this._b = new THREE.Vector3();
    this._q = new THREE.Quaternion();
    this._y = new THREE.Vector3(0, 1, 0);
    this._c = new THREE.Vector3();
  }

  resolve(ref, out) {
    if (ref === 'aircraft') return this.aircraft.modelToWorld(new THREE.Vector3(0, 1.8, -0.4), out);
    if (ref.f === 'A') return this.aircraft.modelToWorld(ref.v, out);
    if (ref.f === 'H') {
      this._q.setFromAxisAngle(this._y, this.heading);
      return out.copy(ref.v).applyQuaternion(this._q).add(this.aircraft.root.position);
    }
    if (ref.f === 'D') return out.copy(ref.v).applyMatrix4(this.deck.matrixWorld);
    return out.copy(ref.v);
  }

  /** Camera pose at progress p → { pos, tgt, fov, shift, near, far } (aircraft already posed for p). */
  pose(p, out = { pos: new THREE.Vector3(), tgt: new THREE.Vector3(), fov: 45, shift: 0, near: 1, far: 30000 }) {
    p = THREE.MathUtils.clamp(p, 0, 1);
    let i = 0;
    while (i < KEYS.length - 2 && KEYS[i + 1].p <= p) i++;
    const a = KEYS[i], b = KEYS[i + 1];
    const t = ease(THREE.MathUtils.clamp((p - a.p) / (b.p - a.p), 0, 1));
    if (a.pos.f && a.pos.f === b.pos.f && (a.pos.f === 'H' || a.pos.f === 'A')) {
      // Both keys ride on the aircraft: orbit around it (angle, elevation, radius) instead of
      // cutting straight across, which could pass through the airframe.
      this.resolve({ f: a.pos.f, v: orbitLerp(a.pos.v, b.pos.v, t, a.pos.f === 'A' ? 1.6 : 0, this._c) }, out.pos);
    } else {
      this.resolve(a.pos, this._a);
      this.resolve(b.pos, this._b);
      out.pos.lerpVectors(this._a, this._b, t);
    }
    this.resolve(a.tgt, this._a);
    this.resolve(b.tgt, this._b);
    out.tgt.lerpVectors(this._a, this._b, t);
    out.fov = THREE.MathUtils.lerp(a.fov, b.fov, t);
    out.shift = THREE.MathUtils.lerp(a.shift, b.shift, t);
    // Depth range: the camera is never closer than ~9 m to anything in the journey.
    out.near = 0.5;
    out.far = 80000;     // the ground fades into the horizon haze instead of being clipped
    out.key = i;
    return out;
  }
}
