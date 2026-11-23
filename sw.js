// GMRS Helper service worker — caches the whole app (including manuals) for offline use.
const VERSION = 'd327b45ba0';
const CACHE = 'gmrs-' + VERSION;
const FILES = [["./", "97dbefeca8ef"], ["./app.js", "bb683c5ae505"], ["./db.js", "fcfb13a67f7b"], ["./icons/apple-touch-icon.png", "1776d9d737b3"], ["./icons/favicon-32.png", "91823b8fde87"], ["./icons/icon-192.png", "f79927b86151"], ["./icons/icon-512.png", "0cdccdd198bb"], ["./index.html", "97dbefeca8ef"], ["./lib.js", "8e8c75765666"], ["./manifest.webmanifest", "52fbd55710d9"], ["./robots.txt", "331ea9090db0"], ["./seed/data.gmrs.json", "4cf864e203a4"], ["./seed/manuals/seed-baofeng-dm-32uv/267ccccd-bb38-53c7-a5da-c6ec204fe61b.pdf", "092d6f1ff237"], ["./seed/manuals/seed-baofeng-uv-28-plus/3eb821a7-fd7e-5687-989a-7966d2c775f1.pdf", "23682eec5b0c"], ["./seed/manuals/seed-baofeng-uv-32/82595bd7-ce99-58c8-a639-3d0de5d6687e.img", "013b67880e3c"], ["./seed/manuals/seed-baofeng-uv-32/878c628d-7fe1-5056-bddb-06387f6a3a77.pdf", "c77f9038b3e7"], ["./seed/manuals/seed-baofeng-uv-5r/4853b833-29b7-572d-b7f7-43bb8ff8b282.pdf", "a9ede1ccf1df"], ["./seed/manuals/seed-baofeng-uv-5r-mini/e05021a4-d6f4-541e-bc68-a83a875d8b3f.pdf", "7f43a5eb140f"], ["./seed/manuals/seed-wouxun-kg-uv9px/63d1732c-3e91-5da1-b5ef-2602b20cbb3c.pdf", "b0d2b27fed12"], ["./seed/manuals/seed-wouxun-kg-uv9px/a330ce55-cc66-5406-a4b2-50ffc1a7c454.pdf", "c9e8b063b130"], ["./styles.css", "6c4da11b8789"], ["./vendor/jszip.min.js", "7f839b2d4688"], ["./vendor/pdfjs/pdf.min.mjs", "44ec6f011027"], ["./vendor/pdfjs/pdf.worker.min.mjs", "bd88805178a2"], ["./version.js", "fa6d4c0fbd39"]]; // [url, hash]
const MANIFEST_KEY = '__gmrs_manifest__';

async function broadcast(msg){ const cs = await self.clients.matchAll({includeUncontrolled:true, type:'window'}); cs.forEach(c=>c.postMessage(msg)); }

self.addEventListener('install', e => {
  e.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    // Reuse unchanged files from an older version so updates are small.
    let oldMan = {}, oldCache = null;
    for (const k of await caches.keys()) {
      if (k === CACHE || !k.startsWith('gmrs-')) continue;
      const c = await caches.open(k); const r = await c.match(MANIFEST_KEY);
      if (r) { oldMan = await r.json(); oldCache = c; }
    }
    let done = 0; const total = FILES.length;
    const queue = FILES.slice();
    async function worker(){
      while (queue.length) {
        const [url, hash] = queue.shift();
        const have = await cache.match(url);
        if (!have) {
          let resp = null;
          if (oldCache && oldMan[url] === hash) resp = await oldCache.match(url);
          if (!resp) { resp = await fetch(new Request(url, {cache:'reload'})); if (!resp.ok) throw new Error('Failed '+url); }
          await cache.put(url, resp);
        }
        done++; broadcast({type:'progress', cached:done, total});
      }
    }
    await Promise.all([worker(), worker(), worker()]);
    await cache.put(MANIFEST_KEY, new Response(JSON.stringify(Object.fromEntries(FILES))));
    if (!(await self.clients.matchAll({type:'window', includeUncontrolled:true})).length) self.skipWaiting();
  })());
});

self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== CACHE && k.startsWith('gmrs-')) await caches.delete(k);
    await self.clients.claim();
  })());
});

self.addEventListener('message', async e => {
  const d = e.data || {};
  if (d.type === 'skipWaiting') self.skipWaiting();
  if (d.type === 'status') {
    const cache = await caches.open(CACHE); let n = 0;
    for (const [url] of FILES) if (await cache.match(url)) n++;
    e.source && e.source.postMessage({type:'status', cached:n, total:FILES.length, version:VERSION});
  }
});

self.addEventListener('fetch', e => {
  const req = e.request; if (req.method !== 'GET') return;
  const url = new URL(req.url); if (url.origin !== location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    if (req.mode === 'navigate') {
      const r = await cache.match('./index.html'); if (r) return r;
      return fetch(req);
    }
    const hit = await cache.match(req, {ignoreSearch:true});
    if (hit) return hit;
    try { return await fetch(req); } catch (err) { return new Response('Offline', {status:503}); }
  })());
});
