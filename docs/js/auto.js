"use strict";
/* ============ Búsqueda automática de facturas ============
   Una tarea programada abre las páginas de los proveedores en el navegador de la app de Claude,
   donde Alberto ya inició sesión. Desde esa pestaña baja los PDF y se los pasa al programa con
   postMessage: el archivo va directo de una pestaña a la otra, sin pasar por ningún otro lado.
   El programa solo acepta archivos de pestañas que abrió él mismo (con un clic) y que están en la página
   esperada del proveedor. Las facturas quedan como borrador para revisar. */
const Auto = {
  /* Páginas de clientes de los proveedores */
  PORTALES: [
    { clave: "baya", nombre: "Baya Casal", proveedor: "Baya Casal", url: "https://extranet.ebayacasal.com.ar/ctacteA/" },
    { clave: "ceres", nombre: "Ceres Tolvas", proveedor: "Ceres Tolvas", url: "https://www.redcerestolvas.com.ar/soycliente/comprobantes.php?cuenta=&cliente=&cuit=&domicilio=&localidad=" },
    { clave: "agrolob", nombre: "Agronomía Lobería", proveedor: "Agronomia Loberia", url: "https://agronomialoberia.agrosistemasweb.com.ar/as/report" },
  ],
  ventanas: new Map(), /* ventana abierta por el programa → origen esperado */
  /* Abre la página de un proveedor en una pestaña nueva. Solo esas pestañas pueden pasarle archivos al programa. */
  abrir(clave) {
    const p = this.PORTALES.find((x) => x.clave === clave); if (!p) return false;
    const w = window.open(p.url, "_blank"); if (!w) { toast("El navegador bloqueó la pestaña nueva."); return false; }
    this.ventanas.set(w, { origen: new URL(p.url).origin, portal: p });
    return true;
  },
  /* Panel con un botón por proveedor (la tarea diaria los toca para abrir cada página) */
  /* Última vez que se revisó cada página (en este navegador) */
  ultimas() { try { return JSON.parse(localStorage.getItem("fc-ultima-busqueda") || "{}"); } catch (e) { return {}; } },
  panel() {
    const ult = this.ultimas();
    const hace = (iso) => { if (!iso) return "nunca"; const d = Math.floor((Date.now() - new Date(iso)) / 864e5); return d === 0 ? "hoy" : d === 1 ? "ayer" : `hace ${d} días`; };
    modal(`<h4>🌐 Facturas en las páginas de los proveedores</h4>
      <div class="small muted">Claude revisa estas páginas cuando trabajás con él desde la app de la computadora: abre cada una en una pestaña nueva, baja las facturas nuevas y quedan en Comprobantes para revisar. Tenés que haber entrado antes a cada página en este navegador.</div>
      <div class="col">${this.PORTALES.map((p) => `<button data-portal="${p.clave}" id="auto-${p.clave}">Abrir ${esc(p.nombre)} <span class="small muted">· revisada ${hace(ult[p.clave])}</span></button>`).join("")}</div>
      <div class="pie"><button id="mNo">Cerrar</button></div>`, (m, close) => {
      m.querySelector("#mNo").onclick = close;
      m.querySelectorAll("[data-portal]").forEach((b) => (b.onclick = () => { if (Auto.abrir(b.dataset.portal)) b.textContent = "✓ " + b.textContent.replace(/^✓ /, ""); }));
    });
  },
  /* Comprobantes bajados de la web que Alberto eliminó: no se vuelven a bajar.
     Se guardan en un archivo del depósito, así vale desde cualquier aparato. */
  DESC: "_auto/descartados.json",
  _desc: null,
  async descartados() {
    if (this._desc) return this._desc;
    try { const b = await DB.bajar("comprobantes", this.DESC); this._desc = b ? JSON.parse(await b.text()) : []; } catch (e) { this._desc = []; }
    return this._desc;
  },
  async descartar(c) {
    const arch = (c.archivos || []).find((a) => a.fuente || a.ref); if (c.origen !== "web" || !arch) return;
    const l = await this.descartados();
    l.push({ fuente: arch.fuente || null, ref: arch.ref || null, numero: c.numero || null, proveedor_id: c.proveedor_id || null, tipo: c.tipo, fecha: c.fecha || null, eliminado: new Date().toISOString() });
    this._desc = l;
    try { await DB.subir("comprobantes", this.DESC, new Blob([JSON.stringify(l)], { type: "application/json" })); } catch (e) { console.warn("No se pudo guardar la lista de descartados", e); }
  },
  faltan(portal, items, desc = []) {
    const dig = (x) => soloDig(x).replace(/^0+/, "");
    const prov = buscarProveedor(portal.proveedor, null);
    const fuera = (it) => desc.some((d) => (it.ref && d.ref === it.ref && d.fuente === portal.nombre) || (prov && it.numero && d.proveedor_id === prov.id && mismoNumeroComp(d.numero, it.numero)));
    return items.filter((it) => !fuera(it) && !S.d.comprobantes.some((c) => (it.ref && (c.archivos || []).some((a) => a.ref === it.ref && a.fuente === portal.nombre)) || (prov && it.numero && c.proveedor_id === prov.id && dig(c.numero) && dig(c.numero) === dig(it.numero))));
  },
  async sha256(bytes) { const h = await crypto.subtle.digest("SHA-256", bytes); return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, "0")).join(""); },
  tipoDe(bytes, nombre) {
    const s = String.fromCharCode(...bytes.slice(0, 5));
    if (s.startsWith("%PDF")) return "application/pdf";
    if (bytes[0] === 0xff && bytes[1] === 0xd8) return "image/jpeg";
    if (bytes[0] === 0x89 && s.slice(1, 4) === "PNG") return "image/png";
    return null;
  },
  /* Carga una tanda de archivos de un proveedor. Cada uno: { nombre, datos (ArrayBuffer), ref, numero?, fecha? }
     No carga dos veces lo mismo: mismo archivo, misma referencia en la página, o mismo proveedor, tipo y número. */
  async recibir({ fuente, proveedor, archivos }) {
    const res = { fuente, nuevos: [], repetidos: [], errores: [] };
    const dig = (x) => soloDig(x).replace(/^0+/, "");
    const mismo = (c, pid, num, tipo) => c.proveedor_id === pid && dig(num) && dig(c.numero) === dig(num) && (!tipo || c.tipo === tipo);
    const prov = proveedor ? buscarProveedor(proveedor, null) : null;
    for (const f of (archivos || []).slice(0, 60)) {
      const nombre = String(f.nombre || "factura.pdf").slice(0, 120);
      try {
        const bytes = new Uint8Array(f.datos || []);
        if (!bytes.length) throw new Error("archivo vacío");
        if (bytes.length > 15 * 1048576) throw new Error("archivo de más de 15 MB");
        const tipo = this.tipoDe(bytes, nombre);
        if (!tipo) throw new Error("no es un PDF ni una imagen (¿se venció la sesión y bajó una página de ingreso?)");
        const hash = await this.sha256(bytes);
        const ya = S.d.comprobantes.find((c) => (c.archivos || []).some((a) => a.hash === hash || (f.ref && a.ref === f.ref && a.fuente === fuente)))
          || (prov && f.numero ? S.d.comprobantes.find((c) => mismo(c, prov.id, f.numero)) : null);
        if (ya) { res.repetidos.push({ nombre, numero: ya.numero || f.numero || null }); continue; }
        const c = { id: uid(), tipo: "factura", tipo_sugerido: "factura", estado: "borrador", origen: "web", items: [], archivos: [], mueve_stock: false, moneda: "ARS", proveedor_id: prov?.id || null,
          notas: `Bajada automáticamente de la página de ${fuente} el ${fechaAR(hoy())}.` };
        const ext = tipo === "application/pdf" ? "pdf" : tipo === "image/png" ? "png" : "jpg";
        const path = `${c.id}/1.${ext}`;
        await DB.subir("comprobantes", path, new Blob([bytes], { type: tipo }));
        c.archivos.push({ path, tipo, nombre, fuente, ref: f.ref || null, hash, bajada: new Date().toISOString() });
        await guardar("comprobantes", c);
        await Comprobantes.leer(c);
        /* Ya estaba cargada de otra forma (foto, a mano): se descarta la copia nueva */
        const dup = c.proveedor_id && c.numero ? S.d.comprobantes.find((x) => x.id !== c.id && mismo(x, c.proveedor_id, c.numero, c.tipo)) : null;
        if (dup) { await borrar("comprobantes", c.id); try { await DB.borrarArchivo("comprobantes", path); } catch (e) {} res.repetidos.push({ nombre, numero: c.numero }); continue; }
        const r = { nombre, proveedor: c.proveedor_nombre || proveedor, numero: c.numero, fecha: c.fecha, total: c.total, moneda: c.moneda, tipo: c.tipo };
        if (c.ia_error) res.errores.push({ nombre, error: "Se cargó, pero la IA no pudo leerla: " + c.ia_error });
        res.nuevos.push(r);
      } catch (e) { res.errores.push({ nombre, error: e.message }); }
    }
    refrescar();
    return res;
  },
};

