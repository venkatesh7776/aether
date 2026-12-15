// Scroll tour: jumps to each story beat (instant) and screenshots it.
const P = (process.env.TOUR_P ?? '0,0.04,0.1,0.13,0.17,0.25,0.29,0.35,0.43,0.5,0.58,0.65,0.7,0.73,0.82,0.95,1').split(',').map(Number);
export default async function (page) {
  await page.goto('/');
  await page.waitFor('window.__ready === true', 60000);
  await page.wait(1500);
  for (const p of P) {
    await page.eval(`JOBY.scroll.goTo(${p}, { instant: true })`);
    await page.wait(Number(process.env.TOUR_WAIT ?? 1400));
    const info = await page.eval(`({ p: +JOBY.sm.p.toFixed(3), ac: JOBY.sm.ac.root.position.toArray().map(v => Math.round(v)), cam: JOBY.sm.camera.position.toArray().map(v => Math.round(v)), ms: JOBY.sm.lastFrameMs?.toFixed(1), q: JOBY.sm.R.quality })`);
    console.log('  ', JSON.stringify(info));
    await page.shot(`shots/tour/p${String(p).padEnd(5, '0')}.png`);
  }
}
