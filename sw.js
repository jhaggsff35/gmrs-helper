// GMRS Helper service worker — caches the whole app (including manuals) for offline use.
const VERSION = '53923aef39';
const CACHE = 'gmrs-' + VERSION;
const FILES = [["./", "5e2a1b98b312"], ["./app.js", "14825ea3d5a1"], ["./db.js", "fcfb13a67f7b"], ["./features.js", "e7c350167d72"], ["./gridcode.js", "149d5684bda6"], ["./gridui.js", "f6ce54b51a57"], ["./icons/apple-touch-icon.png", "1776d9d737b3"], ["./icons/favicon-32.png", "91823b8fde87"], ["./icons/icon-192.png", "f79927b86151"], ["./icons/icon-512.png", "0cdccdd198bb"], ["./index.html", "5e2a1b98b312"], ["./lib.js", "8e8c75765666"], ["./manifest.webmanifest", "a7b44ad80b09"], ["./morse.js", "92e4dbe395db"], ["./robots.txt", "331ea9090db0"], ["./seed/data.gmrs.json", "f5a4a6754a9b"], ["./seed/manuals/seed-baofeng-dm-32uv/267ccccd-bb38-53c7-a5da-c6ec204fe61b.pdf", "092d6f1ff237"], ["./seed/manuals/seed-baofeng-uv-28-plus/3eb821a7-fd7e-5687-989a-7966d2c775f1.pdf", "23682eec5b0c"], ["./seed/manuals/seed-baofeng-uv-32/35dd3f7b-104d-506a-b599-f961087f4321.csv", "9e6bcba10ce9"], ["./seed/manuals/seed-baofeng-uv-32/878c628d-7fe1-5056-bddb-06387f6a3a77.pdf", "c77f9038b3e7"], ["./seed/manuals/seed-baofeng-uv-32/f927beac-4578-5691-a928-474b4fe13e12.img", "45d4cab41c7e"], ["./seed/manuals/seed-baofeng-uv-5r/4853b833-29b7-572d-b7f7-43bb8ff8b282.pdf", "a9ede1ccf1df"], ["./seed/manuals/seed-baofeng-uv-5r/bbb55e92-1503-5969-ad11-fb7037c30101.csv", "2600d8144c39"], ["./seed/manuals/seed-baofeng-uv-5r-mini/c91b08a2-8bb3-51c9-a145-42d1c5a499a5.csv", "db9d8ce35686"], ["./seed/manuals/seed-baofeng-uv-5r-mini/e05021a4-d6f4-541e-bc68-a83a875d8b3f.pdf", "7f43a5eb140f"], ["./seed/manuals/seed-wouxun-kg-uv9px/63d1732c-3e91-5da1-b5ef-2602b20cbb3c.pdf", "b0d2b27fed12"], ["./seed/manuals/seed-wouxun-kg-uv9px/a330ce55-cc66-5406-a4b2-50ffc1a7c454.pdf", "c9e8b063b130"], ["./seed/manuals/seed-wouxun-kg-uv9px/db869808-be7b-5a01-b918-042082b443a6.csv", "ca15721a9899"], ["./styles.css", "933e0426e208"], ["./vendor/jszip.min.js", "7f839b2d4688"], ["./vendor/leaflet/leaflet.css", "a78371028241"], ["./vendor/leaflet/leaflet.js", "db49d009c841"], ["./vendor/pdfjs/pdf.min.mjs", "44ec6f011027"], ["./vendor/pdfjs/pdf.worker.min.mjs", "bd88805178a2"], ["./version.js", "8b4ea0e11013"]]; // [url, hash]
const MANIFEST_KEY = '__gmrs_manifest__';
const TILE_CACHE = 'tiles-gmrs-v1'; // not prefixed gmrs- so app updates keep the offline map
const SHELL = FILES.filter(([url]) => !url.includes('/seed/manuals/'));
const MANUALS = FILES.filter(([url]) => url.includes('/seed/manuals/'));

async function broadcast(msg){ const cs = await self.clients.matchAll({includeUncontrolled:true, type:'window'}); cs.forEach(c=>c.postMessage(msg)); }

function cacheKey(url){
  if (url === './' || url === './index.html') return './index.html';
  return url;
}

