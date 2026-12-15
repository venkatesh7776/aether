// Boot check: loads, reports readiness and timing, hero screenshot.
export default async function (page) {
  const t0 = Date.now();
  await page.goto('/');
  await page.waitFor('window.__ready === true', 60000);
  console.log(`  ready after ${Date.now() - t0} ms`);
  await page.wait(2500);
  console.log('  state', JSON.stringify(await page.eval(`({ q: JOBY.sm.R.quality, p: JOBY.scroll.p, loader: !!document.querySelector('.loader'), draw: JOBY.sm.renderer.info.render })`)));
  await page.shot('shots/e2e-hero.png');
}
