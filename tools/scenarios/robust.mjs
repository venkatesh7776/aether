// Fallback page (no WebGL 2 path) and WebGL context loss → notice → restore (reload).
export default async function (page) {
  // 1. Fallback: forced with ?fallback=1 (same code path as a browser without WebGL 2).
  await page.goto('/?fallback=1');
  await page.waitFor(`document.documentElement.classList.contains('fallback') && !document.querySelector('.loader:not([hidden])')`, 20000);
  await page.wait(800);
  await page.shot('shots/e2e/fallback.png');
  console.log('  fallback canvas?', await page.eval(`!!document.querySelector('#stage canvas')`),
    'visible captions', await page.eval(`[...document.querySelectorAll('.beat')].filter((e) => getComputedStyle(e).visibility === 'visible').length`),
    'of', await page.eval(`document.querySelectorAll('.beat').length`));
  await page.eval(`window.scrollTo(0, document.body.scrollHeight * 0.4)`);
  await page.wait(600);
  await page.shot('shots/e2e/fallback-mid.png');

  // 2. Context loss on the real scene.
  await page.goto('/');
  await page.waitFor('window.__ready === true', 60000);
  await page.eval(`window.scrollTo(0, 1200)`);
  await page.wait(800);
  const y0 = await page.eval('scrollY');
  await page.eval(`(() => { window.__lost = JOBY.sm.renderer.getContext().getExtension('WEBGL_lose_context'); window.__lost.loseContext(); })()`);
  await page.wait(600);
  console.log('  notice', await page.eval(`document.querySelector('.notice').hidden ? 'hidden' : document.querySelector('.notice').textContent.trim()`), 'running', await page.eval('JOBY.sm.running'));
  await page.eval(`window.__lost.restoreContext()`);
  await page.waitFor('window.__ready === true && performance.getEntriesByType("navigation")[0].type === "reload"', 30000);
  await page.wait(1500);
  console.log('  after restore: reloaded, scrollY', await page.eval('scrollY'), 'was', y0);
}
