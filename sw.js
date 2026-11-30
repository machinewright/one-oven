// Lets the page open without a connection. The network always comes first, so nobody is kept on an old version; only when it
// fails, or takes too long, does the saved copy answer. A copy is saved only if every file has the hash listed here, so
// half a deploy is never kept. FILES is written by scripts/stamp.js and checked by test/offline.test.js.
const FILES = {
  "app.js": "514bec91479ca71185201d6c8dfe00e0a055d2e4260c5b0463ffa72cfa457490",
  "cook.js": "0d612f6cd543a50058bdbb3abba421f227db2974667b0c80bd2f0007762073ff",
  "fonts/inter-latin-wght-normal.woff2": "3100e775e8616cd2611beecfa23a4263d7037586789b43f035236a2e6fbd4c62",
  "fonts/source-serif-4-latin-opsz-italic.woff2": "96e6393209728ab93c334ae739af8a040cd2006c82e8614d6465a8084db88f89",
  "fonts/source-serif-4-latin-opsz-normal.woff2": "f2ea9c12d2fe9bd3a9589b02ad2c0909da88f30938c91adc838c4f4098f9f9e0",
  "index.html": "51d331ba87c307d78edf793a566e6c4e36740553e3bf4d0353a9793844f3bc60",
  "offline.js": "bdd7b34049ad84312e0f5d4e0125694c882bbb8fb96d982ac9963148ae5cc279",
  "paste.js": "10365d61951e1e3831b9c6d0c452eb918168e04120c36d4838c7d3b4f2f399b6",
  "src/example.js": "f8d5c6158679af9d71d481c52496c360449c1491a2ab837c518522170861c093",
  "src/live.js": "b611011f078423a0768c20edadefc19c78ebee0dc1ef9b2a5cc6a0e6b222727b",
  "src/menu.js": "328ab1438c092ee5b57b83132cdb27a9767941047beb385cdf3d6c949b82970c",
  "src/plan.js": "31930e915d1dfbe7cd8031fe107587fea6e077d53ffefab1891c3e11e1a7e2c3",
  "src/recipe.js": "ecc460dc07fef1798ca1b464e9cfc357d00b6dfd2789b05363744c0d6886e485",
  "style.css": "83b6fa8c3a42ba37fbaa79cba7b6aaf7b59ee2ccc2e154ca46bec8f691a60f94",
  "worker.js": "24b3473df0d5b407567a5017df7c8725ca818c48fd5f0de5fa5820c85278df5f"
};
const PREFIX = 'one-oven-'; // caches belong to the whole machinewright.github.io: only touch our own
const WAIT = 4000;
const ROOT = new URL('./', self.location).href;
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
const NAME = (async () => PREFIX + hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(FILES)))).slice(0, 16))();

async function keepCopy() {
  const got = await Promise.all(Object.entries(FILES).map(async ([f, hash]) => {
    const r = await fetch(ROOT + f, { cache: 'reload' });
    const body = await r.clone().arrayBuffer();
    if (!r.ok || hex(await crypto.subtle.digest('SHA-256', body)) !== hash) throw new Error(`${f} is not the file this version was made with`);
    return [ROOT + f, r];
  }));
  const name = await NAME;
  try {
    const c = await caches.open(name);
    for (const [url, r] of got) await c.put(url, r);
  } catch (err) { await caches.delete(name); throw err; } // out of space: keep nothing rather than half
}
self.addEventListener('install', (e) => e.waitUntil(keepCopy().then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil((async () => {
  const name = await NAME;
  for (const k of await caches.keys()) if (k.startsWith(PREFIX) && k !== name) await caches.delete(k);
})()));

let offlineUntil = 0; // the page itself came from the copy: its scripts should too, without waiting for each
const fromNetwork = (req) => new Promise((yes, no) => {
  const t = setTimeout(() => no(new Error('timeout')), WAIT);
  fetch(req).then((r) => { clearTimeout(t); if (r.status >= 500) no(new Error(String(r.status))); else yes(r); }, (err) => { clearTimeout(t); no(err); });
});
async function answer(req, file) {
  const nav = req.mode === 'navigate';
  const copy = async () => (await caches.open(await NAME)).match(ROOT + file);
  if (!nav && Date.now() < offlineUntil) { const r = await copy(); if (r) return r; }
  try {
    const r = await fromNetwork(req);
    if (nav) offlineUntil = 0;
    return r;
  } catch {
    const r = await copy();
    if (r && nav) offlineUntil = Date.now() + 30000;
    return r ?? fetch(req);
  }
}
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || !u.href.startsWith(ROOT)) return;
  const file = u.href.slice(ROOT.length).replace(/[?#].*$/, '') || 'index.html';
  if (Object.hasOwn(FILES, file)) e.respondWith(answer(e.request, file));
});
