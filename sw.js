/* Service worker : réseau d'abord pour l'application (jamais de vieille version quand on est en ligne),
   cache d'abord pour les bibliothèques et polices, qui portent un numéro de version. */
const CACHE = 'flechettes-v10';
const LOCAL = ['./', './index.html', './manifest.json', './icon-192.png', './icon-512.png'];
const LIBS = [
  'https://unpkg.com/react@18.3.1/umd/react.production.min.js',
  'https://unpkg.com/react-dom@18.3.1/umd/react-dom.production.min.js',
  'https://unpkg.com/@babel/standalone@7.26.4/babel.min.js',
  'https://unpkg.com/peerjs@1.5.4/dist/peerjs.min.js',
  'https://unpkg.com/qrcode-generator@1.4.4/qrcode.js'
];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll([...LOCAL, ...LIBS])).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  // ne supprimer que les anciens caches de cette application (la caisse peut partager le même domaine)
  e.waitUntil(caches.keys().then(k => Promise.all(k.filter(n => n.startsWith('flechettes-') && n !== CACHE).map(n => caches.delete(n)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.hostname.endsWith('google.com') || u.hostname.endsWith('googleusercontent.com')) return;
  const garder = r => { if (r.ok || r.type === 'opaque') { const c = r.clone(); e.waitUntil(caches.open(CACHE).then(x => x.put(e.request, c))); } return r; };
  if (u.origin === location.origin) e.respondWith(caches.open(CACHE).then(c => fetch(e.request, { cache: 'no-cache' }).then(garder).catch(() => c.match(e.request, { ignoreSearch: true }).then(r => r || c.match('./index.html')))));
  else e.respondWith(caches.open(CACHE).then(c => c.match(e.request)).then(r => r || fetch(e.request).then(garder)));
});
