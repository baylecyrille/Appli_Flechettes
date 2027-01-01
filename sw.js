/* Service worker : réseau d'abord pour l'application (jamais de vieille version quand on est en ligne),
   cache d'abord pour les bibliothèques et polices, qui portent un numéro de version. */
const CACHE = 'flechettes-v11';
const LOCAL = ['./', './index.html', './manifest.json', './icon-192.png', './icon-512.png'];
const LIBS = [
  'https://unpkg.com/peerjs@1.5.4/dist/peerjs.min.js',
  'https://unpkg.com/qrcode-generator@1.4.4/qrcode.js'
];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(LOCAL).then(() => Promise.all(LIBS.map(u => c.add(u).catch(() => {}))))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  // ne supprimer que les anciens caches de cette application (la caisse peut partager le même domaine)
  e.waitUntil(caches.keys().then(k => Promise.all(k.filter(n => n.startsWith('flechettes-') && n !== CACHE).map(n => caches.delete(n)))).then(() => self.clients.claim()));
});
// réseau très lent : au bout de 4 secondes, on ouvre la version gardée sur l'appareil
const reseau = (q, c, garder) => {
  const gardee = () => c.match(q, { ignoreSearch: true }).then(r => r || (q.mode === 'navigate' ? c.match('./index.html') : undefined));
  const net = fetch(q, { cache: 'no-cache' }).then(garder);
  const lent = new Promise(ok => setTimeout(ok, 4000)).then(gardee).then(r => r || net);
  return Promise.race([net.catch(() => gardee().then(r => r || Response.error())), lent]);
};
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.hostname.endsWith('google.com') || u.hostname.endsWith('googleusercontent.com')) return;
  const garder = r => { if (r.ok || r.type === 'opaque') { const c = r.clone(); const p = caches.open(CACHE).then(x => x.put(e.request, c)).catch(() => {}); try { e.waitUntil(p); } catch (x) {} } return r; };
  if (u.origin === location.origin) e.respondWith(caches.open(CACHE).then(c => reseau(e.request, c, garder)));
  else e.respondWith(caches.open(CACHE).then(c => c.match(e.request)).then(r => r || fetch(e.request).then(garder)));
});
