import * as THREE from 'three';
import { AetherRenderer } from './Renderer.js';
import { Sky } from '../environment/Sky.js';
import { CloudEnvironment } from '../environment/CloudEnvironment.js';
import { DubaiEnvironment } from '../environment/DubaiEnvironment.js';
import { AetherAircraft } from '../aircraft/AetherAircraft.js';
import { AircraftInterior } from '../aircraft/AircraftInterior.js';
import { AircraftAnimation, FLIGHT_P } from '../animation/AircraftAnimation.js';
import { useGeoPath, aircraftState } from '../animation/FlightPath.js';
import { CinematicCamera } from '../camera/CinematicCamera.js';
import { RENDER, SKYPORT, CLOUDS } from '../config/aether.js';
import { fitFov, portraitDolly } from '../camera/lens.js';

// SceneManager: owns the renderer, world, aircraft and camera, and runs the frame loop.
// Everything on screen is a function of the journey progress p (0…1) plus time for the
// propellers, clouds and the aircraft's gentle float.
// Events: 'quality' {name}, 'contextlost', 'contextrestored', 'city' {geo, attribution}, 'haze' {k}.

const QUALITY_ORDER = ['low', 'medium', 'high', 'ultra'];
const smooth = THREE.MathUtils.smoothstep;
const DECK = new THREE.Vector3(SKYPORT.x, SKYPORT.height, SKYPORT.z);
const _v1 = new THREE.Vector3(), _v2 = new THREE.Vector3();
// Google tiles → code-built city handover (both maps share the Burj anchor here).
const HANDOVER = { from: 0.44, at: 0.458, to: 0.476 };

export class SceneManager extends EventTarget {
  constructor(stage, { quality = 'high', reducedMotion = false } = {}) {
    super();
    this.stage = stage;
    this.reducedMotion = reducedMotion;
    // Pointer parallax: the camera orbits a little around the aircraft to follow the cursor
    // (fine pointers only, no reduced motion). Strongest on the hero, gentle for the rest.
    this.pointer = new THREE.Vector2();
    this._ptr = new THREE.Vector2();
    if (!reducedMotion && matchMedia('(pointer: fine)').matches) {
      addEventListener('pointermove', (e) => {
        if (e.pointerType === 'mouse') this.pointer.set((e.clientX / innerWidth) * 2 - 1, (e.clientY / innerHeight) * 2 - 1);
      }, { passive: true });
      document.documentElement.addEventListener('pointerleave', () => this.pointer.set(0, 0));
    }
    this.initialQuality = quality;
    this.p = 0;
    this.time = 0;
    this.running = false;
    this.visible = true;
  }

  async init(onProgress = () => {}) {
    const step = async (label, k, fn) => {
      onProgress(label, k);
      await new Promise((r) => setTimeout(r, 0));          // let the loader paint
      return fn();
    };
    // The display's own frame interval (30, 60, 120 Hz…): adaptive quality judges against it,
    // so a 30 Hz screen or a throttled tab isn't mistaken for a slow GPU.
    this.baseFrameMs = await new Promise((resolve) => {
      const t = [];
      const f = (now) => { t.push(now); if (t.length < 16) requestAnimationFrame(f); else resolve((t[15] - t[3]) / 12); };
      requestAnimationFrame(f);
    });
    this.R = new AetherRenderer(this.stage);
    this.R.setQuality(this.initialQuality);
    this.renderer = this.R.renderer;
    this.canvas = this.renderer.domElement;
    this.canvas.setAttribute('aria-hidden', 'true');
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(RENDER.fov, this.stage.clientWidth / this.stage.clientHeight, 0.5, RENDER.far);

    this.sky = new Sky(this.scene);
    this.sky.setShadowMapSize(this.R.q.shadowMapSize);
    const skyLoad = this.sky.load();
    await step('Building Dubai', 0.15, () => { this.city = new DubaiEnvironment(this.scene); });
    await step('Preparing the S4', 0.45, () => {
      this.ac = new AetherAircraft(this.renderer, this.scene);
      // The cabin is seen through the windows and the canopy (seats, pilot station).
      this.interior = new AircraftInterior(this.ac.model, this.ac.vendor.interior);
      this.interior.setCabinLight(0);
      this.anim = new AircraftAnimation(this.ac, null);
    });
    await step('Forming clouds', 0.7, () => {
      this.clouds = new CloudEnvironment(this.renderer);
      this.R.attachClouds(this.clouds);
    });
    await step('Golden hour', 0.85, () => skyLoad);
    this.cine = new CinematicCamera(this.ac);
    await this._initGoogleTiles(onProgress);

    // Warm up: compile every material once from views that see the clouds, city and aircraft.
    // Compile against the HDR scene target the frames actually render into: three.js keys its
    // programs on the target's colour space, so compiling for the screen would leave every
    // material to compile again, mid-flight, the first time it is drawn (a freeze in the clouds).
    await step('Compiling', 0.95, () => {
      const prev = this.renderer.getRenderTarget(), p0 = this.p;
      for (const p of [0.75, 0.3, 0.12, 0]) {
        this.setProgress(p, { snap: true });
        this._applyJourney(0);
        this.renderer.setRenderTarget(this.R.sceneRT);
        this.renderer.compile(this.scene, this.camera);
      }
      this.renderer.setRenderTarget(prev);
      // One full frame (clouds, composite, bloom, output) from inside the cloud deck, so the
      // post-processing programs are ready too.
      this.setProgress(0.12, { snap: true });
      this._applyJourney(0);
      this.R.render(this.scene, this.camera, { ...this.sky.env, cloudsVisible: true }, 0);
      // Back to where the page actually is, so the first frame after the loader is the hero
      // (or the deep-linked chapter), not the last warm-up view.
      this.setProgress(p0, { snap: true });
      this._applyJourney(0);
    });

    this._bindContext();
    this._onResize = () => this.resize();
    addEventListener('resize', this._onResize);
    this.timer = new THREE.Timer();
    this.timer.connect?.(document);
    this.perf = { acc: 0, frames: 0, slow: 0, fast: 0, settled: false };
    onProgress('Ready', 1);
  }