async function putFile(cache, url, resp){
  await cache.put(url, resp.clone());
  if (url === './' || url === './index.html') {
    await cache.put('./', resp.clone());
    await cache.put('./index.html', resp.clone());
  }
}

async function fillCache(cache, entries, oldCache, oldMan, progress){
  const queue = entries.slice();
  async function worker(){
    while (queue.length) {
      const [url, hash] = queue.shift();
      const key = cacheKey(url);
      const have = await cache.match(key);
      if (!have) {
        let resp = null;
        if (oldCache && oldMan[url] === hash) resp = await oldCache.match(key) || await oldCache.match(url);
        if (!resp) { resp = await fetch(new Request(url, {cache:'reload'})); if (!resp.ok) throw new Error('Failed '+url); }
        await putFile(cache, url, resp);
      }
      progress.done++; broadcast({type:'progress', cached:progress.done, total:progress.total});
    }
  }
  const n = Math.min(3, Math.max(1, entries.length));
  await Promise.all(Array.from({length:n}, worker));
}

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
    const progress = {done:0, total:FILES.length};
    // Cache the app shell first so a new version can start even while manuals finish.
    await fillCache(cache, SHELL, oldCache, oldMan, progress);
    await fillCache(cache, MANUALS, oldCache, oldMan, progress);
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
    for (const [url] of FILES) if (await cache.match(cacheKey(url))) n++;
    e.source && e.source.postMessage({type:'status', cached:n, total:FILES.length, version:VERSION});
  }
});

function isManual(pathname){ return pathname.includes('/seed/manuals/'); }
function isVendor(pathname){ return pathname.includes('/vendor/'); }
function isShellAsset(pathname){
  return pathname.endsWith('.js') || pathname.endsWith('.mjs') || pathname.endsWith('.css') || pathname.endsWith('.webmanifest') || pathname.endsWith('version.js') || pathname.endsWith('data.gmrs.json') || pathname.endsWith('.html') || pathname.endsWith('/');
}

async function networkFirst(req, cache, cacheAs){
  try {
    const r = await fetch(req);
    if (r && r.ok) {
      try { await cache.put(cacheAs || req, r.clone()); } catch {}
    }
    return r;
  } catch (err) {
    const hit = await cache.match(cacheAs || req, {ignoreSearch:true});
    if (hit) return hit;
    throw err;
  }
}

self.addEventListener('fetch', e => {
  const req = e.request; if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.hostname === 'basemap.nationalmap.gov') {
    // Map tiles: saved offline area first, then network (and keep what was viewed, so recent panning works offline too).
    e.respondWith((async () => {
      const tc = await caches.open(TILE_CACHE);
      const hit = await tc.match(req.url); if (hit) return hit;
      try { const r = await fetch(req); if (r.ok) { const n = (await tc.keys()).length; if (n < 4000) tc.put(req.url, r.clone()); } return r; }
      catch (err) { return new Response('', {status:504}); }
    })());
    return;
  }
  if (url.origin !== location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    if (req.mode === 'navigate') {
      try {
        const r = await fetch(req);
        if (r && r.ok) { try { await putFile(cache, './index.html', r); } catch {} }
        return r;
      } catch (err) {
        const cached = await cache.match('./index.html') || await cache.match('./');
        if (cached) return cached;
        return fetch(req);
      }
    }
    const path = url.pathname;
    // Manuals and vendor libraries stay cache-first so large files stay fast and offline.
    if (isManual(path) || isVendor(path) || path.includes('/icons/')) {
      const hit = await cache.match(req, {ignoreSearch:true});
      if (hit) return hit;
      try {
        const r = await fetch(req);
        if (r && r.ok) { try { await cache.put(req, r.clone()); } catch {} }
        return r;
      } catch (err) { return new Response('Offline', {status:503}); }
    }
    // App shell: network first when online so a newly shipped version is not stuck behind an old cache.
    if (isShellAsset(path) || path.endsWith('sw.js')) {
      try { return await networkFirst(req, cache, req); }
      catch (err) { return new Response('Offline', {status:503}); }
    }
    const hit = await cache.match(req, {ignoreSearch:true});
    if (hit) return hit;
    try { return await fetch(req); } catch (err) { return new Response('Offline', {status:503}); }
  })());
});
