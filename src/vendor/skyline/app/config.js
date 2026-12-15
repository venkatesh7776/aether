// SKYLINE SHIFT — central configuration.
//
// Every tunable value lives here so iteration never requires rewriting systems.
//
// IMPORTANT: Aircraft dimensions are VISUAL approximations of the Joby S4, estimated from
// reference photos and public third-party figures (length ~7.3 m / 24 ft per Forecast
// International & evtol.news; span ~11.6 m / 38 ft; propellers ~2.9 m). Sources disagree and
// none is an official Joby specification. Physics values (see `physics`) are tunable game values,
// not real aircraft performance or limits.
//
// Coordinate convention (model + world): +X right, +Y up, -Z forward (north at heading 0).
// Model frame: y = 0 at the wheel contact patch.

const DEG = Math.PI / 180;

// --- Airframe geometry (metres) -------------------------------------------------------------
// Overall length nose tip (z = -3.0) → V-tail tip trailing edge (z ≈ +4.3) ≈ 7.3 m.
const fuselage = {
  noseCap: 0.35,         // nose tip at keys[0].z - noseCap (z ≈ -2.95)
  nosePoint: 1.2,        // pointed nose (taper exponent; 0 = round dome) — as in the side photos
  tailCap: 0.15,
  noseTipY: 1.33,        // nose tip a little below mid-height
  tailTipY: 2.45,
  // Side profile (yTop/yBot), half-width (w) and squareness (n: 2 = ellipse, higher = boxier).
  // Egg-shaped cabin (tall, narrowing toward the roof) → slim boom rising to the V-tail.
  // Forward of the wing the roof falls in one long windscreen line and the belly rises
  // gently, so the nose is a pointed ogive (side photos), not a bulb.
  keys: [
    { z: -2.6, yTop: 1.6, yBot: 1.11, w: 0.26, n: 2.0 },
    { z: -2.3, yTop: 1.81, yBot: 0.96, w: 0.44, n: 2.03 },
    { z: -2.0, yTop: 2.0, yBot: 0.84, w: 0.58, n: 2.1 },
    { z: -1.7, yTop: 2.17, yBot: 0.73, w: 0.69, n: 2.2 },
    { z: -1.4, yTop: 2.33, yBot: 0.66, w: 0.755, n: 2.28 },
    { z: -1.0, yTop: 2.46, yBot: 0.6, w: 0.77, n: 2.33 },
    { z: -0.6, yTop: 2.47, yBot: 0.57, w: 0.77, n: 2.35 },
    { z: 0.3, yTop: 2.47, yBot: 0.63, w: 0.76, n: 2.35 },
    { z: 1.1, yTop: 2.43, yBot: 0.95, w: 0.66, n: 2.25 },
    { z: 1.9, yTop: 2.43, yBot: 1.45, w: 0.46, n: 2.15 },
    { z: 2.6, yTop: 2.48, yBot: 1.93, w: 0.29, n: 2.1 },
    { z: 3.2, yTop: 2.52, yBot: 2.23, w: 0.17, n: 2.0 },
    { z: 3.6, yTop: 2.54, yBot: 2.38, w: 0.09, n: 2.0 },
  ],
};

const wing = {
  span: 11.6,
  y: 2.66,
  rootLe: -0.95, rootChord: 1.55,
  tipLe: -0.8, tipChord: 1.1,
  rootThick: 0.14, tipThick: 0.12,
  flapFraction: 0.28,     // trailing-edge flaperons (droop in hover, as on the reference render)
  flapDroop: 40 * DEG,    // visual flap droop with the props vertical → 0 by 60° tilt
  airbrakeUp: 35 * DEG,   // visual flaperon rise with the air brakes fully out (B)
};

const tail = {
  rootLe: 2.3, rootY: 2.45,
  span: 2.85,
  rootChord: 1.45, tipChord: 0.75,
  sweep: 25 * DEG,
  dihedral: 22 * DEG,     // shallow V: rear rotors sit just outboard-behind the inner ones (front render)
  rootThick: 0.11, tipThick: 0.09,
};
tail.tipLe = tail.rootLe + tail.span * Math.tan(tail.sweep);

const tailTip = {
  x: tail.span * Math.cos(tail.dihedral),
  y: tail.rootY + tail.span * Math.sin(tail.dihedral),
  z: tail.tipLe + tail.tipChord * 0.45,
};
const wingTipMidZ = wing.tipLe + wing.tipChord * 0.45;

