import * as THREE from 'three';
import { createRotorDiscTexture } from './Livery.js';
import { pchip, spinnerGeometry, surfaceGeometry } from './geometry.js';

// One electric propulsion unit: nacelle + tilt mechanism + 5-blade rotor.
//
// Scene hierarchy
//   object (fixed to airframe at the tilt hinge)
//     ├─ [head type] static nacelle body (runs aft along +Z)
//     └─ tiltPivot   rotation.x = -tilt   (0 = thrust up / hover, 90° = thrust forward / cruise)
//          ├─ [pod type]  whole streamlined nacelle
//          ├─ [head type] linkage arms + motor housing
//          └─ hub  (on the thrust axis = local +Y)
//               ├─ spinner
//               ├─ rotor (spins about local Y) → twisted blades
//               └─ disc (motion-blur stand-in, fades in with RPS)
//
// The player never commands a unit directly; the (simulated) flight-control system sets
// tiltTarget / rpsTarget. The debug panel can override them for inspection.

const shared = {};

/** Lathe profile along +Y. radius(t) for t ∈ [0,1] from y0 → y1, closed at both ends. */
function streamlined(y0, y1, radius, radial = 40, samples = 48) {
  const pts = [new THREE.Vector2(0.0001, y0)];
  for (let i = 0; i <= samples; i++) {
    const t = i / samples;
    pts.push(new THREE.Vector2(Math.max(radius(t), 0.0005), y0 + (y1 - y0) * t));
  }
  pts.push(new THREE.Vector2(0.0001, y1));
  return new THREE.LatheGeometry(pts, radial);
}

// Bullet-shaped pod: rounded tail (t = 0) → full body → slightly reduced front face (t = 1).
const podProfile = (R) => {
  const f = pchip([0, 0.015, 0.06, 0.18, 0.4, 0.68, 0.9, 0.975, 1], [0.12, 0.38, 0.62, 0.86, 0.98, 1, 0.97, 0.9, 0.84]);
  return (t) => R * f(t);
};

function bladeGeometry(R, rootR, rootPitch, tipPitch, baseColor, tipColor) {
  const fr = [0.13, 0.2, 0.3, 0.45, 0.6, 0.75, 0.88, 0.95, 0.985, 1.0];
  // Broad paddle blades whose tips sweep back (as on the reference photos/render).
  const chord = [0.1, 0.18, 0.28, 0.33, 0.34, 0.32, 0.27, 0.21, 0.14, 0.06];
  const thick = [0.35, 0.18, 0.13, 0.1, 0.09, 0.08, 0.07, 0.07, 0.06, 0];
  const stations = fr.map((f, i) => {
    const t = THREE.MathUtils.clamp((f - 0.2) / 0.8, 0, 1);
    return {
      x: Math.max(f * R, rootR),
      le: -0.35 * chord[i] + 0.9 * Math.max(f - 0.72, 0) ** 2 * R,
      chord: chord[i],
      thick: thick[i],
      pitch: THREE.MathUtils.lerp(rootPitch, tipPitch, Math.pow(t, 0.8)),
      pivot: 0.35,
    };
  });
  const base = new THREE.Color(baseColor);
  const tip = tipColor != null ? new THREE.Color(tipColor) : null;
  return surfaceGeometry(stations, {
    m: 14,
    colorFn: (x) => (tip && x > 0.91 * R ? tip : base),
  });
}

