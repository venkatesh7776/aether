// Spinning-propeller sprite for the zoom section (dev server only). Same view and alpha method as
// cutout.mjs, rendered FRAMES times as the rotors turn through one blade spacing (72°, so the loop
// is seamless). Each frame averages SUB rotor positions for a touch of real motion blur.
// Frames go to the scratch dir given by OUT; tools/sprite.py packs them into one WebP sheet.
import { writeFile, mkdir } from 'node:fs/promises';
const OUT = process.env.OUT, FRAMES = +(process.env.FRAMES || 10), SUB = 4;
export default async function (page) {
  await mkdir(OUT, { recursive: true });
  await page.goto('/');
  await page.waitFor('window.__ready === true', 60000);
  await page.eval(`JOBY.sm.viewOverride = { pos: [-15.5, 2.6, -11], tgt: [0, 1.9, 0], fov: 30 }; JOBY.scroll.goTo(0.02, { instant: true })`);
  await page.wait(2500);
  const box = await page.eval(`(() => {
    const sm = JOBY.sm;
    sm.stop();
    sm.R.bloom = null;
    for (const o of sm.scene.children) if (o !== sm.ac.root && !o.isLight && o !== sm.camera) o.visible = false;
    sm.ac.root.visible = true;
    const units = sm.ac.units ?? sm.ac.model?.units;
    for (const u of units) { u.base ??= u.angle; u.rps = u.rpsTarget = 6.2; }
    const grab = (r, g, b) => {
      sm.scene.background = sm.sky.fogColor.clone().setRGB(r, g, b);
      sm.R.render(sm.scene, sm.camera, { ...sm.sky.env, cloudsVisible: false }, 0);
      const c = document.createElement('canvas'); c.width = sm.canvas.width; c.height = sm.canvas.height;
      const x = c.getContext('2d'); x.drawImage(sm.canvas, 0, 0);
      return x.getImageData(0, 0, c.width, c.height);
    };
    window.__frame = (k) => {
      let B, W, n;
      for (let j = 0; j < ${SUB}; j++) {
        for (const u of units) { u.angle = u.base + u.spinDir * ((k + j / ${SUB}) / ${FRAMES}) * (Math.PI * 2 / 5); u.update(0); }
        sm.ac.root.updateMatrixWorld(true);
        const b = grab(0, 0, 0), w = grab(1, 1, 1);
        if (!B) { n = b.data.length; B = new Float32Array(n); W = new Float32Array(n); }
        for (let i = 0; i < n; i++) { B[i] += b.data[i] / ${SUB}; W[i] += w.data[i] / ${SUB}; }
      }
      const out = new ImageData(sm.canvas.width, sm.canvas.height);
      const wb = [W[0] - B[0], W[1] - B[1], W[2] - B[2]];   // empty background: black vs white as rendered
      for (let i = 0; i < n; i += 4) {
        let a = 0;
        for (let c = 0; c < 3; c++) a += 1 - (W[i + c] - B[i + c]) / wb[c];
        a = Math.min(1, Math.max(0, a / 3));
        if (a < 0.02) a = 0;
        for (let c = 0; c < 3; c++) out.data[i + c] = a > 0 ? Math.min(255, B[i + c] / a) : 0;
        out.data[i + 3] = Math.round(a * 255);
      }
      const c = document.createElement('canvas'); c.width = out.width; c.height = out.height;
      c.getContext('2d').putImageData(out, 0, 0);
      return c.toDataURL('image/png');
    };
    return [sm.canvas.width, sm.canvas.height];
  })()`);
  for (let k = 0; k < FRAMES; k++) {
    const url = await page.eval(`window.__frame(${k})`);
    await writeFile(`${OUT}/f${String(k).padStart(2, '0')}.png`, Buffer.from(url.split(',')[1], 'base64'));
  }
  console.log('frames', FRAMES, 'at', box.join('×'));
}
