// Deep links (#flight, #landing, #s4, #technology), same-document hash change, the header logo
// back to the top, and reduced-motion scrolling (run with --reduced for the last check).
export default async function (page) {
  for (const h of ['flight', 'landing', 's4', 'technology']) {
    await page.goto('about:blank');
    await page.goto('/#' + h);
    await page.waitFor('window.__ready === true', 60000);
    await page.wait(1800);
    const beat = await page.eval(`(() => { const b = [...document.querySelectorAll('.beat')].find((e) => getComputedStyle(e).visibility === 'visible' && +getComputedStyle(e).opacity > 0.5); return b ? (b.querySelector('h1,h2')?.textContent.trim() ?? '') : null; })()`);
    console.log(`  #${h}`, await page.eval(`JSON.stringify({ p: +JOBY.scroll.p.toFixed(3), scrollY: Math.round(scrollY), header: document.querySelector('[data-header]').classList.contains('show') })`), 'caption:', JSON.stringify(beat));
    await page.shot(`shots/e2e/link-${h}.png`);
  }
  // Same-document hash change (pasted link / back button).
  await page.eval(`location.hash = 'landing'`);
  await page.wait(3000);
  console.log('  hashchange → #landing p', await page.eval('JOBY.scroll.p.toFixed(3)'));
  // Header logo returns to the top (hero).
  await page.click('[data-nav=top]');
  await page.wait(3500);
  console.log('  logo click → p', await page.eval('JOBY.scroll.p.toFixed(3)'), 'header shown', await page.eval(`document.querySelector('[data-header]').classList.contains('show')`));
  // Hero CTA "Take the flight" scrubs to the first feature; pressing it again still works.
  await page.wait(1500);
  await page.click('.scroll-hint');
  await page.wait(3500);
  console.log('  hero CTA → p', await page.eval('JOBY.scroll.p.toFixed(3)'), 'hash', await page.eval('location.hash'));
  // Header pill links scroll to the content sections; the active one is highlighted.
  for (const id of ['#technology', '#dubai']) {
    await page.click(`.pill-links a[href="${id}"]`);
    await page.wait(2500);
    console.log(`  pill → ${id} top`, await page.eval(`Math.round(document.querySelector('${id}').getBoundingClientRect().top)`), 'active', await page.eval(`document.querySelector('.pill-links a.on')?.textContent`));
  }
  // Technology "Skip ahead" link lands on the noise section.
  await page.eval(`document.querySelector('#technology').scrollIntoView()`);
  await page.wait(800);
  await page.click('.tx-foot-r');
  await page.wait(2500);
  console.log('  skip ahead → #quiet top', await page.eval(`Math.round(document.querySelector('#quiet').getBoundingClientRect().top)`));
  // Scrolling: with reduced motion, progress follows the scrollbar immediately (no catch-up tween).
  await page.goto('/');
  await page.waitFor('window.__ready === true', 60000);
  await page.eval('window.scrollTo(0, JOBY.scroll.yFor(0.25))');
  await page.wait(120);
  console.log('  reduced motion', await page.eval(`matchMedia('(prefers-reduced-motion: reduce)').matches`), '· 120 ms after scrolling to 0.25 → p', await page.eval('JOBY.scroll.p.toFixed(3)'));
}
