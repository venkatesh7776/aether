// Google tiles with an invalid key: the app must fall back to the code-built city and run normally.
export default async function (page) {
  await page.goto('/');
  await page.waitFor('window.__ready === true', 60000);
  await page.wait(1000);
  console.log('  tiles kept?', await page.eval('!!JOBY.sm.tiles'), 'geoKeys?', await page.eval('!!JOBY.sm.cine.geoKeys'), 'credit hidden', await page.eval(`document.querySelector('.map-credit').hidden`));
  await page.eval('JOBY.scroll.goTo(0.42, { instant: true })');
  await page.wait(1200);
  await page.shot('shots/e2e/tilesfail.png');
}
