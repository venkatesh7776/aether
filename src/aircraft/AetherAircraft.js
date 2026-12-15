import * as THREE from 'three';
import { VENDOR_CONFIG as CONFIG, applyS4Livery } from '../config/aether.js';
import { AircraftModel } from '../vendor/skyline/aircraft/AircraftModel.js';
import { bakeAircraftAO } from '../vendor/skyline/aircraft/AOBake.js';
import { ContactShadow } from '../vendor/skyline/world/ContactShadow.js';

// The Joby S4 from SKYLINE SHIFT, unmodified, in its original Joby livery (vendor 'joby-reference').
//
// Hierarchy (vendor):  root (origin = centre of gravity)
//                        └─ model (y = 0 at the wheel contact patch, -Z forward)
//                             ├─ fuselage, canopy-glass, wings, flaperons, V-tail, gear
//                             ├─ unit-L-TIP … unit-R-TAIL (six PropulsionUnits)
//                             └─ interior (lining shell, vendor cabin, cockpit)
// Added from outside: the cabin interior (seen through the glazing).

export class AetherAircraft {
  constructor(renderer, scene) {
    applyS4Livery();
    const m = new AircraftModel();
    this.vendor = m;
    this.root = m.root;
    this.model = m.model;
    this.units = m.units;
    this.materials = m.materials;
    this.cockpit = m.cockpit;
    scene.add(this.root);

    const ao = bakeAircraftAO(renderer, m.model);
    this.aoStats = ao;

    this.contactShadow = new ContactShadow(scene);
    this.motorsOn = false;
    this.cgY = CONFIG.physics.cg[1];
    this._tel = { pitch: 0, roll: 0, airspeed: 0, alt: 0, vs: 0, heading: 0, units: [], soc: 0.92, mode: 'PARKED', motorsOn: false };
  }

  /** Model-frame point → world (for seat eyes, door hinge, camera targets). */
  modelToWorld(v, out = new THREE.Vector3()) {
    this.model.updateWorldMatrix(true, false);
    return out.copy(v).applyMatrix4(this.model.matrixWorld);
  }

  /**
   * Drive the propulsion units: tilt (rad, 0 = hover, π/2 = cruise) and rotor speed (rev/s).
   * The vendor servo/spool models smooth the change.
   */
  setPropulsion(tilt, rps) {
    for (const u of this.units) {
      u.tiltTarget = tilt;
      u.rpsTarget = rps * (1 + 0.03 * u.def.fb);
    }
    this.motorsOn = rps > 0.5;
  }

  /** Snap units to targets (for scrubbing backwards / direct navigation). */
  snapPropulsion() {
    for (const u of this.units) {
      u.tilt = u.tiltTarget;
      u.rps = u.rpsTarget;
    }
  }

  /** Flaperon droop follows the prop tilt, as in the game (visual). */
  /** k scales the droop: 0 = neutral (parked, door operation — see tests/cabin-fit). */
  setFlaps(tilt, k = 1) {
    const droop = k * CONFIG.aircraft.wing.flapDroop * (1 - THREE.MathUtils.smoothstep(tilt, 0, (60 * Math.PI) / 180));
    this.vendor.setControlSurfaces(0, 0, droop);
  }

  update(dt, { groundY = null, telemetry = null } = {}) {
    this.vendor.update(dt, this.motorsOn);
    const p = this.root.position;
    if (groundY != null) {
      const yaw = new THREE.Euler().setFromQuaternion(this.root.quaternion, 'YXZ').y;
      this.contactShadow.update(p, groundY, yaw, p.y - this.cgY - groundY);
    } else {
      this.contactShadow.mesh.visible = false;
    }
    if (telemetry) {
      Object.assign(this._tel, telemetry);
      this._telTimer = (this._telTimer ?? 0) + dt;
      if (this._telTimer > 0.1) {          // cockpit canvases: 10 Hz is plenty
        this._telTimer = 0;
        this.cockpit.update(this._tel);
      }
    }
  }
}
