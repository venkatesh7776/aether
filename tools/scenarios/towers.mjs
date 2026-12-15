// Capture the city's tower obstacles (seeded, deterministic) for tests/flight.test.mjs.
import { writeFile } from 'node:fs/promises';
export default async function (page) {
  await page.goto('/');
  await page.waitFor('window.__ready === true', 60000);
  const towers = await page.eval('JOBY.sm.city.world.towers.map(t => [Math.round(t.x * 10) / 10, Math.round(t.z * 10) / 10, Math.round(t.r * 10) / 10, Math.round(t.h * 10) / 10])');
  await writeFile('tests/fixtures/towers.json', JSON.stringify({ note: 'Captured from DubaiWorld (vendor, seeded) by tools/scenarios/towers.mjs: [x, z, r, h]', towers }));
  console.log(`  ${towers.length} towers captured`);
}
