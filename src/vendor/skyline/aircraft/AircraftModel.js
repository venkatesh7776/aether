import * as THREE from 'three';
import { CONFIG } from '../app/config.js';
import { PropulsionUnit } from './PropulsionUnit.js';
import { createFuselageMaps, createTextDecal, createTailMap, CANOPY_FRAMES } from './Livery.js';
import { Cockpit } from './Cockpit.js';
import { buildCabin, ringAtZ } from './Cabin.js';
import { loftGeometry, profileRings, ringPoint, surfaceGeometry, panelStations } from './geometry.js';

// Code-built Joby S4 reference model. Proportions are estimated from photos and public
// third-party figures (see config.js) — a close visual approximation, not an exact replica.
// Built in a "model frame" (y = 0 at wheel contact), then offset so the root object's origin
// sits at the visual centre of gravity.

const UP = new THREE.Vector3(0, 1, 0);

function makeMaterials(liv, fusMaps, tailMap) {
  // Satin paint: soft broad highlights with a light clear coat (as on the reference render).
  const paint = { roughness: 0.34, metalness: 0, clearcoat: 0.55, clearcoatRoughness: 0.14 };
  return {
    paint: new THREE.MeshPhysicalMaterial({ color: liv.paint, ...paint }),
    fuselage: new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      ...paint,
      roughness: 1.15,               // scaled by roughnessMap (paint ≈ 0.3 → 0.35)
      map: fusMaps.map,
      roughnessMap: fusMaps.roughnessMap,
      bumpMap: fusMaps.bumpMap,
      clearcoatMap: fusMaps.clearcoatMap,
      bumpScale: 0.8,
      alphaMap: fusMaps.bodyMask,    // windows are cut out; the glass is a separate surface
      alphaTest: 0.5,
    }),
    glass: makeGlassMaterial(liv, fusMaps.glassMask),
    tail: new THREE.MeshPhysicalMaterial({ color: 0xffffff, map: tailMap, ...paint }),
    tailPod: new THREE.MeshPhysicalMaterial({ color: liv.tailAccent ?? liv.paint, ...paint }),
    recess: new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: 0.7, metalness: 0.2, side: THREE.DoubleSide }),
    bronze: new THREE.MeshStandardMaterial({ color: 0x8c6a46, roughness: 0.42, metalness: 0.65 }),
    flap: new THREE.MeshPhysicalMaterial({ color: liv.paint, ...paint, roughness: 0.38 }),
    darkSatin: new THREE.MeshPhysicalMaterial({ color: 0x2a2e33, roughness: 0.42, metalness: 0.45, clearcoat: 0.3 }),
    spinner: new THREE.MeshPhysicalMaterial({ color: liv.spinner ?? 0x14171a, roughness: 0.3, metalness: 0.55, clearcoat: 0.9, clearcoatRoughness: 0.1 }),
    blade: new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.5, metalness: 0.05, side: THREE.DoubleSide }),
    metal: new THREE.MeshStandardMaterial({ color: 0xc9cdd2, roughness: 0.28, metalness: 0.9 }),
    rubber: new THREE.MeshStandardMaterial({ color: 0x161616, roughness: 0.85 }),
    interior: new THREE.MeshStandardMaterial({
      color: 0x5d636b, roughness: 0.8, side: THREE.BackSide,
      alphaMap: fusMaps.interiorMask, alphaTest: 0.5,
    }),
    cabin: new THREE.MeshStandardMaterial({ color: 0x111316, roughness: 0.7 }),
  };
}

/**
 * Tinted canopy glass: see-through, with reflections kept at full strength. Standard alpha
 * blending would fade the reflections with the tint; here only the tint (diffuse) is scaled by
 * alpha and the result is blended premultiplied, as real glass behaves.
 */
