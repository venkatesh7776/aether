import * as THREE from 'three';

// Vertical prism from a CCW (seen from above) polygon in (x, z), with facade UVs in metres:
// u = distance along the perimeter / tileW, v = height / tileH. Flat-shaded side faces (each
// edge gets its own vertices) so faceted towers keep crisp vertical edges. Optional top cap.

export function prismGeometry(pts, y0, y1, { tileW = 12, tileH = 12, cap = true, bottom = false, uOffset = 0 } = {}) {
  const pos = [], nrm = [], uv = [], idx = [];
  let perim = uOffset;
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const [ax, az] = pts[i], [bx, bz] = pts[(i + 1) % n];
    const len = Math.hypot(bx - ax, bz - az);
    if (len < 1e-6) continue;
    // Outward normal of a CCW polygon in the XZ plane (viewed from +Y, CCW means x→-z turn).
    const nx = (bz - az) / len, nz = -(bx - ax) / len;
    const base = pos.length / 3;
    const u0 = perim / tileW, u1 = (perim + len) / tileW;
    pos.push(ax, y0, az, bx, y0, bz, bx, y1, bz, ax, y1, az);
    for (let k = 0; k < 4; k++) nrm.push(nx, 0, nz);
    uv.push(u0, y0 / tileH, u1, y0 / tileH, u1, y1 / tileH, u0, y1 / tileH);
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    perim += len;
  }
  const addCap = (y, up) => {
    const contour = pts.map(([x, z]) => new THREE.Vector2(x, -z));
    const tris = THREE.ShapeUtils.triangulateShape(contour, []);
    const base = pos.length / 3;
    for (const [x, z] of pts) {
      pos.push(x, y, z);
      nrm.push(0, up ? 1 : -1, 0);
      uv.push(0.002, 0.002);          // roofs sample the texture corner (mullion colour)
    }
    for (const t of tris) {
      // Normal y of triangle (a, b, c) = (c - a) × (b - a) … pick the order that faces up/down.
      const [ax, az] = pts[t[0]], [bx, bz] = pts[t[1]], [cx, cz] = pts[t[2]];
      const ny = (bz - az) * (cx - ax) - (bx - ax) * (cz - az);
      const facesUp = ny > 0;
      if (facesUp === up) idx.push(base + t[0], base + t[1], base + t[2]);
      else idx.push(base + t[0], base + t[2], base + t[1]);
    }
  };
  if (cap) addCap(y1, true);
  if (bottom) addCap(y0, false);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  // Make sure the cap winding faces up regardless of the input orientation.
  return g;
}

/** Signed area in (x, z) — positive when the polygon runs CCW seen from +Y (x right, z down the page). */
export function signedArea(pts) {
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x0, z0] = pts[i], [x1, z1] = pts[(i + 1) % pts.length];
    a += x0 * z1 - x1 * z0;
  }
  return a / 2;
}

/** Ensure the winding prismGeometry expects (outward normals). */
export function orient(pts) {
  return signedArea(pts) < 0 ? pts.slice().reverse() : pts;
}

/** Regular polygon / rounded shapes helpers. */
export function ngon(cx, cz, r, n, rot = 0) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const a = rot + (i / n) * Math.PI * 2;
    out.push([cx + Math.cos(a) * r, cz + Math.sin(a) * r]);
  }
  return out;
}

export function chamferedRect(cx, cz, w, d, c) {
  const x0 = cx - w / 2, x1 = cx + w / 2, z0 = cz - d / 2, z1 = cz + d / 2;
  return [[x0 + c, z0], [x1 - c, z0], [x1, z0 + c], [x1, z1 - c], [x1 - c, z1], [x0 + c, z1], [x0, z1 - c], [x0, z0 + c]];
}
