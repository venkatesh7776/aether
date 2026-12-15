// Scroll through the cloud descent like a visitor (wheel-sized steps every frame for ~6 s) and
// report frame times and any quality changes.
export default async function (page) {
  await page.goto('/');
  await page.waitFor('window.__ready === true', 60000);
  await page.wait(2500);
  const m0 = await page.metrics();
  if (process.env.PROFILE) { await page.cdp('Profiler.enable'); await page.cdp('Profiler.setSamplingInterval', { interval: 500 }); await page.cdp('Profiler.start'); }
  const out = await page.eval(`(async () => {
    const off = ${JSON.stringify((process.env.OFF || '').split(','))};
    if (off.includes('clouds')) JOBY.sm.clouds.enabled = false;
    if (off.includes('glass')) document.querySelectorAll('.beat, .hud-steps').forEach(e => { e.style.backdropFilter = 'none'; e.style.webkitBackdropFilter = 'none'; });
    if (off.includes('bloom')) JOBY.sm.R.bloom = null;
    const R = JOBY.sm.R, gl = JOBY.sm.renderer.getContext(), orig = R.render.bind(R), gpu = [];
    if (${!!process.env.GPU}) R.render = (...a) => { gl.finish(); const t = performance.now(); const r = orig(...a); gl.finish(); gpu.push(performance.now() - t); return r; };
    const links = []; const gl2 = JOBY.sm.renderer.getContext(); const lp = gl2.linkProgram.bind(gl2);
    gl2.linkProgram = (prog) => { links.push(JOBY.scroll.p.toFixed(3) + ' ' + new Error().stack.split(String.fromCharCode(10)).slice(3, 8).map((l) => l.trim().split('/').pop()).join(' < ')); return lp(prog); };
    const progs0 = new Set(JOBY.sm.renderer.info.programs.map((x) => x.cacheKey));
    const sm = JOBY.sm, y0 = JOBY.scroll.yFor(0.03), y1 = JOBY.scroll.yFor(0.24);
    scrollTo(0, y0); await new Promise(r => setTimeout(r, 1500));
    const q = [sm.R.quality + '@' + sm.renderer.getPixelRatio()];
    const times = []; let last = performance.now(); const t0 = last;
    await new Promise((done) => {
      const f = (now) => {
        times.push(now - last); last = now;
        const k = Math.min(1, (now - t0) / 6000);
        scrollTo(0, y0 + (y1 - y0) * k);
        const cur = sm.R.quality + '@' + sm.renderer.getPixelRatio();
        if (cur !== q[q.length - 1].split(' ')[0]) q.push(cur + ' at p ' + JOBY.scroll.p.toFixed(2));
        if (k < 1) requestAnimationFrame(f); else done();
      };
      requestAnimationFrame(f);
    });
    times.shift();
    const g = [...gpu].sort((a, b) => a - b), gp = (x) => g.length ? g[Math.floor(x * (g.length - 1))].toFixed(1) : '-';
    const s = [...times].sort((a, b) => a - b), pct = (x) => s[Math.floor(x * (s.length - 1))].toFixed(1);
    window.__links = links;
    window.__newProgs = JOBY.sm.renderer.info.programs.filter((x) => !progs0.has(x.cacheKey)).map((x) => x.name + ' | ' + x.cacheKey.slice(0, 160));
    return 'links ' + links.length + ' · frames ' + times.length + ' · median ' + pct(0.5) + ' ms · p90 ' + pct(0.9) + ' · max ' + pct(1) + ' · render median ' + gp(0.5) + ' p90 ' + gp(0.9) + ' ms · quality ' + q.join(' → ');
  })()`);
  if (process.env.LINKS) console.log((await page.eval('window.__newProgs')).join('\n'));
  const m1 = await page.metrics();
  if (process.env.PROFILE) {
    const { profile } = await page.cdp('Profiler.stop');
    const self = new Map(), byId = new Map(profile.nodes.map((n) => [n.id, n]));
    const dt = profile.timeDeltas, total = {};
    profile.samples.forEach((id, i) => { const n = byId.get(id); const k = `${n.callFrame.functionName || '(anon)'} ${n.callFrame.url.split('/').pop()}:${n.callFrame.lineNumber + 1}`; self.set(k, (self.get(k) || 0) + (dt[i] || 0)); });
    const top = [...self].sort((a, b) => b[1] - a[1]).slice(0, 14);
    console.log('  top self time (ms):\n' + top.map(([k, v]) => '    ' + (v / 1000).toFixed(0).padStart(6) + '  ' + k).join('\n'));
  }
  const d = (k) => ((m1[k] - m0[k]) * 1000).toFixed(0);
  console.log('  ' + out.replace(/ → medium@[0-9.]+ at p [0-9.]+(?= →| ·|$)/g, (x, i) => x));
  console.log(`  main thread over the run (ms): script ${d('ScriptDuration')} · layout ${d('LayoutDuration')} · style ${d('RecalcStyleDuration')} · task ${d('TaskDuration')}`);
}
