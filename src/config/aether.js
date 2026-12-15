// Central configuration for the Joby S4 website experience.
//
// The aircraft (geometry and its Joby reference livery) comes unchanged from the SKYLINE SHIFT
// vendor code (src/vendor/skyline); the cabin interior is added from outside.
//
// World axes follow the vendor Dubai map: +X east-ish (towards the sea), -Z along the coast,
// +Y up, metres. The map is a compressed, stylised geography (see vendor layout.js).

import { CONFIG } from '../vendor/skyline/app/config.js';

const DEG = Math.PI / 180;

// Joby S4 markings (brand, registration) with the ivory airframe and deep-navy tail the user
// preferred (2026-12-13). Applied over the vendor's 'joby-reference' colours at build time.
export const S4_LIVERY = {
  paint: 0xf2efe8,               // warm ivory
  tail: 0x1a86ea,                // Joby sky blue V-tail
  tailSwoosh: 0xf4f6f8,          // white lines on the blue
  tailAccent: 0x0f74d6,          // blue tail pods + aft fuselage
  ruddervator: 0x0b63c0,
  tailEdge: 0xb59a6a,            // thin champagne trailing edge
  blade: 0x15181c,
  bladeTip: 0xf2efe8,
  spinner: 0x1a2232,
  text: 0x101d36,
};

/** Must run before the vendor AircraftModel is constructed (it reads CONFIG at build time). */
export function applyS4Livery() {
  Object.assign(CONFIG.aircraft.livery, S4_LIVERY);
}

export const PALETTE = {
  navy: '#0d1a30',
  navyDeep: '#08111f',
  ivory: '#f4efe6',
  white: '#fbfaf7',
  sky: '#9cc3e4',
  silver: '#c4c9d0',
  champagne: '#c8ad7f',
};

export const RENDER = {
  hdri: '/hdri/lonely_road_afternoon_puresky_2k.hdr',   // Poly Haven, CC0 (Dimitrios Savva, Jarod Guest)
  hdriFallback: '/hdri/kloofendal_43d_clear_puresky_2k.hdr',
  // Late-afternoon sun, placed explicitly (the HDRI is rotated so its own sun matches).
  sunAzimuth: -70 * DEG,      // sunset over the Gulf: real WSW (~245°) in the vendor map frame (−Z ≈ real SW, +X ≈ real NW)
  sunElevation: 17 * DEG,
  sunColor: 0xffd9ad,
  sunIntensity: 3.4,
  envIntensity: 0.85,
  backgroundIntensity: 1.0,
  exposure: 0.95,
  fov: 42,
  near: 0.05,
  far: 30000,
  fog: { color: 0xd9c9b4, density: 0.00013 },       // warm desert haze (exp² fog): ~20% at 3 km, ~75% at 9 km
  qualities: {
    ultra: { pixelRatio: 2, msaa: 4, bloom: true, shadowMapSize: 4096, cloudScale: 0.75, cloudSteps: 96, lightSteps: 6 },
    high: { pixelRatio: 2, msaa: 4, bloom: true, shadowMapSize: 2048, cloudScale: 0.62, cloudSteps: 72, lightSteps: 6 },
    // Medium keeps the full pixel ratio (a sharp aircraft) and saves on the clouds instead.
    medium: { pixelRatio: 2, msaa: 4, bloom: true, shadowMapSize: 2048, cloudScale: 0.45, cloudSteps: 44, lightSteps: 4 },
    low: { pixelRatio: 1.5, msaa: 2, bloom: false, shadowMapSize: 1024, cloudScale: 0.36, cloudSteps: 30, lightSteps: 3 },
  },
};

export const CLOUDS = {
  base: 980,          // m — above the Burj Khalifa spire (828 m) so towers never pierce the deck
  top: 1750,
  extent: 20000,      // half-size of the cloud field (m): wide enough that the hero never sees its edge
  coverage: 0.4,      // fair-weather cumulus over the city (blue sky between); a deck under the hero (uBoost)
  density: 0.09,
  wind: [6, 0, -2.5], // m/s drift
};

// The arrival site: a rooftop skyport on a tower built on the vendor's (reserved, empty)
// Downtown vertiport site, ~520 m from the Burj Khalifa across the lake.
export const SKYPORT = {
  x: -380, z: -3290,
  height: 142,          // roof deck height (m)
  footprint: 46,        // square tower plan (m)
  deckRadius: 21,
};

export const BURJ = { x: -820, z: -3560, height: 828 };

// Parked heading on the skyport: the left side (seats 1A/2A) faces the Burj Khalifa and the
// right side (1B/2B, door side) faces the coast. From the pad the Burj is ~515 m away and
// rises ~53° above eye level, so the wing and cabin roof hide it from the seats (verified in
// the seat-view screenshots); it is the hero of the approach instead. The aircraft lands
// along this heading, so the deck is turned to open toward the approach.
// Heading θ = rotation.y; forward = (−sin θ, 0, −cos θ); left = (−cos θ, 0, sin θ).
{
  const dx = BURJ.x - SKYPORT.x, dz = BURJ.z - SKYPORT.z, l = Math.hypot(dx, dz);
  SKYPORT.aircraftHeading = Math.atan2(dz / l, -dx / l);
  SKYPORT.forward = [-Math.sin(SKYPORT.aircraftHeading), 0, -Math.cos(SKYPORT.aircraftHeading)];
  // Deck local −Z (open side) points back along the approach (toward where the aircraft comes from).
  SKYPORT.deckRotation = Math.atan2(SKYPORT.forward[0], SKYPORT.forward[2]);
}

// Seats: ids, labels and the camera transform of each seat (model-frame metres, y = 0 at the
// wheel contact patch, -Z forward). Eye height is cushion top + ~0.74 m (seated adult, 50th pct).
export const SEATS = [
  { id: 'P', label: 'Pilot', row: 0, side: 0, pilot: true, x: 0, z: -1.42 },
  { id: '1A', label: 'Seat 1A', row: 1, side: -1, x: -0.33, z: -0.47, window: 'left', desc: 'Forward cabin, left window. Looks out over the rooftop to the Downtown towers, with a view past the pilot to the nose.' },
  { id: '1B', label: 'Seat 1B', row: 1, side: 1, x: 0.33, z: -0.47, window: 'right', desc: 'Forward cabin, right window, beside the door. Looks east across the city toward the coast.' },
  { id: '2A', label: 'Seat 2A', row: 2, side: -1, x: -0.33, z: 0.5, window: 'left', desc: 'Rear cabin, left window. The wing and inboard propeller frame the Downtown skyline.' },
  { id: '2B', label: 'Seat 2B', row: 2, side: 1, x: 0.33, z: 0.5, window: 'right', desc: 'Rear cabin, right window. Wing and nacelle against the city, toward the coast.' },
];
export const SEAT_GEOMETRY = {
  floorY: 0.8,
  cushionTop: 1.2,
  eyeAboveCushion: 0.74,
};

export { DEG, CONFIG as VENDOR_CONFIG };