  /**
   * Hybrid city: Google Photorealistic 3D Tiles for the flight over Dubai when a key is
   * configured (VITE_GOOGLE_MAPS_API_KEY). Kept only if the first view actually streams in;
   * otherwise the code-built city is used for the whole session (no mid-scroll swap).
   */
  async _initGoogleTiles(onProgress) {
    const key = import.meta.env.VITE_GOOGLE_MAPS_API_KEY;
    if (!key || new URLSearchParams(location.search).has('notiles')) return;
    onProgress('Streaming Dubai', 0.9);
    try {
      const { GoogleTiles, geoToWorld } = await import('../environment/GoogleTiles.js');
      const tiles = new GoogleTiles({ renderer: this.renderer, camera: this.camera, scene: this.scene, apiKey: key });
      useGeoPath(geoToWorld);
      // Stream from the hero viewpoint for up to 12 s.
      this.setProgress(0, { snap: true });
      this._applyJourney(0);
      const t0 = performance.now();
      while (performance.now() - t0 < 12000 && !tiles.failed) {
        tiles.update();
        if (tiles.loadedTiles >= 40 && tiles.tiles.loadProgress >= 0.95) break;
        await new Promise((r) => setTimeout(r, 100));
      }
      if (tiles.failed || tiles.loadedTiles < 10) {
        console.warn('[Joby S4] Google 3D Tiles unavailable: using the code-built city.', { loaded: tiles.loadedTiles });
        tiles.dispose();
        useGeoPath(null);
        return;
      }
      this.tiles = tiles;
      console.info('[Joby S4] Google Photorealistic 3D Tiles active for the flight over Dubai.');
    } catch (err) {
      useGeoPath(null);
      console.warn('[Joby S4] Google 3D Tiles failed to initialise: using the code-built city.', err);
    }
  }

  /** Which city is on screen; the swap happens behind a short scroll-driven haze. */
  _applyCity(p) {
    if (!this.tiles) return;
    const haze = smooth(p, HANDOVER.from, HANDOVER.at) * (1 - smooth(p, HANDOVER.at, HANDOVER.to));
    if (haze !== this._haze) {
      this._haze = haze;
      this.dispatchEvent(new CustomEvent('haze', { detail: { k: haze } }));
    }
    const geo = p < HANDOVER.at;
    if (this._geo === geo) return;
    this._geo = geo;
    this.tiles.visible = geo;
    this.city.group.visible = !geo;
    this.city.burj.group.visible = !geo;
    this.city.skyport.group.visible = !geo;
    // Keep the cloud field over whichever map the camera is flying.
    this.clouds.material.uniforms.uCenter.value.set(geo ? 0 : 2000, geo ? -27000 : -14000);
    {
      // Denser cloud deck under the hero shot, wherever the path starts (code map or real geography).
      const bst = this.clouds.material.uniforms.uBoost.value;
      if (geo) { const h0 = aircraftState(0).position; bst.x = h0.x; bst.y = h0.z; } else { bst.x = 4000; bst.y = -20000; }
    }
    this.dispatchEvent(new CustomEvent('city', { detail: { geo, attribution: geo ? this.tiles.attributions() : '' } }));
  }

