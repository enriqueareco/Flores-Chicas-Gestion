/* Programa agrícola: guarda el programa y sus librerías en el equipo para que abra sin internet,
   y las imágenes del mapa que se van mirando. Los datos no pasan por acá: los maneja js/sinred.js.
   La versión y la lista de archivos (con un resumen de cada uno) las escribe herramientas/version_sw.py.
   Al actualizar solo se bajan los archivos que cambiaron. */
const V = 'fe91d71ab997', ARCHIVOS = [["./", "38caee8e65"], ["index.html", "38caee8e65"], ["manifest.webmanifest", "c8898fea7c"], ["icono.svg", "933d34415a"], ["icono-192.png", "c91411a89b"], ["icono-512.png", "db49043fe6"], ["css/app.css", "4985238cbc"], ["js/ambientes.js", "d3e6416953"], ["js/app.js", "f3241c0ac2"], ["js/asistente.js", "2edd3ee5b0"], ["js/auto.js", "ae04b744fa"], ["js/catalogo.js", "a38a17b1f1"], ["js/comprobantes.js", "323d18041a"], ["js/config.js", "1bbd4bbe79"], ["js/control.js", "529eaf514b"], ["js/db.js", "8f9a1f5d06"], ["js/hoja.js", "c02eb2ecda"], ["js/imagen.js", "633f89a605"], ["js/infra.js", "c6fdbed286"], ["js/inicio.js", "eb373b5376"], ["js/insumos.js", "aeba79ed68"], ["js/labores.js", "6e9c7a4e0c"], ["js/mapa.js", "9a3edfeca5"], ["js/ordenes.js", "12135eee33"], ["js/pedido.js", "5c5bb58286"], ["js/proveedores.js", "bac5d1d63b"], ["js/seguridad.js", "ec264cc9b5"], ["js/sinred.js", "2d358c2137"], ["js/tablas.js", "6977ed4ad0"]];
const LIBS = [
  "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.css",
  "https://cdnjs.cloudflare.com/ajax/libs/leaflet.draw/1.0.4/leaflet.draw.css",
  "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.js",
  "https://cdnjs.cloudflare.com/ajax/libs/leaflet.draw/1.0.4/leaflet.draw.js",
  "https://cdnjs.cloudflare.com/ajax/libs/Turf.js/6.5.0/turf.min.js",
  "https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js",
  "https://cdnjs.cloudflare.com/ajax/libs/proj4js/2.9.2/proj4.js",
  "https://unpkg.com/@tmcw/togeojson@5.8.1/dist/togeojson.umd.js",
  "https://unpkg.com/shpjs@4.0.4/dist/shp.js",
  "https://cdn.jsdelivr.net/npm/geotiff@2.1.3/dist-browser/geotiff.js",
  "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/dist/umd/supabase.js",
];
const APP = "agro-app-" + V, CLIBS = "agro-libs", MAPA = "agro-mapa";
const esLib = (u) => /^(cdnjs\.cloudflare\.com|unpkg\.com|cdn\.jsdelivr\.net|fonts\.googleapis\.com|fonts\.gstatic\.com)$/.test(u.hostname);
const esMapa = (u) => /(^|\.)arcgisonline\.com$|(^|\.)maptiles\.arcgis\.com$|^tiles\.maps\.eox\.at$|(^|\.)basemaps\.cartocdn\.com$/.test(u.hostname);

self.addEventListener("install", (e) => e.waitUntil((async () => {
  const c = await caches.open(APP);
  /* Cada archivo se guarda con su resumen: si no cambió desde la versión anterior, se copia de lo que ya está en el equipo */
  await Promise.all(ARCHIVOS.map(async ([u, h]) => {
    const clave = u + "?h=" + h;
    const viejo = await caches.match(clave);
    if (viejo) return c.put(clave, viejo);
    const r = await fetch(new Request(u, { cache: "reload" }));
    if (!r.ok) throw new Error("No se pudo bajar " + u);
    await c.put(clave, r);
  }));
  const l = await caches.open(CLIBS);
  await Promise.all(LIBS.map(async (u) => { if (!(await l.match(u))) { try { const r = await fetch(u, { mode: "cors" }); if (r.ok) await l.put(u, r); } catch (err) {} } }));
  await self.skipWaiting();
})()));

self.addEventListener("activate", (e) => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith("agro-app-") && k !== APP) await caches.delete(k);
  await self.clients.claim();
})()));

/* La página pregunta qué versión tiene, para recargarse solo cuando de verdad hay una nueva */
self.addEventListener("message", (e) => { if (e.data === "version" && e.source) e.source.postMessage({ tipo: "version", v: V }); });

/* Guarda una respuesta en la caché que corresponde, sin que una falla corte nada */
async function guardar(nombre, req, res) { try { if (res && (res.ok || res.type === "opaque")) await (await caches.open(nombre)).put(req, res.clone()); } catch (err) {} return res; }

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const u = new URL(req.url);
  /* El programa de la cabaña tiene su propio service worker */
  if (u.origin === location.origin && /\/cabana(\/|$)/.test(u.pathname)) return;
  if (u.origin === location.origin) {
    if (u.pathname.endsWith("/sw.js")) return;
    e.respondWith((async () => {
      const c = await caches.open(APP);
      const hit = await c.match(req.mode === "navigate" ? "./" : req, { ignoreSearch: true });
      if (hit) return hit;
      try { return await fetch(req); } catch (err) { return (await c.match("./", { ignoreSearch: true })) || Response.error(); }
    })());
    return;
  }
  if (esLib(u)) {
    e.respondWith((async () => (await caches.match(req, { cacheName: CLIBS })) || guardar(CLIBS, req, await fetch(req)))());
    return;
  }
  if (esMapa(u)) {
    /* Imágenes del mapa: primero las guardadas; si no, se bajan (con CORS para que ocupen poco) y se guardan */
    e.respondWith((async () => {
      const hit = await caches.match(req.url, { cacheName: MAPA }); if (hit) return hit;
      try { const r = await fetch(req.url, { mode: "cors" }); if (r.ok) return guardar(MAPA, req.url, r); } catch (err) {}
      return fetch(req);
    })());
  }
});