/* Recibe los archivos que manda la pestaña del proveedor: solo de pestañas que abrió el programa y desde la página esperada */
window.addEventListener("message", async (ev) => {
  const m = ev.data;
  if (!m || (m.tipo !== "fc-facturas" && m.tipo !== "fc-consultar")) return;
  const v = Auto.ventanas.get(ev.source);
  const responder = (x) => { try { ev.source?.postMessage({ tipo: "fc-resultado", id: m.id, ...x }, ev.origin); } catch (e) {} };
  if (!v || v.origen !== ev.origin) return;
  /* Antes de bajar los PDF: cuáles de la lista ya están cargados (por referencia de la página o por número) */
  if (m.tipo === "fc-consultar") {
    try { const u = JSON.parse(localStorage.getItem("fc-ultima-busqueda") || "{}"); u[v.portal.clave] = new Date().toISOString(); localStorage.setItem("fc-ultima-busqueda", JSON.stringify(u)); } catch (e) {}
    responder({ faltan: Auto.faltan(v.portal, m.items || [], await Auto.descartados()) }); return;
  }
  if (DB.modo === "nube" && !DB.usuario) { responder({ error: "El programa no tiene la sesión iniciada." }); return; }
  try { responder({ resultado: await Auto.recibir({ ...m, fuente: v.portal.nombre, proveedor: v.portal.proveedor }) }); } catch (e) { responder({ error: e.message }); }
});