  // ------------------------------------------------------------------ public API

  /** Journey progress (0…1). snap: jump propulsion (deep links / large jumps). */
  setProgress(p, { snap = false } = {}) {
    this.p = THREE.MathUtils.clamp(p, 0, 1);
    this._snap = this._snap || snap;
  }

  /** Pause rendering while the 3D stage is scrolled out of view (content sections). */
  setVisible(v) {
    if (v === this.visible) return;
    this.visible = v;
    if (v) this.start(); else this.stop();
  }

  setQuality(name) {
    if (!RENDER.qualities[name] || name === this.R.quality) return;
    this.R.setQuality(name);
    this.sky.setShadowMapSize(this.R.q.shadowMapSize);
    this.dispatchEvent(new CustomEvent('quality', { detail: { name } }));
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.timer?.reset?.();
    const loop = () => {
      if (!this.running) return;
      this._raf = requestAnimationFrame(loop);
      this.frame();
    };
    this._raf = requestAnimationFrame(loop);
  }

  stop() {
    this.running = false;
    cancelAnimationFrame(this._raf);
  }

  resize() {
    this.R.resize(this.camera);
  }

  // ------------------------------------------------------------------ frame

  frame() {
    this.timer.update();
    const dt = Math.min(this.timer.getDelta(), 0.1);
    this.time += dt;
    this._applyJourney(dt);
    this._applyCity(this.p);
    this.tiles?.update();
    this.city.update(dt);
    const st = this.anim.state;
    const groundY = st.agl != null && st.agl < 60 ? SKYPORT.height : null;
    this.ac.update(dt, { groundY, telemetry: this._telemetry(st, dt) });
    this.R.render(this.scene, this.camera, { ...this.sky.env, cloudsVisible: true }, dt);
    this._adapt(dt);
  }

  _applyJourney(dt) {
    const p = this.p;
    const st = this.anim.atProgress(p, { snap: this._snap, time: this.reducedMotion ? 0 : this.time });
    this._snap = false;
    this.ac.root.updateMatrixWorld(true);
    this.cine.heading = st.heading;
    const pose = this.cine.pose(p, this._pose);
    this._pose = pose;
    // Development only: fixed views for rendering section stills (tools/scenarios/stills.mjs).
    const v = import.meta.env.DEV ? this.viewOverride : null;
    if (v) {
      if (v.pos) this.ac.modelToWorld(new THREE.Vector3(...v.pos), pose.pos);
      if (v.tgt) this.ac.modelToWorld(new THREE.Vector3(...v.tgt), pose.tgt);
      if (v.fov) pose.fov = v.fov;
      pose.shift = v.shift ?? 0;
    }
    if (!v) {
      const k = portraitDolly(this.camera.aspect);
      if (k > 1) pose.pos.sub(pose.tgt).multiplyScalar(k).add(pose.tgt);
      this._parallax(pose, p, dt);
    }
    this.camera.position.copy(pose.pos);
    this.camera.lookAt(pose.tgt);
    this._setLens(pose.fov, pose.near, pose.far);
    this._frameShift(pose.shift);
    // Clouds stream past while the aircraft cruises above them (scroll alone would freeze the hero).
    const w = this.clouds.drift;
    const fwd = new THREE.Vector3(-Math.sin(st.heading), 0, -Math.cos(st.heading));
    const cruise = 1 - smooth(p, FLIGHT_P.cloudsFrom, FLIGHT_P.cloudsTo);
    if (!this.reducedMotion) w.addScaledVector(fwd, -dt * 55 * cruise);
    // Shadows: wide over the city, tight around the aircraft once it is low and close.
    if (st.agl > 120) this._shadow(st.agl > 600 ? 60 : 1400, st.agl > 600 ? this.ac.root.position : pose.tgt);
    else this._shadow(40, st.onDeck ? DECK : this.ac.root.position);
  }

  /** Orbit the camera slightly around its target towards the pointer (eased). */
  _parallax(pose, p, dt) {
    const k = 1 - Math.exp(-Math.min(dt, 0.1) * 2.6);
    this._ptr.lerp(this.pointer, k);
    if (this._ptr.lengthSq() < 1e-6) return;
    const amt = 0.035 + 0.06 * (1 - smooth(p, 0.015, 0.06));     // fraction of camera distance
    const off = _v1.subVectors(pose.pos, pose.tgt);
    const d = off.length();
    const right = _v2.crossVectors(off, this.camera.up).normalize();
    pose.pos.addScaledVector(right, this._ptr.x * d * amt);
    pose.pos.y -= this._ptr.y * d * amt * 0.55;
  }

