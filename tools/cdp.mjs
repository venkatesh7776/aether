// Minimal Chrome DevTools Protocol driver for end-to-end checks (no dependencies).
// Launches local headless Chrome against the dev server, runs a scenario script, prints the
// page console, saves screenshots.
//   node tools/cdp.mjs <scenario.mjs> [--w 1440 --h 900 --url http://127.0.0.1:5192/]
// A scenario exports `default async function (page)` and uses page.eval / page.shot /
// page.click / page.scroll / page.wait / page.waitFor / page.mouse.
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(`--${k}`); return i >= 0 ? args[i + 1] : d; };
const W = Number(opt('w', 1440)), H = Number(opt('h', 900));
const URL0 = opt('url', 'http://127.0.0.1:5192/');
const mobile = args.includes('--mobile');
const CHROME = '/Applications/Google Chrome 2.app/Contents/MacOS/Google Chrome';
const PORT = 9300 + Math.floor(Math.random() * 500);

const PROFILE = mkdtempSync(join(tmpdir(), 'aether-cdp-'));
const chrome = spawn(CHROME, [
  '--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${PROFILE}`,
  '--no-first-run', '--disable-extensions', '--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist',
  '--hide-scrollbars', `--window-size=${W},${H}`, 'about:blank',
], { stdio: ['ignore', 'ignore', 'pipe'] });

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let ws, id = 0;
const pending = new Map();
const listeners = [];
async function connect() {
  for (let i = 0; i < 60; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
      const pageT = list.find((t) => t.type === 'page');
      if (pageT) { ws = new WebSocket(pageT.webSocketDebuggerUrl); break; }
    } catch { /* not up yet */ }
    await wait(150);
  }
  await new Promise((r) => ws.addEventListener('open', r));
  ws.addEventListener('message', (m) => {
    const msg = JSON.parse(m.data);
    if (msg.id && pending.has(msg.id)) { const { res, rej } = pending.get(msg.id); pending.delete(msg.id); msg.error ? rej(new Error(msg.error.message)) : res(msg.result); }
    else for (const l of listeners) l(msg);
  });
}
const send = (method, params = {}) => new Promise((res, rej) => { const i = ++id; pending.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method, params })); });

const logs = [];
const page = {
  send,
  logs,
  async goto(url) {
    await send('Page.navigate', { url: /^(https?|about):/.test(url) ? url : URL0 + url.replace(/^\//, '') });
    await page.waitFor('document.readyState === "complete"', 20000);
  },
  async eval(expr) {
    const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value;
  },
  async waitFor(expr, timeout = 30000) {
    const t0 = Date.now();
    while (Date.now() - t0 < timeout) {
      try { if (await page.eval(`!!(${expr})`)) return true; } catch { /* page navigating */ }
      await wait(100);
    }
    throw new Error(`timeout waiting for ${expr}`);
  },
  wait,
  async shot(file) {
    const r = await send('Page.captureScreenshot', { format: 'png' });
    await writeFile(file, Buffer.from(r.data, 'base64'));
    console.log(`  shot → ${file}`);
  },
  async mouse(type, x, y, extra = {}) {
    await send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: type === 'mouseMoved' ? 0 : 1, pointerType: 'mouse', ...extra });
  },
  async clickAt(x, y) { await page.mouse('mouseMoved', x, y); await page.mouse('mousePressed', x, y); await page.mouse('mouseReleased', x, y); },
  async drag(x0, y0, x1, y1, steps = 12) {
    await page.mouse('mouseMoved', x0, y0); await page.mouse('mousePressed', x0, y0);
    for (let i = 1; i <= steps; i++) { await page.mouse('mouseMoved', x0 + ((x1 - x0) * i) / steps, y0 + ((y1 - y0) * i) / steps, { buttons: 1 }); await wait(16); }
    await page.mouse('mouseReleased', x1, y1);
  },
  /** Click the centre of the first element matching a CSS selector (real input events). */
  async click(sel) {
    const r = await page.eval(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return null; e.scrollIntoView({block:'nearest'}); const b = e.getBoundingClientRect(); return [b.left + b.width/2, b.top + b.height/2]; })()`);
    if (!r) throw new Error(`no element ${sel}`);
    await page.clickAt(r[0], r[1]);
  },
  async type(sel, text) {
    await page.click(sel);
    await send('Input.insertText', { text });
  },
  async cdp(method, params = {}) { return send(method, params); },
  async metrics() { await send('Performance.enable'); const r = await send('Performance.getMetrics'); return Object.fromEntries(r.metrics.map((m) => [m.name, m.value])); },
  async wheel(x, y, dy) { await send('Input.dispatchMouseEvent', { type: 'mouseWheel', x, y, deltaX: 0, deltaY: dy }); },
};

try {
  await connect();
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Log.enable');
  if (args.includes('--reduced')) await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  if (args.includes('--retina')) await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 2, mobile: false });
  if (mobile) {
    await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 2, mobile: true });
    await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  }
  listeners.push((m) => {
    if (m.method === 'Runtime.consoleAPICalled') logs.push(`[${m.params.type}] ${m.params.args.map((a) => a.value ?? a.description ?? '').join(' ')}`);
    if (m.method === 'Runtime.exceptionThrown') logs.push(`[exception] ${m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text}`);
    if (m.method === 'Log.entryAdded' && m.params.entry.level !== 'verbose') logs.push(`[${m.params.entry.level}] ${m.params.entry.text}`);
  });
  const scenario = await import(pathToFileURL(resolve(args[0])).href);
  await scenario.default(page);
} catch (e) {
  console.error('SCENARIO ERROR:', e.message);
  process.exitCode = 1;
} finally {
  const noise = /vite\] (connecting|connected)|Download the React|GPU stall due to ReadPixels/;
  const out = logs.filter((l) => !noise.test(l));
  console.log(`\n--- page console (${out.length}) ---\n${out.join('\n')}`);
  chrome.kill('SIGTERM');
  // Remove the throwaway browser profile once Chrome has exited (~40 MB a run).
  const clean = () => { try { rmSync(PROFILE, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* still in use; retried below */ } };
  chrome.once('exit', clean);
  setTimeout(clean, 3000).unref();
}
