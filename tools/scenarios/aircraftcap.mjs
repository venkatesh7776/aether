export default async function (page) {
  await page.goto('/');
  await page.waitFor('window.__ready === true', 60000);
  for (const p of (process.env.PS ?? "0.4,0.445,0.49,0.535,0.585,0.62").split(",").map(Number)) {
    await page.eval(`JOBY.scroll.goTo(${p}, { instant: true })`);
    await page.wait(2500);
    await page.shot(`shots/e2e/cap-${p}.png`);
  }
}
