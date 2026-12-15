// Render the fallback poster from the real scene (hero frame, page UI hidden) → shots/poster-raw.png,
// then convert to public/fallback.jpg.
export default async function (page) {
  await page.goto('/');
  await page.waitFor('window.__ready === true', 60000);
  await page.eval(`document.querySelectorAll('.story, .site-header, .map-credit, .haze').forEach((e) => (e.style.display = 'none'))`);
  await page.wait(2500);
  await page.shot('shots/poster-raw.png');
}
