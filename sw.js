// Lets the page open without a connection. The network always comes first, so nobody is kept on an old version; only when it
// fails, or takes too long, does the saved copy answer. A copy is saved only if every file has the hash listed here, so
// half a deploy is never kept. FILES is written by scripts/stamp.js and checked by test/offline.test.js.
const FILES = {
  "app.js": "d0c697c5f4ac9d894f5a96ece1c304980da754e642c0f7376454ba04f8b92f3c",
  "cook.js": "48e74150fb1fb8f8af4bba2a76cfbf06e4f7e2ea6bc174c67e2c3696e2fc66aa",
  "fonts/bricolage-grotesque-latin-opsz-normal.woff2": "a79fdb52d4a5c76552452f69202add96e287401fff03d3e8c0e38b4dcb5a99cd",
  "fonts/inter-latin-wght-normal.woff2": "3100e775e8616cd2611beecfa23a4263d7037586789b43f035236a2e6fbd4c62",
  "fonts/source-serif-4-latin-opsz-italic.woff2": "96e6393209728ab93c334ae739af8a040cd2006c82e8614d6465a8084db88f89",
  "fonts/source-serif-4-latin-opsz-normal.woff2": "f2ea9c12d2fe9bd3a9589b02ad2c0909da88f30938c91adc838c4f4098f9f9e0",
  "index.html": "b0d95b78d6b4c33ac73ea6b267c4719f91eb0d2cb0c27ed09c581d9fd456a673",
  "offline.js": "bdd7b34049ad84312e0f5d4e0125694c882bbb8fb96d982ac9963148ae5cc279",
  "paste.js": "10365d61951e1e3831b9c6d0c452eb918168e04120c36d4838c7d3b4f2f399b6",
  "scene.js": "1d23c4e079e781d55251fc37fa49df8d1f4a478adc294f10997b27fd3513d350",
  "src/example.js": "f8d5c6158679af9d71d481c52496c360449c1491a2ab837c518522170861c093",
  "src/kitchen.js": "45c2742cbf93af109b6eb81635b72a96b3dae3680ed45df68a36a5f0d639006d",
  "src/live.js": "b611011f078423a0768c20edadefc19c78ebee0dc1ef9b2a5cc6a0e6b222727b",
  "src/menu.js": "328ab1438c092ee5b57b83132cdb27a9767941047beb385cdf3d6c949b82970c",
  "src/plan.js": "31930e915d1dfbe7cd8031fe107587fea6e077d53ffefab1891c3e11e1a7e2c3",
  "src/recipe.js": "d64ed8cba0cdcb23b10923bf435d4d792fa01069973f748b684143325e84aa07",
  "style.css": "5f8782d17b2340f2c7672c5178793541bebff9370f5e28fa6baa2631a5244d94",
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