  /** Slide the subject across the frame (fraction of width; + = right), or up on portrait screens. */
  _frameShift(shift) {
    const w = this.stage.clientWidth, h = this.stage.clientHeight;
    const portrait = w / h < 0.9;
    const dx = portrait ? 0 : -shift * w;
    const dy = portrait ? Math.abs(shift) * h * 0.55 : 0;
    if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) {
      if (this.camera.view?.enabled) this.camera.clearViewOffset();
    } else {
      this.camera.setViewOffset(w, h, dx, dy, w, h);
    }
  }

  _setLens(fov, near, far) {
    const c = this.camera;
    fov = fitFov(fov, c.aspect);
    if (Math.abs(c.fov - fov) > 1e-3 || c.near !== near || c.far !== far) {
      c.fov = fov; c.near = near; c.far = far;
      c.updateProjectionMatrix();
    }
  }

  _shadow(extent, target) {
    if (this.sky.shadowExtent !== extent) this.sky.setShadowExtent(extent);
    this.sky.follow(target);
  }

  _telemetry(st, dt) {
    if (!st.position) return null;
    const prev = this._prevPos ?? st.position.clone();
    dt = Math.max(1e-3, dt);
    const spd = prev.distanceTo(st.position) / dt;
    this._prevPos = st.position.clone();
    this._spd = THREE.MathUtils.lerp(this._spd ?? 0, Math.min(spd, 90), 0.1);
    return {
      airspeed: this._spd, alt: st.position.y, heading: st.heading, pitch: st.pitch, roll: st.bank,
      mode: st.onDeck ? 'PARKED' : st.tilt > 1 ? 'CRUISE' : 'HOVER', motorsOn: st.rps > 0.5,
    };
  }

  // ------------------------------------------------------------------ quality & robustness

  /** Adaptive quality: step down when frames are slow, step up once if there is headroom. */
  _adapt(dt) {
    const P = this.perf;
    if (document.hidden) return;
    P.acc += dt; P.frames++;
    if (P.acc < 2) return;
    const ms = (P.acc / P.frames) * 1000;
    P.acc = 0; P.frames = 0;
    const i = QUALITY_ORDER.indexOf(this.R.quality);
    const base = THREE.MathUtils.clamp(this.baseFrameMs ?? 16.7, 6, 40);
    // Down only after sustained slow frames; back up again once a lighter part of the flight
    // is fast (a heavy city view must not leave the whole page blurry). At most a few
    // switches per session, so it can't oscillate.
    if (ms > Math.max(30, base * 1.6)) P.slow++; else P.slow = 0;
    if (ms < Math.min(14, base * 0.85)) P.fast++; else P.fast = 0;
    P.switches ??= 0;
    if (P.slow >= 3 && i > 0 && P.switches < 6) { this.setQuality(QUALITY_ORDER[i - 1]); P.slow = 0; P.switches++; }
    else if (P.fast >= 3 && i < QUALITY_ORDER.indexOf(this.initialQuality) && P.switches < 6) {
      this.setQuality(QUALITY_ORDER[i + 1]); P.fast = 0; P.switches++;
    }
    this.lastFrameMs = ms;
  }

  _bindContext() {
    this._lost = (e) => {
      e.preventDefault();
      this.stop();
      this.dispatchEvent(new Event('contextlost'));
    };
    this._restored = () => this.dispatchEvent(new Event('contextrestored'));
    this.canvas.addEventListener('webglcontextlost', this._lost);
    this.canvas.addEventListener('webglcontextrestored', this._restored);
  }

  dispose() {
    this.stop();
    removeEventListener('resize', this._onResize);
    this.canvas.removeEventListener('webglcontextlost', this._lost);
    this.canvas.removeEventListener('webglcontextrestored', this._restored);
    const textures = new Set();
    this.scene.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      const mats = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
      for (const m of mats) {
        for (const v of Object.values(m)) if (v && v.isTexture) textures.add(v);
        m.dispose();
      }
    });
    for (const t of textures) t.dispose();
    this.scene.environment?.dispose?.();
    this.scene.background?.dispose?.();
    this.clouds?.dispose();
    this.tiles?.dispose();
    this.R.dispose();
  }
}

export { CLOUDS };