// Six propulsion units (layout from reference photos; unverified):
//   wingtip + tail units: whole nacelle tilts ("pod")
//   inboard wing units:   nacelle fixed, motor head swings on a linkage ("head")
// side: -1 left / +1 right. fb: +1 front, 0 mid, -1 rear (visual RPM differential only).
// spin: rotation direction — a game abstraction, not documented.
const propulsion = [
  { id: 'L-TIP', type: 'pod', pivot: [-(wing.span / 2 - 0.02), wing.y, wingTipMidZ], side: -1, fb: 0, spin: 1, podFore: 1.25, podAft: 0.65, podRadius: 0.24 },
  { id: 'L-IN', type: 'head', pivot: [-2.65, wing.y - 0.12, -1.6], side: -1, fb: 1, spin: -1, nacelleLength: 2.85, podRadius: 0.36, armLength: 0.8 },
  { id: 'R-IN', type: 'head', pivot: [2.65, wing.y - 0.12, -1.6], side: 1, fb: 1, spin: 1, nacelleLength: 2.85, podRadius: 0.36, armLength: 0.8 },
  { id: 'R-TIP', type: 'pod', pivot: [wing.span / 2 - 0.02, wing.y, wingTipMidZ], side: 1, fb: 0, spin: -1, podFore: 1.25, podAft: 0.65, podRadius: 0.24 },
  { id: 'L-TAIL', type: 'pod', finish: 'tail', pivot: [-tailTip.x, tailTip.y, tailTip.z], side: -1, fb: -1, spin: -1, podFore: 1.05, podAft: 0.55, podRadius: 0.2 },
  { id: 'R-TAIL', type: 'pod', finish: 'tail', pivot: [tailTip.x, tailTip.y, tailTip.z], side: 1, fb: -1, spin: 1, podFore: 1.05, podAft: 0.55, podRadius: 0.2 },
];

// Liveries. 'joby-reference' reproduces the photographed aircraft's markings (N545JX, colours
// sampled from inspo/joby.webp) for this private prototype (user decision, 2026-12-08).
// Switch to 'fictional' before any public release: the Joby name/logo is a trademark and
// N545JX is a real aircraft registration.
const LIVERIES = {
  'joby-reference': {
    brand: 'Joby',
    registration: 'N545JX',
    placard: 'EXPERIMENTAL',
    paint: 0xeef2f3,          // cool gloss white (body, wing, pods)
    glass: 0x070b0e,          // glossy near-black canopy band
    tail: 0x0c4f9e,           // V-tail panels: deep royal blue
    tailSwoosh: 0xa9d3f0,     // curved light-blue stripes on the V-tail
    tailAccent: 0x0a84e8,     // tail pods + aft fuselage: bright azure
    ruddervator: 0x14152a,    // V-tail control surfaces: dark navy
    tailEdge: 0x8c1f26,       // thin dark-red trailing-edge line
    blade: 0x0b0d10,          // matte black propellers…
    bladeTip: 0xf0f2f2,       // …with a white tip band
    spinner: 0x0e1520,        // glossy black spinners
    text: 0x15191c,
  },
  fictional: {
    brand: 'SKYLINE',
    registration: 'SKY 204',
    placard: '',
    paint: 0xf4f5f6,
    glass: 0x070b0e,
    tail: 0x0e7c86,
    tailSwoosh: 0x9fe3e6,
    tailAccent: 0x13a3ad,
    ruddervator: 0x0d2b30,
    tailEdge: 0xf2b134,
    blade: 0x1f2328,
    bladeTip: 0xf2f2f2,
    spinner: 0x14171a,
    text: 0x20262d,
  },
};
const LIVERY = 'joby-reference';

