// Transparent cut-out of the aircraft for the zoom section's parallax (dev server only).
// The aircraft is rendered alone over black and over white; alpha comes from the difference,
// so the semi-transparent propeller discs keep their exact transparency.
import { writeFile } from 'node:fs/promises';
export default async function (page) {
  await page.goto('/');
  await page.waitFor('window.__ready === true', 60000);
  await page.eval(`JOBY.sm.viewOverride = { pos: [-15.5, 2.6, -11], tgt: [0, 1.9, 0], fov: 30 }; JOBY.scroll.goTo(0.02, { instant: true })`);
  await page.wait(2500);
  const url = await page.eval(`(async () => {
    const sm = JOBY.sm;
    sm.stop();
    sm.R.bloom = null;
    for (const o of sm.scene.children) if (o !== sm.ac.root && !o.isLight && o !== sm.camera && !(o.parent === sm.ac.root)) o.visible = false;
    sm.ac.root.visible = true;
    const shot = (r, g, b) => {
      sm.scene.background = sm.sky.fogColor.clone().setRGB(r, g, b);
      sm.R.render(sm.scene, sm.camera, { ...sm.sky.env, cloudsVisible: false }, 0);
      const c = document.createElement('canvas');
      c.width = sm.canvas.width; c.height = sm.canvas.height;
      const x = c.getContext('2d');
      x.drawImage(sm.canvas, 0, 0);
      return x.getImageData(0, 0, c.width, c.height);
    };
    const B = shot(0, 0, 0), W = shot(1, 1, 1);
    const n = B.data.length, out = new ImageData(B.width, B.height);
    const wb = [W.data[0] - B.data[0], W.data[1] - B.data[1], W.data[2] - B.data[2]];
    let minX = 1e9, minY = 1e9, maxX = 0, maxY = 0;
    for (let i = 0; i < n; i += 4) {
      let a = 0;
      for (let k = 0; k < 3; k++) a += 1 - (W.data[i + k] - B.data[i + k]) / wb[k];
      a = Math.min(1, Math.max(0, a / 3));
      if (a < 0.02) a = 0;
      for (let k = 0; k < 3; k++) out.data[i + k] = a > 0 ? Math.min(255, B.data[i + k] / a) : 0;
      out.data[i + 3] = Math.round(a * 255);
      if (a > 0) { const p = i / 4, X = p % B.width, Y = (p / B.width) | 0; minX = Math.min(minX, X); maxX = Math.max(maxX, X); minY = Math.min(minY, Y); maxY = Math.max(maxY, Y); }
    }
    const pad = 20;
    minX = Math.max(0, minX - pad); minY = Math.max(0, minY - pad); maxX = Math.min(B.width - 1, maxX + pad); maxY = Math.min(B.height - 1, maxY + pad);
    const full = document.createElement('canvas'); full.width = B.width; full.height = B.height;
    full.getContext('2d').putImageData(out, 0, 0);
    const w = maxX - minX + 1, h = maxY - minY + 1, s = Math.min(1, 1800 / w);
    const crop = document.createElement('canvas'); crop.width = Math.round(w * s); crop.height = Math.round(h * s);
    const cx = crop.getContext('2d'); cx.imageSmoothingQuality = 'high';
    cx.drawImage(full, minX, minY, w, h, 0, 0, crop.width, crop.height);
    return crop.toDataURL('image/png');
  })()`);
  await writeFile('public/renders/s4-cutout.png', Buffer.from(url.split(',')[1], 'base64'));
  console.log('cutout bytes', url.length * 0.75 | 0);
}
