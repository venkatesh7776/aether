// Mobile (touch, 390×844 @2x): hero, feature captions, the parked spec panel, the content sections.
export default async function (page) {
  await page.goto('/');
  await page.waitFor('window.__ready === true', 60000);
  await page.wait(1500);
  console.log('  quality', await page.eval('JOBY.sm.R.quality'), 'dpr', await page.eval('devicePixelRatio'), 'pixelRatio', await page.eval('JOBY.sm.renderer.getPixelRatio()'));
  await page.shot('shots/e2e/m-hero.png');
  for (const [p, name] of [[0.25, 'speed'], [0.35, 'noise'], [0.58, 'tilt'], [0.7, 'landing'], [0.83, 'specs'], [0.95, 'safety']]) {
    await page.eval(`JOBY.scroll.goTo(${p}, { instant: true })`);
    await page.wait(1500);
    await page.shot(`shots/e2e/m-${name}.png`);
  }
  await page.eval(`document.getElementById('technology').scrollIntoView()`);
  await page.wait(1200);
  await page.shot('shots/e2e/m-technology.png');
  console.log('  overflow-x', await page.eval('document.documentElement.scrollWidth > innerWidth'), 'frame ms', await page.eval('JOBY.sm.lastFrameMs'));
}