export class PropulsionUnit {
  constructor(def, cfg, mats) {
    this.def = def;
    this.id = def.id;
    this.spinDir = def.spin;
    this.cfg = cfg;

    this.tilt = 0;
    this.tiltTarget = 0;
    this.rps = 0;
    this.rpsTarget = 0;
    this.angle = Math.random() * Math.PI * 2;

    const P = cfg.prop;
    const R = P.diameter / 2;
    const liv = cfg.livery;
    if (!shared.blade) {
      shared.blade = bladeGeometry(R, P.spinnerRadius * 0.7, P.rootPitch, P.tipPitch, liv.blade, liv.bladeTip);
      shared.spinner = spinnerGeometry(P.spinnerRadius, P.spinnerLength, 40);
      shared.disc = createRotorDiscTexture(liv.blade, liv.bladeTip);
    }

    this.object = new THREE.Group();
    this.object.name = `unit-${def.id}`;
    this.object.position.fromArray(def.pivot);

    this.tiltPivot = new THREE.Group();
    this.object.add(this.tiltPivot);

    let hubOffset;
    if (def.type === 'pod') {
      const { podFore: fore, podAft: aft, podRadius: rad } = def;
      const pod = new THREE.Mesh(streamlined(-aft, fore - 0.04, podProfile(rad)), def.finish === 'tail' ? mats.tailPod : mats.paint);
      this.tiltPivot.add(pod);
      // Silver motor ring between the pod face and the spinner.
      const band = new THREE.Mesh(new THREE.CylinderGeometry(rad * 0.83, rad * 0.85, 0.07, 40), mats.metal);
      band.position.y = fore - 0.035;
      this.tiltPivot.add(band);
      if (def.fb === 0) {
        // Dark sensor window on the outboard flank of the wingtip pods.
        const win = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.13, 0.11), mats.spinner);
        win.position.set(def.side * rad * 0.93, fore - 0.42, 0);
        this.tiltPivot.add(win);
      }
      hubOffset = fore;
    } else {
      const { nacelleLength: len, podRadius: rad, armLength: arm } = def;
      // Fat static nacelle with an OPEN FRONT: a rounded lip around a dark recess that houses
      // the tilt hinge (as on the reference render). Front face just ahead of the hinge, tapering
      // aft along +Z.
      const face = -0.08, lipIn = rad * 0.8, depth = 0.24;
      const prof = pchip([0, 0.05, 0.15, 0.35, 0.6, 0.85, 0.97, 1], [0.94, 0.99, 1, 1, 0.95, 0.65, 0.3, 0.1]);
      const pts = [
        new THREE.Vector2(lipIn, 0.012),
        new THREE.Vector2(lipIn + 0.018, -0.004),
        new THREE.Vector2(rad * 0.9, -0.004),
        new THREE.Vector2(rad * 0.93, 0.008),
      ];
      for (let i = 1; i <= 48; i++) {
        const t = i / 48;
        pts.push(new THREE.Vector2(Math.max(rad * prof(t), 0.0005), 0.02 + (len - 0.02) * t));
      }
      pts.push(new THREE.Vector2(0.0001, len));
      const nacGeo = new THREE.LatheGeometry(pts, 48);
      nacGeo.rotateX(Math.PI / 2);
      nacGeo.translate(0, 0, face);
      const nacelle = new THREE.Mesh(nacGeo, mats.paint);
      this.object.add(nacelle);
      this.nacelle = nacelle;
      // Dark recess: inner wall + back plate.
      const wallGeo = new THREE.CylinderGeometry(lipIn, lipIn, depth, 40, 1, true);
      wallGeo.rotateX(Math.PI / 2);
      const wall = new THREE.Mesh(wallGeo, mats.recess);
      wall.position.z = face + depth / 2 + 0.01;
      this.object.add(wall);
      const back = new THREE.Mesh(new THREE.CircleGeometry(lipIn, 40), mats.recess);
      back.rotation.y = Math.PI;
      back.position.z = face + depth;
      this.object.add(back);

      // Hinge barrel + twin linkage arms + dark motor housing (swing with tilt).
      const hinge = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, lipIn * 1.7, 16), mats.metal);
      hinge.rotation.z = Math.PI / 2;
      this.tiltPivot.add(hinge);
      const linkGeo = new THREE.CapsuleGeometry(0.03, arm - 0.05, 6, 12);
      linkGeo.scale(1, 1, 1.7);
      for (const sx of [-0.13, 0.13]) {
        const link = new THREE.Mesh(linkGeo, mats.darkSatin);
        link.position.set(sx, arm / 2, 0);
        this.tiltPivot.add(link);
      }
      // Bronze actuator housing inside the opening, behind the hinge.
      const act = new THREE.Mesh(new THREE.BoxGeometry(lipIn * 1.25, lipIn * 0.7, 0.16), mats.bronze);
      act.position.set(0, -lipIn * 0.18, face + 0.15);
      this.object.add(act);
      for (const sx of [-1, 1]) {
        const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.2, 10), mats.metal);
        rod.rotation.x = Math.PI / 2;
        rod.position.set(sx * lipIn * 0.42, lipIn * 0.2, face + 0.1);
        this.object.add(rod);
      }
      const head = new THREE.Mesh(
        streamlined(arm - 0.12, arm + 0.2, (t) => 0.2 * pchip([0, 0.3, 0.7, 1], [0.55, 0.92, 1, 0.94])(t)),
        mats.darkSatin,
      );
      this.tiltPivot.add(head);
      const band = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.18, 0.06, 32), mats.metal);
      band.position.y = arm + 0.2;
      this.tiltPivot.add(band);
      // Cooling fins around the motor housing.
      const finGeo = new THREE.BoxGeometry(0.012, 0.16, 0.05);
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * Math.PI * 2;
        const fin = new THREE.Mesh(finGeo, mats.darkSatin);
        fin.position.set(Math.sin(a) * 0.195, arm + 0.06, Math.cos(a) * 0.195);
        fin.rotation.y = a;
        this.tiltPivot.add(fin);
      }
      hubOffset = arm + 0.23;
    }

    this.hub = new THREE.Group();
    this.hub.position.y = hubOffset;
    this.tiltPivot.add(this.hub);

    const spinner = new THREE.Mesh(shared.spinner, mats.spinner);
    this.hub.add(spinner);

    // Per-unit material so blur/opacity can differ between units.
    this.bladeMat = mats.blade.clone();
    this.bladeMat.transparent = true;

    this.rotor = new THREE.Group();
    this.rotor.position.y = 0.1;
    this.hub.add(this.rotor);
    const n = P.blades;
    for (let i = 0; i < n; i++) {
      const holder = new THREE.Group();
      holder.rotation.y = (i / n) * Math.PI * 2;
      const blade = new THREE.Mesh(shared.blade, this.bladeMat);
      if (this.spinDir < 0) blade.scale.z = -1; // mirror so the leading edge leads
      holder.add(blade);
      this.rotor.add(holder);
    }

    this.discMat = new THREE.MeshBasicMaterial({
      map: shared.disc,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const disc = new THREE.Mesh(new THREE.RingGeometry(P.spinnerRadius * 0.9, R, 72, 1), this.discMat);
    disc.rotation.x = -Math.PI / 2;
    disc.position.y = 0.1;
    disc.renderOrder = 2;
    disc.userData.noShadow = true;
    this.disc = disc;
    this.hub.add(disc);
  }

  update(dt) {
    const { tilt: tc, rotor: rc } = this.cfg;

    // Tilt servo: rate-limited, so even a commanded jump is a gradual motion.
    const target = THREE.MathUtils.clamp(this.tiltTarget, tc.min, tc.max);
    const step = tc.rate * dt;
    this.tilt += THREE.MathUtils.clamp(target - this.tilt, -step, step);
    this.tiltPivot.rotation.x = -this.tilt;

    // Motor spool (first-order lag).
    this.rps += (this.rpsTarget - this.rps) * (1 - Math.exp(-dt / rc.spoolTau));
    this.angle = (this.angle + this.rps * Math.PI * 2 * dt * this.spinDir) % (Math.PI * 2);
    this.rotor.rotation.y = this.angle;

    // Blur: solid blades at low RPS, translucent disc at high RPS.
    const blur = THREE.MathUtils.smoothstep(this.rps, rc.blurStart, rc.blurFull);
    const bladeOpacity = 1 - 0.88 * blur;
    this.bladeMat.opacity = bladeOpacity;
    this.bladeMat.depthWrite = bladeOpacity > 0.99;
    this.discMat.opacity = 0.5 * blur;
    this.disc.visible = blur > 0.001;
  }

  /** Thrust-axis direction in the unit's parent frame (useful for Phase 2 physics/debug). */
  thrustAxis(out = new THREE.Vector3()) {
    return out.set(0, Math.cos(this.tilt), -Math.sin(this.tilt));
  }
}
