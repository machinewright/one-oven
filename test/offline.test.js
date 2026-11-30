// The saved copy must be complete and current: follow every import, style, font and worker from index.html.
import test from 'node:test';
import assert from 'node:assert';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
const root = new URL('../', import.meta.url);
const read = (f) => readFileSync(new URL(f, root), 'utf8');
const listed = Object.fromEntries([...read('sw.js').matchAll(/^\s+"([^"]+)": "([0-9a-f]{64})"/gm)].map((m) => [m[1], m[2]]));

test('every file the page loads is in the saved copy', () => {
  const seen = new Set(), todo = ['index.html'];
  while (todo.length) {
    const f = todo.pop(); if (seen.has(f)) continue; seen.add(f);
    if (!/\.(html|js|css)$/.test(f)) continue;
    const found = [...read(f).matchAll(/(?:from |import\(|new URL\(|url\(|(?:src|href)=)\s*['"]?((?:\.{1,2}\/)?[\w./-]+\.(?:js|css|woff2))\b/g)].map((m) => m[1]);
    for (const r of found) { const p = new URL(r, new URL(f, 'http://x/')).pathname.slice(1); if (p !== 'sw.js') { assert.ok(existsSync(new URL(p, root)), `${f} -> ${p}`); todo.push(p); } }
  }
  assert.ok(seen.size >= 14, `only ${seen.size} files found`);
  for (const f of seen) assert.ok(listed[f], `${f} missing from sw.js`);
});
test('every hash in sw.js is that file’s', () => {
  assert.ok(Object.keys(listed).length > 10);
  for (const [f, h] of Object.entries(listed)) assert.equal(createHash('sha256').update(readFileSync(new URL(f, root))).digest('hex'), h, f);
  execFileSync('node', [new URL('scripts/stamp.js', root).pathname, '--check']);
});
