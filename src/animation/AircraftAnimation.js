import * as THREE from 'three';
import { aircraftState, P } from './FlightPath.js';

// AircraftAnimation: poses the aircraft for the scroll journey (progress p). A pure function of
// p plus a small time-based float while cruising, so scrubbing is exact and the hero breathes.

export class AircraftAnimation {
  constructor(aircraft, door) {
    this.ac = aircraft;
    this.door = door;
    this.state = {};
    this._e = new THREE.Euler(0, 0, 0, 'YXZ');
  }

  /** Apply a state from aircraftState. snap: jump the propulsion (scrubbing). time: seconds. */
  apply(st, { snap = false, time = 0 } = {}) {
    const ac = this.ac;
    ac.root.visible = st.visible;
    ac.root.position.copy(st.position).y += ac.cgY;
    // Gentle air: a few decimetres of float and a breath of roll in wing-borne flight only.
    const air = st.tilt / (Math.PI / 2);
    ac.root.position.y += air * 0.35 * Math.sin(time * 0.7);
    this._e.set(st.pitch + air * 0.006 * Math.sin(time * 0.9 + 1), st.heading, st.bank + air * 0.012 * Math.sin(time * 0.53));
    ac.root.quaternion.setFromEuler(this._e);
    ac.setPropulsion(st.tilt, st.rps);
    for (const u of ac.units) u.tilt = u.tiltTarget;       // tilt follows the scroll exactly
    if (snap) ac.snapPropulsion();
    ac.setFlaps(st.tilt, st.flapDroop);
    this.door?.setOpen(st.door);
    this.state = st;
    return st;
  }

  /** Journey pose at scroll progress p. */
  atProgress(p, opts) {
    return this.apply(aircraftState(p), opts);
  }
}

export { P as FLIGHT_P };