function makeGlassMaterial(liv, glassMask) {
  const m = new THREE.MeshPhysicalMaterial({
    color: liv.glassTint ?? 0x0b1116,
    roughness: 0.05,
    metalness: 0,
    ior: 1.5,
    transparent: true,
    opacity: liv.glassOpacity ?? 0.74,
    envMapIntensity: 1.5,        // slightly stronger sky reflections (sheen on the canopy)
    premultipliedAlpha: true,
    alphaMap: glassMask,
    alphaTest: 0.2,
  });
  m.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <opaque_fragment>', 'gl_FragColor = vec4( totalDiffuse * diffuseColor.a + totalSpecular + totalEmissiveRadiance, diffuseColor.a );')
      .replace('#include <premultiplied_alpha_fragment>', '');
  };
  m.customProgramCacheKey = () => 'canopyGlass';
  return m;
}

function cylinderBetween(a, b, rA, rB, mat, radial = 16) {
  const dir = new THREE.Vector3().subVectors(b, a);
  const len = dir.length();
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(rB, rA, len, radial), mat);
  mesh.position.copy(a).addScaledVector(dir, 0.5);
  mesh.quaternion.setFromUnitVectors(UP, dir.normalize());
  return mesh;
}

/** Decal wrapped around a cylinder (radius r, axis along Z) on one side (+1 right / -1 left). */
function bentDecal(width, height, r, side, mat, a0 = 0) {
  const nu = 24, nv = 6;
  const pos = [], uv = [], idx = [];
  for (let j = 0; j <= nv; j++) {
    for (let i = 0; i <= nu; i++) {
      const u = i / nu, v = j / nv;
      const px = (u - 0.5) * width, py = (v - 0.5) * height;
      const a = a0 + py / r;
      // Text reads toward the nose on the right side and toward the tail on the left side.
      pos.push(side * r * Math.cos(a), r * Math.sin(a), -side * px);
      uv.push(u, v);
    }
  }
  for (let j = 0; j < nv; j++) {
    for (let i = 0; i < nu; i++) {
      const a = j * (nu + 1) + i, b = a + 1, c = a + nu + 1, d = c + 1;
      idx.push(a, b, c, b, d, c);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return new THREE.Mesh(geo, mat);
}

function navLight(color, intensity = 6) {
  const mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(intensity), toneMapped: false });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(0.035, 12, 8), mat);
  mesh.userData.noShadow = true;
  return mesh;
}

