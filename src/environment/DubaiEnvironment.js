import * as THREE from 'three';
import { DubaiWorld } from '../vendor/skyline/world/dubai/DubaiWorld.js';
import { buildBurjKhalifa } from './landmarks/BurjKhalifa.js';
import { buildSkyport } from './landmarks/Skyport.js';
import { BURJ, SKYPORT } from '../config/aether.js';
import { applyCityLook } from './CityLook.js';

// Dubai for the Joby S4 journey: the vendor code-built city (unchanged) plus hero landmarks.
//   - The vendor's generic supertall is hidden and replaced by an accurate Burj Khalifa.
//   - The rooftop skyport (arrival site) stands on the vendor's empty Downtown vertiport site.
//   - Towers cast shadows (long golden-hour shadows read as "real city" from the air).
// If a Google Maps Platform key is configured, GoogleTiles adds the photogrammetry layer for
// the aerial reveal (see GoogleTiles.js).

function farField() {
  const g = new THREE.Group();
  g.name = 'far-field';
  const land = new THREE.MeshStandardMaterial({ color: 0xc7b08a, roughness: 1 });
  const sea = new THREE.MeshStandardMaterial({ color: 0x2c6a80, roughness: 0.3 });
  const quad = (x0, x1, z0, z1, y, m) => {
    const geo = new THREE.PlaneGeometry(x1 - x0, z1 - z0).rotateX(-Math.PI / 2);
    const mesh = new THREE.Mesh(geo, m);
    mesh.position.set((x0 + x1) / 2, y, (z0 + z1) / 2);
    mesh.name = 'far-field';
    g.add(mesh);
  };
  const F = 90000, COAST_S = 760, COAST_N = 3300;
  quad(-F, COAST_S, -F, -28000, 0, land);        // south-west (along the coast towards Abu Dhabi)
  quad(COAST_S, F, -F, -28000, -0.3, sea);
  quad(-F, COAST_N, 24000, F, 0, land);          // north-east
  quad(COAST_N, F, 24000, F, -0.3, sea);
  quad(-F, -22000, -28000, 24000, 0, land);      // inland
  quad(32000, F, -28000, 24000, -0.3, sea);      // open Gulf
  return g;
}

export class DubaiEnvironment {
  constructor(scene) {
    const t0 = performance.now();
    this.world = new DubaiWorld(scene);
    this.group = this.world.group;
    const supertall = this.group.getObjectByName('towers-supertall');
    if (supertall) supertall.visible = false;

    this.group.traverse((o) => {
      if (o.isMesh && o.name.startsWith('towers-')) {
        o.castShadow = true;
        o.receiveShadow = true;
      }
    });

    // Far field: the vendor land/sea polygons stop at z −28 km / +24 km, x −22 km / +32 km. From
    // the hero altitude that edge is in view, so extend land and sea outward with plain quads
    // that butt against (never overlap) the vendor shapes; fog turns them into haze.
    this.group.add(farField());

    // Realism pass (glass with sky reflections, weathered masonry, varied ground) — CityLook.js.
    this.look = applyCityLook(this.group);

    this.burj = buildBurjKhalifa(BURJ);
    scene.add(this.burj.group);
    this.skyport = buildSkyport(SKYPORT);
    scene.add(this.skyport.group);
    this.deckY = this.skyport.deckY;
    this.buildMs = performance.now() - t0;
    this.time = 0;
  }

  /** Vendor towers within r of (x, z) (for camera collision / clearance checks). */
  towersNear(x, z, r) {
    return this.world.towers.filter((t) => Math.hypot(t.x - x, t.z - z) < r + t.r);
  }

  update(dt) {
    this.time += dt;
    this.world.update(dt);
    // Burj Khalifa obstruction beacon: slow pulse.
    const b = this.burj.group.userData.beacon;
    if (b) b.visible = this.time % 2 < 1.1;
    const sock = this.skyport.group.userData.sock;
    if (sock) sock.rotation.y = 0.25 * Math.sin(this.time * 0.9) + 0.4;
  }
}
