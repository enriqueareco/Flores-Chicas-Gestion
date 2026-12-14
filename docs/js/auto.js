"use strict";
/* ============ Búsqueda automática de facturas ============
   Una tarea programada abre las páginas de los proveedores en el navegador de la app de Claude,
   donde Alberto ya inició sesión. Desde esa pestaña baja los PDF y se los pasa al programa con
   postMessage: el archivo va directo de una pestaña a la otra, sin pasar por ningún otro lado.
   El programa solo acepta archivos que traen el permiso de un solo uso que generó él mismo (dura 1 hora)
   y que vienen de una página habilitada. Las facturas quedan como borrador para revisar. */
const Auto = {
  ORIGEN_APP: location.origin,
  /* Genera el permiso de un solo uso y habilita las páginas de las que se aceptan archivos */
  preparar(origenes = []) {
    const tok = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, "0")).join("");
    const o = { tok, hasta: Date.now() + 3600e3, origenes: [...new Set(origenes.map((u) => new URL(u).origin))] };
    localStorage.setItem("fc-auto", JSON.stringify(o));
    return tok;
  },
  vigente() { try { const o = JSON.parse(localStorage.getItem("fc-auto") || "null"); return o && o.hasta > Date.now() ? o : null; } catch (e) { return null; } },
  terminar() { localStorage.removeItem("fc-auto"); },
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
        const c = { id: uid(), tipo: "factura", tipo_sugerido: "factura", estado: "borrador", origen: "web", items: [], archivos: [], mueve_stock: true, moneda: "ARS", proveedor_id: prov?.id || null,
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

/* Recibe los archivos que manda la pestaña del proveedor */
window.addEventListener("message", async (ev) => {
  const m = ev.data;
  if (!m || m.tipo !== "fc-facturas") return;
  const o = Auto.vigente();
  const responder = (x) => { try { ev.source?.postMessage({ tipo: "fc-resultado", id: m.id, ...x }, ev.origin); } catch (e) {} };
  if (!o || m.tok !== o.tok) { responder({ error: "Permiso vencido o inválido." }); return; }
  if (!o.origenes.includes(ev.origin)) { responder({ error: "Página no habilitada: " + ev.origin }); return; }
  if (DB.modo === "nube" && !DB.usuario) { responder({ error: "El programa no tiene la sesión iniciada." }); return; }
  try { responder({ resultado: await Auto.recibir(m) }); } catch (e) { responder({ error: e.message }); }
});
