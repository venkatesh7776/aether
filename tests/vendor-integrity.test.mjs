// The Joby S4 model and city are reused from SKYLINE SHIFT without modification.
// This test proves it: every vendor file must match the manifest recorded when it was copied,
// and (when the original project is present) the original file byte for byte.
// Run: node tests/vendor-integrity.test.mjs
import { createHash } from 'node:crypto';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const vendor = resolve(here, '../src/vendor/skyline');
const original = resolve(here, '../../SKYLINE SHIFT copy/src');
const manifest = readFileSync(join(here, 'vendor.sha256'), 'utf8').trim().split('\n').map((l) => {
  const [hash, file] = l.split(/\s+/);
  return { hash, file: file.replace(/^\.\//, '') };
});

let fail = 0;
const sha = (p) => createHash('sha256').update(readFileSync(p)).digest('hex');
for (const { hash, file } of manifest) {
  const h = sha(join(vendor, file));
  const okManifest = h === hash;
  let note = '';
  if (existsSync(join(original, file))) note = sha(join(original, file)) === h ? 'matches original' : 'DIFFERS FROM ORIGINAL';
  const ok = okManifest && !note.startsWith('DIFFERS');
  if (!ok) fail++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${file}  ${okManifest ? '' : '(manifest mismatch) '}${note}`);
}
console.log(`\nvendor-integrity: ${manifest.length - fail} passed, ${fail} failed`);
if (fail) process.exit(1);
