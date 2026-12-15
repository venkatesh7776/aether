import * as THREE from 'three';

// Soft "sky occlusion" shadow directly under the aircraft (the darkening seen under real
// aircraft on overcast-lit ground). Complements the sharp sun shadow; fades out with height.

export class ContactShadow {
  constructor(scene, { width = 12.5, length = 9 } = {}) {
    const size = 256;
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const ctx = c.getContext('2d');
    const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    g.addColorStop(0, 'rgba(0,0,0,1)');
    g.addColorStop(0.35, 'rgba(0,0,0,0.55)');
    g.addColorStop(0.7, 'rgba(0,0,0,0.15)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
    const tex = new THREE.CanvasTexture(c);

    const geo = new THREE.PlaneGeometry(width, length);
    geo.rotateX(-Math.PI / 2);
    this.material = new THREE.MeshBasicMaterial({
      color: 0x000000, alphaMap: tex, transparent: true, depthWrite: false, opacity: 0.5,
      polygonOffset: true, polygonOffsetFactor: -4,
    });
    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.renderOrder = 1;
    this.mesh.userData.noShadow = true;
    scene.add(this.mesh);
  }

  /** position: aircraft root; groundY: surface height below it; yaw: heading angle; agl: wheels above surface. */
  update(position, groundY, yaw, agl) {
    const k = THREE.MathUtils.clamp(1 - agl / 14, 0, 1);
    this.mesh.visible = k > 0.01;
    this.mesh.position.set(position.x, groundY + 0.015, position.z);
    this.mesh.rotation.y = yaw;
    const s = 1 + (1 - k) * 0.6;
    this.mesh.scale.set(s, 1, s);
    this.material.opacity = 0.42 * k * k;
  }
}
