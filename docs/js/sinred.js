"use strict";
/* ============ Sin internet ============
   Como el programa de la cabaña: los datos quedan guardados en el equipo, el programa abre sin internet,
   los cambios hechos sin conexión se anotan en una cola y se suben solos, en orden, cuando vuelve la conexión.
   Si dos personas cambian lo mismo, queda el último cambio que llegó. */
const Red = {
  cola: [],          /* cambios pendientes de subir, en orden */
  fallidos: [],      /* cambios que el servidor rechazó (no por falta de internet) */
  fecha: null,       /* cuándo se bajaron los datos que tiene el equipo */
  sinConexion: false,
  ocupado: false,
  reloj: null,

  esDeRed(e) {
    if (!navigator.onLine) return true;
    const m = String(e?.message || e?.error_description || e || "");
    return /failed to fetch|networkerror|network request failed|load failed|fetcherror|err_internet|err_network|timeout|aborted|aborterror|sin internet|AuthRetryableFetchError/i.test(m) || e?.name === "AuthRetryableFetchError" || e?.name === "AbortError" || e?.status === 0;
  },
  /* Sin internet, o con cambios todavía en la cola (para respetar el orden): el cambio va a la cola */
  encolar() { return DB.modo === "nube" && (!navigator.onLine || this.sinConexion || this.cola.length > 0); },

  async iniciar() {
    this.cola = (await Cache.get("cola")) || [];
    this.fallidos = (await Cache.get("cola-fallidos")) || [];
    this.fecha = (await Cache.get("datos-fecha")) || null;
    const b = document.getElementById("redChip");
    if (b && DB.modo === "nube") { b.hidden = false; b.onclick = () => this.tocar(); }
    addEventListener("online", () => { this.sinConexion = false; this.programar(500); });
    addEventListener("offline", () => { this.sinConexion = true; this.pintar(); });
    setInterval(() => { if (document.visibilityState === "visible") this.sincronizar(); }, 300000);
    this.pintar();
  },
  programar(ms = 1500) { clearTimeout(this.reloj); this.reloj = setTimeout(() => this.sincronizar(), ms); },

  async anotar(op) {
    op.n = Date.now() + Math.random(); op.cuando = new Date().toISOString();
    this.cola.push(op);
    await Cache.set("cola", this.cola);
    this.pintar();
    if (navigator.onLine) this.programar();
  },

  /* ---------- Copia de los datos en el equipo ---------- */
  _t: null,
  guardarCopia(fecha) {
    if (DB.modo !== "nube") return;
    if (fecha) { this.fecha = fecha; Cache.set("datos-fecha", fecha); }
    clearTimeout(this._t);
    this._t = setTimeout(() => Cache.set("datos", JSON.parse(JSON.stringify(S.d))), 400);
  },
  async leerCopia() { return (await Cache.get("datos")) || null; },
  /* Archivos (fotos y PDF) guardados en el equipo: los que se cargaron sin internet y los que ya se miraron */
  async archivoLocal(bucket, path) { return (await Cache.get(`arch:${bucket}/${path}`)) || null; },
  async guardarArchivo(bucket, path, blob) { try { await Cache.set(`arch:${bucket}/${path}`, blob); } catch (e) {} },

  /* ---------- Subir la cola ---------- */
  async ejecutar(op) {
    const sb = DB.sb;
    const chequear = (r, que) => { if (r?.error) { const e = new Error(`${que}: ${r.error.message}`); e.red = this.esDeRed(r.error); throw e; } };
    if (op.op === "upsert") { for (let i = 0; i < op.filas.length; i += 200) chequear(await DB._r(() => sb.from(op.t).upsert(op.filas.slice(i, i + 200))), "No se pudo guardar"); }
    else if (op.op === "delete") chequear(await DB._r(() => sb.from(op.t).delete().eq("id", op.id)), "No se pudo borrar");
    else if (op.op === "subir") {
      const blob = await this.archivoLocal(op.bucket, op.path);
      if (!blob) return; /* ya no está en el equipo: nada para subir */
      chequear(await DB._r(() => sb.storage.from(op.bucket).upload(op.path, blob, { upsert: true, contentType: blob.type || "application/octet-stream" })), "No se pudo subir el archivo");
    }
    else if (op.op === "borrarArchivo") { await DB._r(() => sb.storage.from(op.bucket).remove([op.path])); await Cache.del(`arch:${op.bucket}/${op.path}`); }
  },
  async subirCola() {
    while (this.cola.length) {
      if (!navigator.onLine) throw Object.assign(new Error("Sin internet"), { red: true });
      const op = this.cola[0];
      try { await this.ejecutar(op); }
      catch (e) {
        if (e.red || this.esDeRed(e)) throw Object.assign(e, { red: true });
        /* El servidor lo rechazó: se aparta para no frenar el resto, y se avisa */
        this.fallidos.push({ ...op, error: e.message }); await Cache.set("cola-fallidos", this.fallidos);
        toast("Un cambio hecho sin internet no se pudo subir: " + e.message, 9000);
      }
      this.cola.shift(); await Cache.set("cola", this.cola); this.pintar();
    }
  },

  /* Sube lo pendiente y trae lo último. No recarga los datos si hay algo abierto (para no pisar lo que se está editando). */
  async sincronizar() {
    if (DB.modo !== "nube" || this.ocupado || !DB.usuario) return;
    if (!navigator.onLine) { this.sinConexion = true; this.pintar(); return; }
    this.ocupado = true; this.pintar();
    try {
      const habia = this.cola.length;
      if (habia) await DB.renovar(); /* el permiso pudo vencer mientras no había internet */
      await this.subirCola();
      const libre = !document.querySelector(".modal-bg") && !S.drawing && !S.editing && !document.querySelector(".cargando");
      if (libre) { await cargarDatos(); if (typeof dibujarLotes === "function") { dibujarLotes(); Infra.dibujar(); } refrescar(); }
      this.sinConexion = false;
      if (habia) toast(`Se ${habia === 1 ? "subió el cambio hecho" : `subieron los ${habia} cambios hechos`} sin internet`);
      await this.leerPendientes();
    } catch (e) {
      if (e.red || this.esDeRed(e)) this.sinConexion = true;
      else console.warn("sincronizar", e);
    } finally { this.ocupado = false; this.pintar(); }
  },
  /* Comprobantes cargados sin internet: se leen con IA cuando vuelve la conexión */
  async leerPendientes() {
    const ps = S.d.comprobantes.filter((c) => c.ia?.pendiente && c.estado !== "confirmado" && (c.archivos || []).length);
    for (const c of ps) { if (!navigator.onLine) return; await Comprobantes.leer(c, ps.length > 1 ? ` (${ps.indexOf(c) + 1} de ${ps.length})` : ""); }
    if (ps.length) { refrescar(); toast(`Se ${ps.length === 1 ? "leyó con IA el comprobante cargado" : `leyeron con IA los ${ps.length} comprobantes cargados`} sin internet. Revisalos en Comprobantes.`, 7000); }
  },

  /* ---------- Cartel de estado ---------- */
  texto() {
    const f = this.fecha ? new Date(this.fecha) : null;
    const cuando = f ? `${f.toLocaleDateString("es-AR", { day: "2-digit", month: "2-digit" })} ${f.toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit", hourCycle: "h23" })}` : "";
    const n = this.cola.length;
    if (this.ocupado) return { c: "sube", t: n ? `Subiendo ${n} ${n === 1 ? "cambio" : "cambios"}…` : "Actualizando…", corto: "…" };
    if (this.fallidos.length) return { c: "mal", t: `${this.fallidos.length} ${this.fallidos.length === 1 ? "cambio no se pudo subir" : "cambios no se pudieron subir"}`, corto: "!" };
    if (n) return { c: "falta", t: `${navigator.onLine && !this.sinConexion ? "Falta subir" : "Sin internet · falta subir"} ${n} ${n === 1 ? "cambio" : "cambios"}`, corto: String(n) };
    if (!navigator.onLine || this.sinConexion) return { c: "sin", t: `Sin internet${cuando ? ` · datos del ${cuando}` : ""}`, corto: "Sin señal" };
    return { c: "ok", t: "Al día", corto: "" };
  },
  pintar() {
    const b = document.getElementById("redChip"); if (!b || DB.modo !== "nube") return;
    const x = this.texto();
    b.className = "red-chip " + x.c; b.title = x.t;
    b.innerHTML = `<i></i><span class="red-txt">${esc(x.t)}</span>${x.corto ? `<span class="red-n">${esc(x.corto)}</span>` : ""}`;
    b.setAttribute("aria-label", x.t);
  },
  tocar() {
    if (this.fallidos.length) {
      modal(`<h4>Cambios que no se pudieron subir</h4><div class="small muted">Se hicieron sin internet y el servidor no los aceptó. Lo demás se subió bien.</div>
        <div class="col">${this.fallidos.map((f) => `<div class="small"><b>${esc(f.op === "upsert" ? "Guardar en " + f.t : f.op === "delete" ? "Borrar de " + f.t : f.op === "subir" ? "Subir un archivo" : f.op)}</b> · ${esc(new Date(f.cuando).toLocaleString("es-AR"))}<br><span class="muted">${esc(f.error)}</span></div>`).join("")}</div>
        <div class="pie"><button id="mNo">Cerrar</button><button class="primary" id="mOk">Entendido, borrar la lista</button></div>`, (m, close) => {
        m.querySelector("#mNo").onclick = close;
        m.querySelector("#mOk").onclick = async () => { this.fallidos = []; await Cache.set("cola-fallidos", []); close(); this.pintar(); };
      });
      return;
    }
    if (!navigator.onLine) { toast(this.texto().t + ". Podés seguir cargando: se sube solo cuando vuelva la conexión.", 6000); return; }
    this.sinConexion = false; this.sincronizar().then(() => toast(this.texto().t));
  },
};

