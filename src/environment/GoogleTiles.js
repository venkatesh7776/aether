import * as THREE from 'three';
import { TilesRenderer } from '3d-tiles-renderer';
import { GoogleCloudAuthPlugin, ReorientationPlugin, TilesFadePlugin, TileCompressionPlugin, GLTFExtensionsPlugin } from '3d-tiles-renderer/plugins';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { BURJ } from '../config/aether.js';

// Google Photorealistic 3D Tiles for the aerial reveal (scenes 01–02), when a Google Maps
// Platform key is configured (VITE_GOOGLE_MAPS_API_KEY in .env.local). Without a key this
// module is never loaded and the code-built city is used throughout.
//
// Alignment: the tileset is re-centred on the real Burj Khalifa (lat/lon below) and placed on
// the scene's Burj, rotated so real bearings match the scene's map frame (vendor −Z ≈ real SW,
// +X ≈ real NW). Library frame after re-centring (checked numerically against its WGS84
// ellipsoid): +Z = north, −X = east, +Y = up. A real bearing b is therefore the vector
// (−sin b, 0, cos b) in the tiles frame; a +45° yaw takes 225° (SW) to −Z and 315° (NW) to +X.
// The code-built map is compressed (~9.5 km instead of ~30 km), so the two cities agree only
// around the anchor; the camera uses real-geography keys while the tiles are shown.

export const GEO = {
  anchor: { lat: 25.197197, lon: 55.274376 },   // Burj Khalifa
  height: -28,                                  // ellipsoid height of the ground near Downtown (geoid ≈ −33 m, ground ≈ +5 m MSL) — adjust if the city floats/sinks
  yaw: (45 * Math.PI) / 180,
};

const M_PER_DEG_LAT = 110574;
const mPerDegLon = (lat) => 111320 * Math.cos((lat * Math.PI) / 180);

/** Real (lat, lon, height above ground) → scene world position (local tangent-plane approximation). */
export function geoToWorld(lat, lon, h = 0, out = new THREE.Vector3()) {
  const e = (lon - GEO.anchor.lon) * mPerDegLon(GEO.anchor.lat);
  const n = (lat - GEO.anchor.lat) * M_PER_DEG_LAT;
  const x = -e, z = n;                                   // tiles frame
  const c = Math.cos(GEO.yaw), s = Math.sin(GEO.yaw);
  return out.set(BURJ.x + x * c + z * s, h, BURJ.z - x * s + z * c);
}

export class GoogleTiles {
  constructor({ renderer, camera, scene, apiKey }) {
    this.renderer = renderer;
    this.camera = camera;
    this.root = new THREE.Group();
    this.root.name = 'google-tiles';
    this.root.position.set(BURJ.x, 0, BURJ.z);
    this.root.rotation.y = GEO.yaw;
    scene.add(this.root);

    const tiles = new TilesRenderer();
    tiles.registerPlugin(new GoogleCloudAuthPlugin({ apiToken: apiKey, autoRefreshToken: true }));
    const draco = new DRACOLoader().setDecoderPath(`${import.meta.env.BASE_URL}draco/`);
    tiles.registerPlugin(new GLTFExtensionsPlugin({ dracoLoader: draco }));
    tiles.registerPlugin(new TileCompressionPlugin());
    tiles.registerPlugin(new TilesFadePlugin());
    const D = Math.PI / 180;
    tiles.registerPlugin(new ReorientationPlugin({ lat: GEO.anchor.lat * D, lon: GEO.anchor.lon * D, height: GEO.height, recenter: true }));
    tiles.errorTarget = 12;
    tiles.setCamera(camera);
    tiles.setResolutionFromRenderer(camera, renderer);
    this.root.add(tiles.group);
    this.tiles = tiles;
    this.draco = draco;
    this.failed = false;
    this.loadedTiles = 0;
    tiles.addEventListener('load-error', (e) => {
      this.errors = (this.errors ?? 0) + 1;
      if (e?.url && /root|tileset|session|key/i.test(String(e.url)) || this.errors > 20) this.failed = true;
      console.warn('[S4] Google tiles load error', e?.error?.message ?? e);
    });
    tiles.addEventListener('load-model', (e) => {
      this.loadedTiles++;
      e.scene.traverse((o) => {
        if (o.isMesh) {
          o.receiveShadow = false;
          o.castShadow = false;
          // Photogrammetry already contains its lighting: show it unlit-ish but keep fog.
          const m = o.material;
          if (m && !m.isMeshBasicMaterial) {
            o.material = new THREE.MeshBasicMaterial({ map: m.map, fog: true });
            m.dispose();
          }
        }
      });
    });
  }

  set visible(v) { this.root.visible = v; }
  get visible() { return this.root.visible; }

  update() {
    if (!this.root.visible) return;
    this.camera.updateMatrixWorld();
    this.tiles.setResolutionFromRenderer(this.camera, this.renderer);
    this.tiles.update();
  }

  /** Data attributions required by Google's terms (shown on screen while the tiles are visible). */
  attributions() {
    const list = this.tiles.getAttributions?.() ?? [];
    return [...new Set(list.map((a) => a.value).filter(Boolean))].join('; ');
  }

  dispose() {
    this.tiles.dispose();
    this.draco.dispose();
    this.root.removeFromParent();
  }
}