export class AircraftModel {
  constructor() {
    const A = CONFIG.aircraft;
    const { fuselage: F, wing: w, tail: t, gear: g, livery: liv } = A;

    // --- Fuselage shape --------------------------------------------------------------------
    const { rings, at } = profileRings(F.keys, {
      noseCap: F.noseCap, nosePoint: F.nosePoint, tailCap: F.tailCap, noseTipY: F.noseTipY, tailTipY: F.tailTipY, step: 0.04,
    });
    const z0 = rings[0].z;
    const length = rings[rings.length - 1].z - z0;
    const circumferenceAt = (z) => {
      const r = at(z);
      const p = new THREE.Vector3(), q = new THREE.Vector3();
      let sum = 0;
      ringPoint(r, 0, q);
      for (let i = 1; i <= 64; i++) {
        ringPoint(r, (i / 64) * Math.PI * 2, p);
        sum += p.distanceTo(q);
        q.copy(p);
      }
      return sum;
    };
    const fusMaps = createFuselageMaps(liv, { z0, length, circumferenceAt });
    const mats = makeMaterials(liv, fusMaps, createTailMap(liv));
    this.materials = mats;

    this.root = new THREE.Group();          // origin = centre of gravity; moved/rotated by the controller
    this.root.name = 'aircraft';
    const model = new THREE.Group();        // model frame: y = 0 at wheel contact
    const cg = CONFIG.physics.cg;
    model.position.set(-cg[0], -cg[1], -cg[2]);   // root origin = physics centre of gravity
    this.root.add(model);
    this.model = model;

    const fusGeo = loftGeometry(rings, 112);
    const fuselage = new THREE.Mesh(fusGeo, mats.fuselage);
    fuselage.name = 'fuselage';
    model.add(fuselage);

    // Canopy glass: the same surface, kept only where the skin is cut away.
    const glass = new THREE.Mesh(fusGeo, mats.glass);
    glass.name = 'canopy-glass';
    glass.renderOrder = 4;
    glass.userData.noShadow = true;
    model.add(glass);

    // Raised white window frames (rounded tubes on the A-pillars and door frame).
    {
      const p = new THREE.Vector3(), a = new THREE.Vector3(), b = new THREE.Vector3();
      const tangU = new THREE.Vector3(), tangZ = new THREE.Vector3(), nrm = new THREE.Vector3();
      const surf = (u, z, out) => ringPoint(ringAtZ(rings, z), u * Math.PI * 2, out);
      const surfacePoint = (u, z) => {
        surf(u, z, p);
        tangU.subVectors(surf(u + 0.002, z, a), surf(u - 0.002, z, b));
        tangZ.subVectors(surf(u, z + 0.01, a), surf(u, z - 0.01, b));
        nrm.crossVectors(tangU, tangZ).normalize();
        if (nrm.dot(a.set(p.x, p.y - ringAtZ(rings, z).cy, 0)) < 0) nrm.negate();
        return p.clone().addScaledVector(nrm, 0.006);
      };
      const bez = (p0, p1, p2, p3, t) => {
        const s1 = 1 - t;
        return [0, 1].map((k) => s1 ** 3 * p0[k] + 3 * s1 * s1 * t * p1[k] + 3 * s1 * t * t * p2[k] + t ** 3 * p3[k]);
      };
      const capGeo = new THREE.SphereGeometry(0.026, 12, 8);
      for (const chain of CANOPY_FRAMES) {
        for (const side of [1, -1]) {
          const pts = [];
          for (let i = 0; i + 3 < chain.length; i += 3) {
            for (let k = i === 0 ? 0 : 1; k <= 16; k++) {
              const [u, z] = bez(chain[i], chain[i + 1], chain[i + 2], chain[i + 3], k / 16);
              pts.push(surfacePoint(side > 0 ? u : 1 - u, z));
            }
          }
          const curve = new THREE.CatmullRomCurve3(pts);
          const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, pts.length * 3, 0.026, 10), mats.paint);
          tube.name = 'canopy-frame';
          model.add(tube);
          for (const end of [pts[0], pts[pts.length - 1]]) {
            const cap = new THREE.Mesh(capGeo, mats.paint);
            cap.position.copy(end);
            model.add(cap);
          }
        }
      }
    }

    // Cabin interior: lining (windows cut out), floor, seats, rear bulkhead. Visible through
    // the glass from outside as well as from the cockpit camera.
    this.interior = new THREE.Group();
    const shell = new THREE.Mesh(fusGeo.clone(), mats.interior);
    shell.userData.aoNoOcclude = true;   // coincides with the skin, which already occludes
    this.interior.add(shell);
    this.interior.add(buildCabin(rings).group);
    model.add(this.interior);

    // Landing light in the white chin under the glass nose.
    {
      const r = rings.reduce((best, q) => (Math.abs(q.z - (z0 + 0.5)) < Math.abs(best.z - (z0 + 0.5)) ? q : best));
      const lamp = new THREE.Mesh(new THREE.CircleGeometry(0.05, 20), new THREE.MeshBasicMaterial({ color: new THREE.Color(0xfff6e8).multiplyScalar(16), toneMapped: false }));
      lamp.position.set(0, r.cy - r.hBot + 0.035, r.z - 0.02);
      lamp.rotation.x = 1.2;
      lamp.scale.set(1.6, 0.8, 1);
      lamp.userData.noShadow = true;
      model.add(lamp);
    }

    // --- Wing (high-mounted, blended into a dorsal fairing) --------------------------------
    const half = w.span / 2;
    const mainFrac = 1 - w.flapFraction;
    const planChord = (x) => THREE.MathUtils.lerp(w.rootChord, w.tipChord, Math.abs(x) / half);
    const planLe = (x) => THREE.MathUtils.lerp(w.rootLe, w.tipLe, Math.abs(x) / half);
    const wingGeo = surfaceGeometry(panelStations({
      span: half, rootLe: w.rootLe, rootChord: w.rootChord * mainFrac, tipLe: w.tipLe, tipChord: w.tipChord * mainFrac,
      rootThick: w.rootThick / mainFrac, tipThick: w.tipThick / mainFrac, tipRound: 0.1, stationsCount: 12,
    }), { m: 22 });
    for (const side of [-1, 1]) {
      const wm = new THREE.Mesh(wingGeo, mats.paint);
      wm.position.y = w.y;
      wm.scale.x = side;
      wm.name = 'wing';
      model.add(wm);
    }

    // Fillets where the wing meets each inboard nacelle: the wing section thickens toward the
    // nacelle wall so the joint is a smooth curve instead of a hard intersection line.
    {
      const thickAt = (x) => THREE.MathUtils.lerp(w.rootThick, w.tipThick, x / half) / mainFrac;
      for (const def of CONFIG.propulsion.filter((d) => d.type === 'head')) {
        const cx = Math.abs(def.pivot[0]), rad = def.podRadius;
        for (const dir of [-1, 1]) {            // inboard / outboard side of the nacelle
          const st = [[0.26, 2.0], [0.33, 1.75], [0.4, 1.35], [0.5, 1.1], [0.62, 1.0]].map(([dx, k]) => {
            const x = cx + dir * dx * (rad / 0.36);
            return { x, le: planLe(x), chord: planChord(x) * mainFrac, thick: thickAt(x) * k };
          });
          if (dir < 0) st.reverse();
          const geo = surfaceGeometry(st, { m: 22 });
          for (const side of [-1, 1]) {
            const f = new THREE.Mesh(geo, mats.paint);
            f.position.y = w.y;
            f.scale.x = side;
            f.name = 'wing-fillet';
            model.add(f);
          }
        }
      }
    }

    // Dorsal fairing that blends the wing into the cabin roof.
    const fairing = profileRings([
      { z: -1.0, yTop: w.y + 0.02, yBot: 2.2, w: 0.32, n: 2.3 },
      { z: -0.55, yTop: w.y + 0.09, yBot: 2.18, w: 0.46, n: 2.4 },
      { z: 0.35, yTop: w.y + 0.09, yBot: 2.18, w: 0.48, n: 2.4 },
      { z: 0.95, yTop: w.y + 0.02, yBot: 2.2, w: 0.36, n: 2.3 },
    ], { noseCap: 0.4, tailCap: 0.55, step: 0.05 });
    model.add(new THREE.Mesh(loftGeometry(fairing.rings, 48), mats.paint));

    // Trailing-edge flaperons (separate hinged panels).
    this.flaperons = [];
    const segments = [[0.8, 2.2], [3.1, 4.3], [4.4, 5.45]];
    for (const side of [-1, 1]) {
      segments.forEach(([a, b], idx) => {
        const xm = (a + b) / 2;
        const hingeZ = planLe(xm) + planChord(xm) * mainFrac + 0.012;
        const st = [a, b].map((x) => ({
          x,
          le: planLe(x) + planChord(x) * mainFrac + 0.02 - hingeZ,
          chord: planChord(x) * w.flapFraction - 0.025,
          thick: 0.12,
          y: 0.03,
        }));
        const hinge = new THREE.Group();
        hinge.position.set(0, w.y - 0.035, hingeZ);   // hinged under the wing: droops below it
        hinge.scale.x = side;
        hinge.add(new THREE.Mesh(surfaceGeometry(st, { m: 10 }), mats.flap));
        hinge.userData = { side, outboard: idx > 0 };
        model.add(hinge);
        this.flaperons.push(hinge);
      });
    }

    // --- V-tail ----------------------------------------------------------------------------
    const tailGeo = surfaceGeometry(panelStations({
      span: t.span, rootLe: t.rootLe, rootChord: t.rootChord, tipLe: t.tipLe, tipChord: t.tipChord,
      rootThick: t.rootThick, tipThick: t.tipThick, tipRound: 0.08, stationsCount: 10,
    }), { m: 18, chordUV: true });
    for (const side of [-1, 1]) {
      const surf = new THREE.Mesh(tailGeo, mats.tail);
      surf.position.y = t.rootY;
      surf.scale.x = side;
      surf.rotation.z = side * t.dihedral;
      model.add(surf);
    }

    // --- Landing gear: long struts splayed well outside the body to white-faired wheels -------
    const R = g.wheelRadius, Rn = g.noseWheelRadius ?? R;
    const V = (x, y, z) => new THREE.Vector3(x, y, z);
    const spatGeo = new THREE.SphereGeometry(1, 28, 16);
    const wheel = (x, z, r, spat) => {
      const grp = new THREE.Group();
      grp.position.set(x, r, z);
      const tyre = new THREE.TorusGeometry(r - 0.05, 0.05, 12, 28);
      tyre.rotateY(Math.PI / 2);
      grp.add(new THREE.Mesh(tyre, mats.rubber));
      const hub = new THREE.CylinderGeometry(r - 0.07, r - 0.07, 0.08, 20);
      hub.rotateZ(Math.PI / 2);
      grp.add(new THREE.Mesh(hub, mats.metal));
      // White aerodynamic spat over the top of the wheel (tyre shows underneath).
      const sp = new THREE.Mesh(spatGeo, mats.paint);
      sp.scale.set(spat[0], spat[1], spat[2]);
      sp.position.y = 0.045;
      grp.add(sp);
      model.add(grp);
    };
    const strut = (a, b, r, mat = mats.paint) => {
      const m = cylinderBetween(a, b, r, r * 0.85, mat, 14);
      m.scale.set(0.7, 1, 1.9);   // faired (streamlined) section
      return m;
    };
    // Nose gear: single thin leg.
    const noseRing = ringAtZ(rings, g.noseZ - 0.02);
    model.add(strut(V(0, noseRing.cy - noseRing.hBot + 0.06, g.noseZ - 0.02), V(0, Rn + 0.06, g.noseZ + 0.14), 0.032));
    wheel(0, g.noseZ + 0.14, Rn, [0.07, 0.13, 0.26]);
    // Main gear: front and rear struts from the lower fuselage converge on each wheel spat.
    for (const side of [-1, 1]) {
      const wx = (side * g.mainTrack) / 2, wz = g.mainZ + 0.22;
      const foot = V(wx, R + 0.15, wz);
      model.add(strut(V(side * 0.55, 0.82, g.mainZ - 0.12), foot, 0.045));
      model.add(strut(V(side * 0.55, 0.86, g.mainZ + 0.5), foot, 0.04));
      wheel(wx, wz, R, [0.085, 0.16, 0.36]);
    }

    // --- Propulsion units --------------------------------------------------------------------
    this.units = CONFIG.propulsion.map((def) => new PropulsionUnit(def, A, mats));
    for (const u of this.units) model.add(u.object);

    // Brand name on both sides of each inboard nacelle.
    if (liv.brand) {
      const { texture } = createTextDecal(liv.brand, liv.text);
      const decalMat = new THREE.MeshPhysicalMaterial({
        map: texture, transparent: true, depthWrite: false, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.06,
        polygonOffset: true, polygonOffsetFactor: -2, side: THREE.DoubleSide,
      });
      const hCanvas = 0.34;              // metres covered by the decal canvas height (glyphs ≈ 0.24 m)
      for (const u of this.units.filter((x) => x.def.type === 'head')) {
        for (const side of [-1, 1]) {
          // On the upper flank of the nacelle, just ahead of the wing leading edge.
          // Ahead of the wing leading edge (the nacelle hangs slightly below the wing).
          const d = bentDecal(hCanvas * 4, hCanvas, u.def.podRadius * 0.995 + 0.004, side, decalMat, 0.2);
          d.position.z = 0.36;
          d.userData.noShadow = true;
          u.object.add(d);
        }
      }
    }

    // --- Navigation / anti-collision lights ------------------------------------------------
    const tipX = half - 0.32;
    const navL = navLight(0xff2a1f); navL.position.set(-tipX, w.y, planLe(tipX) - 0.01);
    const navR = navLight(0x22ff6a); navR.position.set(tipX, w.y, planLe(tipX) - 0.01);
    const tailLight = navLight(0xffffff, 4); tailLight.position.set(0, F.tailTipY, rings[rings.length - 1].z + 0.02);
    const beacon = navLight(0xff3020, 0); beacon.position.set(0, w.y + 0.12, 0.2);
    const belly = navLight(0xff3020, 0); belly.position.set(0, 0.56, -0.3);
    for (const l of [navL, navR, tailLight, beacon, belly]) model.add(l);
    this.beacons = [beacon, belly];
    this.strobes = [navL, navR];
    for (const s of this.strobes) s.userData.base = s.material.color.clone();

    // Antennas (dorsal + ventral blades)
    for (const [y, z, h] of [[w.y + 0.1, 0.6, 0.16], [0.6, 0.6, -0.14]]) {
      const ant = new THREE.Mesh(new THREE.BoxGeometry(0.015, Math.abs(h), 0.09), mats.darkSatin);
      ant.position.set(0, y + h / 2, z);
      ant.rotation.x = -0.25 * Math.sign(h);
      model.add(ant);
    }

    // --- Cockpit (visible from the cockpit camera only) ------------------------------------
    this.cockpitEye = new THREE.Object3D();
    this.cockpitEye.position.fromArray(A.cockpitEye);
    model.add(this.cockpitEye);

    const cp = new THREE.Group();
    this.cockpit = new Cockpit();
    cp.add(this.cockpit.group);
    // Faint tinted glass seen from inside (reflections + tint over the open windows).
    const innerGlass = new THREE.Mesh(fusGeo, new THREE.MeshPhysicalMaterial({
      color: 0x0c1418, roughness: 0.04, metalness: 0, transparent: true, opacity: 0.22,
      alphaMap: fusMaps.glassMask, side: THREE.BackSide, depthWrite: false,
    }));
    innerGlass.renderOrder = 3;
    innerGlass.userData.noShadow = true;
    cp.add(innerGlass);
    this.interior.add(cp);
    this.cockpitView = false;

    // Shadows
    this.root.traverse((o) => {
      if (o.isMesh && !o.userData.noShadow) {
        o.castShadow = true;
        o.receiveShadow = true;
      }
    });
    shell.castShadow = false;

    this._time = 0;
  }

  /**
   * Flaperon deflection: roll = aileron (−1..1, + = roll right), pitch = + nose down,
   * droop = flap droop (rad, trailing edge down; visual — larger with the props vertical).
   */
  setControlSurfaces(roll, pitch, droop = 0) {
    for (const h of this.flaperons) {
      const { side, outboard } = h.userData;
      const aileron = outboard ? -roll * side * 0.3 : 0;
      h.rotation.x = droop + aileron + pitch * 0.06;
    }
  }

  setCockpitView(on) {
    this.cockpitView = on;
  }

  update(dt, motorsOn = false) {
    this._time += dt;
    for (const u of this.units) u.update(dt);
    // Red beacons pulse when motors are on; wingtip strobes double-flash white.
    const t = this._time;
    const beaconOn = motorsOn && t % 1.2 < 0.12;
    for (const b of this.beacons) b.material.color.setRGB(beaconOn ? 6 : 0.4, beaconOn ? 1 : 0.05, beaconOn ? 0.6 : 0.03);
    const ph = t % 1.5;
    const flash = motorsOn && (ph < 0.05 || (ph > 0.15 && ph < 0.2));
    for (const s of this.strobes) {
      if (flash) s.material.color.setRGB(10, 10, 10);
      else s.material.color.copy(s.userData.base);
    }
  }
}