/* ---------- Mapa para usar sin internet ----------
   Las imágenes satelitales que se van mirando quedan guardadas solas. Además se pueden bajar de una vez las de todos los lotes. */
const MapaSinRed = {
  CACHE: "agro-mapa",
  tile(lat, lng, z) { const n = 2 ** z, x = Math.floor(((lng + 180) / 360) * n), r = (lat * Math.PI) / 180, y = Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n); return [x, y]; },
  urls(zMax = 16) {
    const ls = S.d.lotes.filter((l) => l.geom); if (!ls.length) return [];
    const bb = turf.bbox(turf.featureCollection(ls.map((l) => turf.feature(l.geom))));
    const m = 0.01, [w, s, e, n] = [bb[0] - m, bb[1] - m, bb[2] + m, bb[3] + m];
    const out = [];
    for (let z = 12; z <= zMax; z++) {
      const [x0, y0] = this.tile(n, w, z), [x1, y1] = this.tile(s, e, z);
      for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) out.push(`https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}`);
    }
    return out;
  },
  async bajar() {
    if (!("caches" in window)) { toast("Este navegador no permite guardar el mapa."); return; }
    if (!navigator.onLine) { toast("Hace falta internet para bajar el mapa."); return; }
    const us = this.urls(16);
    if (!(await confirmar(`Se bajan ${us.length.toLocaleString("es-AR")} imágenes satelitales de la zona de los lotes (unos ${Math.round((us.length * 25) / 1024)} MB) para ver el mapa sin internet. Conviene hacerlo con wifi.`, "Bajar el mapa"))) return;
    const c = await caches.open(this.CACHE);
    const d = document.createElement("div"); d.className = "cargando"; d.innerHTML = `<div><span class="spin"></span><span id="msMsg">Bajando el mapa…</span></div>`; document.body.appendChild(d);
    let i = 0, ok = 0;
    const uno = async () => { while (i < us.length) { const u = us[i++]; try { if (!(await c.match(u))) { const r = await fetch(u, { mode: "cors" }); if (r.ok) { await c.put(u, r); ok++; } } else ok++; } catch (e) {} const m = d.querySelector("#msMsg"); if (m) m.textContent = `Bajando el mapa: ${i} de ${us.length}…`; } };
    try { await Promise.all([uno(), uno(), uno(), uno(), uno(), uno()]); localStorage.setItem("fc-mapa-sinred", new Date().toISOString()); toast(`Mapa guardado en este equipo (${ok} imágenes).`, 6000); }
    finally { d.remove(); }
  },
  texto() { try { const f = localStorage.getItem("fc-mapa-sinred"); return f ? `Mapa guardado el ${fechaAR(f.slice(0, 10))}.` : "El mapa todavía no se bajó entero en este equipo (se guarda lo que vas mirando)."; } catch (e) { return ""; } },
};
