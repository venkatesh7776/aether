// UI pass: loader, hero, captions, parked panels and every content section (real scrolling).
export default async function (page) {
  await page.goto('/');
  await page.wait(700);
  await page.shot('shots/ui/00-loader.png');
  await page.waitFor('window.__ready === true', 60000);
  await page.wait(2600);
  await page.shot('shots/ui/01-hero.png');
  for (const [n, p] of [['01b-p14', 0.14], ['02-p25', 0.25], ['03-p35', 0.35], ['03b-p44', 0.44], ['04-p58', 0.58], ['05-p69', 0.69], ['06-p83', 0.83], ['06b-p90', 0.9], ['07-p95', 0.95]]) {
    await page.eval(`JOBY.scroll.goTo(${p}, { instant: true })`);
    await page.wait(2400);
    await page.shot(`shots/ui/${n}.png`);
  }
  const secs = ['.intro', '.zoom', '#technology', '#quiet', '#dubai', '.foot'];
  let i = 10;
  for (const s of secs) {
    // Scroll in steps so scroll-triggered animations fire as they would for a visitor.
    const target = await page.eval(`document.querySelector('${s}').getBoundingClientRect().top + scrollY`);
    const extra = s === '.intro' ? 'innerHeight * 0.9' : s === '.zoom' ? 'innerHeight * 1.3' : s === '#technology' ? 'innerHeight * 0.25' : '0';
    await page.eval(`(async () => { const to = ${target} + ${extra}; for (let k = 0; k < 12; k++) { scrollTo(0, scrollY + (to - scrollY) / 3); await new Promise(r => setTimeout(r, 60)); } scrollTo(0, to); })()`);
    await page.wait(1800);
    await page.shot(`shots/ui/${i++}-${s.replace(/[#.]/g, '')}.png`);
  }
  console.log('errors:', page.logs.filter((l) => /error|exception/i.test(l)).length);
}
