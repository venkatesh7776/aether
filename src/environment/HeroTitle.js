import * as THREE from 'three';

// The hero's giant "JOBY S4", drawn inside the 3D scene so it sits behind the aircraft and in
// front of the sky. It rides with the camera at a fixed depth (farther than the aircraft),
// is sized to the view every frame, and fades out as the flight begins.

const DEPTH = 48;          // metres in front of the camera (the aircraft is ~20 m away)

export class HeroTitle {
  constructor(camera, { text = 'JOBY S4', color = '#006dde' } = {}) {
    this.camera = camera;
    this.text = text;
    this.color = color;
    this.opacity = 1;
    this.mat = new THREE.MeshBasicMaterial({
      transparent: true, alphaTest: 0.35, depthWrite: true, fog: false, toneMapped: false,
    });
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), this.mat);
    this.mesh.name = 'hero-title';
    this.mesh.renderOrder = -10;
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.aspect = 1;
    camera.add(this.mesh);
    this.ready = this._draw();
  }

  async _draw() {
    const font = '700 600px "Inter Tight Variable", "Inter Tight", system-ui, sans-serif';
    try { await document.fonts.load(font, this.text); } catch { /* system fallback */ }
    const c = document.createElement('canvas');
    const ctx = c.getContext('2d');
    ctx.font = font;
    if ('letterSpacing' in ctx) ctx.letterSpacing = '-30px';
    const m = ctx.measureText(this.text);
    const pad = 40;
    const w = Math.ceil(m.actualBoundingBoxLeft + m.actualBoundingBoxRight) + pad * 2;
    const h = Math.ceil(m.actualBoundingBoxAscent + m.actualBoundingBoxDescent) + pad * 2;
    c.width = w; c.height = h;
    ctx.font = font;
    if ('letterSpacing' in ctx) ctx.letterSpacing = '-30px';
    ctx.fillStyle = this.color;
    ctx.textBaseline = 'alphabetic';
    ctx.fillText(this.text, pad + m.actualBoundingBoxLeft, pad + m.actualBoundingBoxAscent);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    tex.generateMipmaps = true;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    this.mat.map = tex;
    this.mat.needsUpdate = true;
    this.aspect = w / h;
  }

  /** k: 1 = fully shown (hero), 0 = gone. */
  update(k) {
    const cam = this.camera;
    this.mesh.visible = !!this.mat.map && k > 0.01;
    if (!this.mesh.visible) return;
    this.mat.opacity = k;
    this.mat.alphaTest = k > 0.5 ? 0.35 : 0.01;
    this.mat.depthWrite = k > 0.5;
    const viewH = 2 * DEPTH * Math.tan(THREE.MathUtils.degToRad(cam.fov) / 2);
    const viewW = viewH * cam.aspect;
    const w = Math.min(viewW * 0.66, viewH * 0.5 * this.aspect);
    this.mesh.scale.set(w, w / this.aspect, 1);
    this.mesh.position.set(0, viewH * (cam.aspect < 1 ? 0.06 : 0.2), -DEPTH);   // portrait: lower, so the aircraft still overlaps it
  }

  dispose() {
    this.camera.remove(this.mesh);
    this.mat.map?.dispose();
    this.mat.dispose();
    this.mesh.geometry.dispose();
  }
}
