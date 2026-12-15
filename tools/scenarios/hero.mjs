export default async function (page) {
  await page.goto('/');
  await page.waitFor('window.__ready === true', 60000);
  await page.wait(3200);
  await page.shot('shots/ui/hero.png');
  await page.eval(`JOBY.scroll.goTo(0.035, { instant: true })`);
  await page.wait(1500);
  await page.shot('shots/ui/hero-fade.png');
  console.log('quality', await page.eval('JOBY.sm.R.quality'));
}
