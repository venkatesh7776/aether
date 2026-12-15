// Checks: hero pointer parallax moves the camera; wheel input scrolls smoothly (several frames,
// not one jump); the zoom aircraft's propeller sprite is playing.
export default async function (page) {
  await page.goto('/');
  await page.waitFor('window.__ready === true', 60000);
  await page.wait(3000);
  const cam = () => page.eval('JOBY.sm.camera.position.toArray().map(v => +v.toFixed(2)).join(",")');
  await page.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 720, y: 450 });
  await page.wait(1500);
  const c0 = await cam();
  await page.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 1400, y: 120 });
  await page.wait(2000);
  const c1 = await cam();
  console.log(`  parallax: camera ${c0} -> ${c1} ${c0 !== c1 ? 'MOVED' : 'STILL'}`);
  const ys = await page.eval(`(async () => {
    const out = [scrollY];
    window.dispatchEvent(new WheelEvent('wheel', { deltaY: 400, cancelable: true }));
    for (let i = 0; i < 6; i++) { await new Promise(r => requestAnimationFrame(r)); out.push(Math.round(scrollY)); }
    await new Promise(r => setTimeout(r, 1200)); out.push(Math.round(scrollY));
    return out;
  })()`);
  console.log(`  wheel 400px: scrollY ${ys.join(' → ')}`);
  const spin = await page.eval(`(async () => {
    const z = document.querySelector('.zoom');
    scrollTo(0, z.offsetTop + innerHeight * 0.5);
    for (let i = 0; i < 150 && !z.querySelector('canvas'); i++) await new Promise(r => setTimeout(r, 100));
    const c = z.querySelector('.zoom-fly canvas');
    if (!c) return 'no canvas (sprite ' + [...document.images].some(i => i.src.includes('s4-spin')) + ')';
    const sig = () => { const d = c.getContext('2d').getImageData(c.width * 0.62, c.height * 0.2, 200, 200).data; let s = 0; for (let i = 3; i < d.length; i += 4) s += d[i]; return s; };
    const a = sig(); await new Promise(r => setTimeout(r, 70)); const b = sig();
    return 'canvas ' + c.width + 'x' + c.height + ', frames ' + (a !== b ? 'CHANGING' : 'STATIC') + ', img left: ' + !!z.querySelector('.zoom-fly img');
  })()`);
  console.log('  zoom sprite: ' + spin);
}
