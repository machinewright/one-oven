// Writes the hash of every file the page needs into sw.js. With --check, only says whether they are up to date.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
const root = new URL('../', import.meta.url);
const dir = (d, ext) => readdirSync(new URL(d, root)).filter((f) => f.endsWith(ext)).map((f) => (d === './' ? f : d + f));
const files = ['index.html', 'style.css', ...dir('./', '.js').filter((f) => f !== 'sw.js'), ...dir('src/', '.js'), ...dir('fonts/', '.woff2')].sort();
const list = Object.fromEntries(files.map((f) => [f, createHash('sha256').update(readFileSync(new URL(f, root))).digest('hex')]));
const line = `const FILES = ${JSON.stringify(list, null, 1).replace(/\n\s*/g, '\n  ').replace(/\n {2}\}$/, '\n}')};`;
const sw = readFileSync(new URL('sw.js', root), 'utf8'), out = sw.replace(/const FILES = \{[^}]*\};/, line);
if (process.argv.includes('--check')) { if (sw !== out) { console.error('sw.js is out of date: run node scripts/stamp.js'); process.exit(1); } }
else if (sw !== out) writeFileSync(new URL('sw.js', root), out);
