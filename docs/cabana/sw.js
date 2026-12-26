/* Guarda el programa en el equipo para que abra sin internet. Los datos no pasan por acá: los maneja app.js. */
const V = '3943c8f9f31f', ARCHIVOS = ["./", "app.js", "config.js", "estilo.css", "icono-192.png", "icono-512.png", "icono-mask.png", "icono.svg", "lib/lora-600.woff2", "lib/poppins-400.woff2", "lib/poppins-500.woff2", "lib/poppins-600.woff2", "lib/sql-wasm.js", "lib/sql-wasm.wasm", "lib/supabase.js", "lib/xlsx.js", "logo.svg", "manifest.webmanifest"];
self.addEventListener('install', e => e.waitUntil(caches.open('cabana-'+V).then(c => c.addAll(ARCHIVOS.map(u => new Request(u, {cache:'reload'})))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('cabana-') && k !== 'cabana-'+V).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => { const u = new URL(e.request.url); if(e.request.method !== 'GET' || u.origin !== location.origin) return;
  e.respondWith(caches.open('cabana-'+V).then(async c => (await c.match(e.request.mode === 'navigate' ? './' : e.request, {ignoreSearch:true})) || fetch(e.request))); });