export const CONFIG = {
  sim: {
    hz: 120,
    maxFrameDt: 0.25,
  },

  render: {
    quality: 'high',     // 'high' | 'medium' | 'low' — switchable in the debug panel
    qualities: {
      // Measured on an Apple M2 (Retina, 1440×900 window): ultra ≈ 40 fps, others 60 fps.
      ultra: { pixelRatio: 2, msaa: 4, bloom: true, shadowMapSize: 4096 },
      high: { pixelRatio: 1.5, msaa: 4, bloom: true, shadowMapSize: 4096 },
      medium: { pixelRatio: 1.25, msaa: 4, bloom: true, shadowMapSize: 2048 },
      low: { pixelRatio: 1, msaa: 0, bloom: false, shadowMapSize: 2048 },
    },
    shadowExtent: 18,   // half-size (m) of the shadow frustum that follows the aircraft
    fov: 50,
    cockpitFov: 75,
    near: 0.3,
    cockpitNear: 0.05,
    far: 22000,
    exposure: 0.9,
    hdri: '/hdri/kloofendal_43d_clear_puresky_2k.hdr',   // Poly Haven, CC0 (Greg Zaal)
    sunIntensity: 3.2,
    envIntensity: 1.0,
    backgroundIntensity: 1.0,
  },

  world: {
    map: 'dubai',            // 'dubai' (Phase 4 route) | 'test' (Phase 1 test range)
    fog: { dubai: [1800, 17000], test: [600, 4200] },   // haze start / full (m)
    groundSize: 6000,
    boundary: 2800,
    apron: { size: 140 },
    pads: [
      { name: 'PAD A', x: 0, z: 0, radius: 11, height: 0.12 },
      { name: 'PAD B', x: 0, z: -400, radius: 11, height: 0.12 },
    ],
    spawn: { x: 0, z: 0, heading: 0 },
  },

  aircraft: {
    fuselage,
    wing,
    tail,
    prop: { diameter: 2.9, blades: 5, spinnerRadius: 0.21, spinnerLength: 0.42, rootPitch: 34 * DEG, tipPitch: 11 * DEG },
    gear: { wheelRadius: 0.2, noseWheelRadius: 0.16, noseZ: -2.15, mainZ: 0.45, mainTrack: 2.6 },
    cockpitEye: [0, 1.95, -1.6],
    tilt: { rate: 30 * DEG, min: -12 * DEG, max: 90 * DEG },  // tilt servo (slightly aft allowed for yaw control)
    rotor: {
      idleRps: 3,        // visual revolutions per second, not real motor data
      hoverRps: 11,
      spoolTau: 0.12,     // visual smoothing only; thrust response is physics.rotor.thrustTau
      blurStart: 3,
      blurFull: 9,
      differential: { lift: 0.15, roll: 0.1, pitch: 0.1, yaw: 0.08 },
    },
    livery: { id: LIVERY, ...LIVERIES[LIVERY] },
  },

  propulsion,

  // Phase 2 flight physics. Every value is a tunable GAME value chosen for plausible behaviour.
  // Only the mass follows a public figure (Joby S4 max take-off weight 4,800 lb ≈ 2,177 kg).
  // Nothing here is Joby data or a real aircraft limit. Body frame = model frame axes
  // (+X right, +Y up, -Z forward), origin at the centre of gravity.
  physics: {
    mass: 2180,                         // kg
    cg: [0, 1.6, 0.2],                  // model frame (m): ahead of the main wheels
    inertia: [7000, 20000, 14000],      // kg·m² about body X (pitch), Y (yaw), Z (roll)
    gravity: 9.81,
    airDensity: 1.225,

    rotor: {
      maxThrust: 7000,                  // N per unit, static. Sized so the aircraft can still hover with one
                                        // motor out (game assumption): thrust/weight ≈ 1.95 with all six
      pitchSpeed: 115,                  // m/s axial speed at which a prop stops producing thrust
      thrustTau: 0.1,                   // s, motor/prop thrust response
      torqueRatio: 0.19,                // m, reaction torque per newton of thrust (yaw in hover)
      hForce: 22,                       // N per (m/s) edgewise flow per unit at hover thrust
      efficiency: 0.78,                 // overall electrical → air power
      profilePowerKW: 3,                // per spinning unit
      idleThrust: 250,                  // N per unit with motors on, on the ground
      spoolUpTime: 2.0,                 // s from motors-on to full power available
    },

    aero: {
      S: 15, b: 11.6, c: 1.33,          // reference wing area (m²), span, mean chord
      CL0: 0.25, CLa: 5.0,              // lift: CL = CL0 + CLa·α (per rad) before the stall
      stallPos: 14 * DEG, stallNeg: -12 * DEG, stallBlend: 6 * DEG,
      CLflat: 0.9,                      // post-stall flat-plate lift, CLflat·sin 2α
      CD0: 0.032, k: 0.045, CDflat: 1.2,
      CDairbrake: 0.2,                  // extra drag with the flaperons fully up as air brakes (B)
      CYb: -0.6,                        // side force from sideslip
      Clb: -0.08, Clp: -0.45, Clda: 0.12,   // roll: dihedral effect, damping, flaperons
      Cm0: 0, Cma: -0.6, Cmq: -12, Cmde: 1.0, // pitch: static stability, damping, V-tail elevator
      Cnb: 0.08, Cnr: -0.15, Cndr: 0.06,   // yaw: V-tail weathercock, damping, rudder
    },

    gear: {
      stiffness: 150000,                // N/m per wheel
      damping: 14000,                   // N·s/m per wheel
      friction: 0.6,                    // brakes on: the aircraft does not taxi
      frictionDamping: 20000,           // N·s/m tangential (smooth stick-slip)
      structureStiffness: 400000,       // wingtip / nose / tail ground strikes
    },

    battery: {
      capacityKWh: 150,                 // FICTIONAL game value
      reservePct: 20,
      avionicsKW: 5,
    },

    // Flight-control assistance (the game's stand-in for a fly-by-wire system).
    fcs: {
      hoverMaxSpeed: 20,                // m/s forward with props vertical
      cruiseMaxSpeed: 85,               // m/s with props fully forward (overspeed protection)
      maxBackSpeed: 6,
      maxLateralSpeed: 8,
      speedAccel: 3.5,                  // m/s² the speed target moves while W/S is held
      speedBrake: 3.5,                  // m/s² back to zero when released (hover only)
      maxClimb: 6, maxDescent: 4,       // m/s
      flareMin: 0.4, flareRate: 0.6,    // near the ground: max descent = flareMin + flareRate·AGL
      maxYawRate: 30 * DEG,
      maxTurnRate: 10 * DEG,            // wingborne turn rate at full A/D
      pitchMin: -14 * DEG, pitchMax: 15 * DEG,
      bankHover: 15 * DEG, bankCruise: 35 * DEG,
      alphaLimit: 12 * DEG,             // stall protection
      wingborne: [18, 40],              // m/s forward speed over which control blends to wingborne
      maxRate: 40 * DEG,                // body-rate limit
      yawVectorMax: 10 * DEG,           // differential prop tilt for yaw in hover
      gains: { vel: 0.8, vs: 1.5, alt: 0.8, att: 3, rate: 10, heading: 1.5, beta: 1.2, windI: 0.3 },
      windTrimMax: 3,                   // m/s² most wind trim the integrator may add
      maxAccel: 4,                      // m/s² horizontal / vertical acceleration demand cap
      thrustReserve: 0.08,              // collective never uses the last 8 %: kept for control moments
      // Tilt protection: the most propeller tilt allowed at a given forward airspeed, so the
      // props can never be tilted further than the wing can make up for. [m/s, degrees]
      tiltEnvelope: [[0, 45], [20, 55], [30, 70], [40, 90]],
      tiltSpeedMargin: 8,               // m/s above the envelope speed a tilt request asks for
      attitudeFirstDeg: 6,              // attitude error beyond which collective is traded for control
    },

    // Phase 3 transition (T key): hover ⇄ cruise. Game values.
    transition: {
      minAltitude: 15,                  // m AGL needed to start converting
      pauseAltitude: 8,                 // converting holds its tilt below this height…
      pauseSink: 4,                     // …or when sinking faster than this (m/s)
      cruiseSpeed: 62,                  // m/s (~120 kt) selected when cruise is reached
      accel: 2.5,                       // m/s² speed floor ramp while converting
      decel: 3,                         // m/s² speed ceiling ramp while reconverting
      // Reconversion schedule: propeller tilt (°) allowed at forward speed (m/s). Always inside
      // the tilt envelope above, so the props come up only as fast as the wing gives up lift.
      reconvertTilt: [[5, 0], [15, 20], [25, 45], [35, 70], [44, 90]],
      reconvertLead: 10,                // m/s the props run ahead of the speed while reconverting
      reconvertRate: 6,                 // °/s minimum rate the props come back up
      floorAltitude: 10,                // m AGL the aircraft levels off at while not in a hover…
      floorTilt: 20,                    // …i.e. with the props tilted beyond this (°)…
      floorSpeed: 25,                   // …or flying faster than this (m/s)
      lowWarning: 12,                   // m AGL: "too low for cruise" warning
      // B key: brake. In cruise it starts a fast reconversion with air brakes; in hover it stops.
      brakeDecel: 5,                    // m/s² speed ceiling ramp while braking
      brakeRate: 12,                    // °/s props come back up while braking
      brakeTilt: -6,                    // ° props tilt slightly aft while braking (thrust helps slow down)
      brakeLowAltitude: 15,             // m AGL below which braking is gentler…
      brakeLowFactor: 0.6,              // …by this factor
      airbrakeRate: 1.5,                // /s air brake deploy / retract rate
      messageSeconds: 3,
    },
  },

  input: { rampUp: 3.5, rampDown: 5 },

  camera: {
    order: ['chase', 'follow34', 'cinematic', 'cockpit', 'orbit'],
    chase: {
      distance: 12.5, minDistance: 7, maxDistance: 45,
      height: 3.0,             // metres above the aircraft
      lookAhead: 3,            // aim point ahead of (and above) the aircraft → aircraft sits in the lower third
      aimHeight: 1.0,
      speedPullback: 0.08,     // extra distance per m/s
      speedFov: 0.2,           // extra FOV degrees per m/s (max +8)
      yawFollow: 2.2,          // heading follow rate (lag)
      rollFollow: 0.25,        // fraction of aircraft bank the camera shares
      lookReturnDelay: 1.5, lookReturnRate: 2,
    },
    follow34: { offset: [8.5, 2.4, -9.5], fov: 42 },
    cinematic: { orbitRadius: 17, orbitHeight: 3, orbitRate: 0.09, flybyAhead: 140, flybySide: 22, fov: 32 },
  },
};

export { DEG };
