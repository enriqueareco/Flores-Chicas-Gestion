"use strict";
/* ============ Comprobantes: facturas y remitos ============ */
const TIPOS_COMP = [["factura", "Factura"], ["remito", "Remito"], ["nota_credito", "Nota de crédito"], ["nota_debito", "Nota de débito"], ["otro", "Otro"]];
const nombreTipoComp = (t) => (TIPOS_COMP.find((x) => x[0] === t) || [, "Comprobante"])[1];

async function comprimirImagen(file) {
  if (!file.type.startsWith("image/") || file.type === "image/gif") return file;
  try {
    const bmp = await createImageBitmap(file);
    const k = Math.min(1, 2000 / Math.max(bmp.width, bmp.height));
    const c = document.createElement("canvas"); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
    return await new Promise((res) => c.toBlob((b) => res(b || file), "image/jpeg", 0.85));
  } catch (e) { return file; }
}

const Comprobantes = {
  /* Una o varias fotos = un comprobante (páginas). Cada PDF = un comprobante. */
  async desdeArchivos(files, origen, tipoSug = null) {
    files = [...files]; if (!files.length) return;
    const grupos = origen === "foto" ? [files] : files.map((f) => [f]);
    const imgs = files.filter((f) => f.type.startsWith("image/"));
    if (origen !== "foto" && imgs.length > 1 && imgs.length === files.length) grupos.splice(0, grupos.length, imgs);
    let primero = null;
    for (let gi = 0; gi < grupos.length; gi++) {
      const g = grupos[gi];
      const fin = cargando(grupos.length > 1 ? `Subiendo comprobante ${gi + 1} de ${grupos.length}…` : "Subiendo comprobante…");
      const c = { id: uid(), tipo: tipoSug || "factura", tipo_sugerido: tipoSug || null, estado: "borrador", origen: g[0].type.includes("pdf") ? "pdf" : "foto", items: [], archivos: [], mueve_stock: (tipoSug || "factura") === "remito", moneda: "ARS" };
      try {
        for (let i = 0; i < g.length; i++) {
          const b = await comprimirImagen(g[i]);
          const ext = b.type.includes("pdf") ? "pdf" : b.type.includes("png") ? "png" : "jpg";
          const path = `${c.id}/${i + 1}.${ext}`;
          await DB.subir("comprobantes", path, b);
          c.archivos.push({ path, tipo: b.type || (ext === "pdf" ? "application/pdf" : "image/jpeg"), nombre: g[i].name });
        }
        await guardar("comprobantes", c);
      } catch (e) { fin(); toast(e.message, 7000); continue; }
      fin();
      await this.leer(c, grupos.length > 1 ? ` (${gi + 1} de ${grupos.length})` : "");
      primero = primero || c;
    }
    refrescar();
    if (primero) this.revisar(primero);
  },
  async leer(c, sufijo = "") {
    if (DB.modo === "local") return;
    /* Sin internet: queda para leer con IA cuando vuelva la conexión */
    if (!navigator.onLine || Red.sinConexion) {
      c.ia = { ...(c.ia || {}), pendiente: true }; c.ia_error = null;
      try { await guardar("comprobantes", c); } catch (e) {}
      toast("Sin internet: el comprobante quedó guardado y se lee con IA cuando vuelva la conexión.", 6000);
      return;
    }
    const fin = cargando("Leyendo el comprobante con IA" + sufijo + "…");
    try {
      const r = await DB.ia("comprobante", { archivos: c.archivos, tipo_sugerido: c.tipo_sugerido || null, contexto: {
        proveedores: S.d.proveedores.slice(0, 300).map((p) => ({ id: p.id, nombre: p.nombre, cuit: p.cuit, otros_nombres: (p.alias || []).map((a) => a.texto ?? a).slice(0, 6) })),
        productos: S.d.productos.slice(0, 400).map((p) => ({ id: p.id, nombre: p.nombre, tipo: p.tipo, principio_activo: p.principio_activo, concentracion: p.concentracion, unidad: p.unidad, otros_nombres: (p.alias || []).map((a) => a.texto ?? a).slice(0, 10) })),
      } });
      const d = r.datos || {}; c.ia = c.ia?.conciliado ? { ...d, conciliado: c.ia.conciliado } : d; /* sin "pendiente" */
      c.tipo = d.tipo || c.tipo; c.letra = d.letra || null; c.numero = d.numero || null; c.fecha = d.fecha || null;
      c.moneda = d.moneda || "ARS"; c.tipo_cambio = d.tipo_cambio || null; c.total = d.total ?? null;
      c.proveedor_nombre = d.proveedor?.nombre || null; c.cuit = soloDig(d.proveedor?.cuit) || null;
      c.prov_leido = { nombre: c.proveedor_nombre, cuit: c.cuit };
      const pv = buscarProveedor(c.proveedor_nombre, c.cuit); const sug = proveedorDe(d.proveedor?.id);
      c.proveedor_id = pv?.id || sug?.id || c.proveedor_id || null; c.prov_match = pv ? "conocido" : sug ? "sugerido" : null;
      /* Remitos que la factura menciona: se vinculan solos si ya están cargados (con número; los remitos sin número no se vinculan solos) */
      if (esFactura(c) && c.proveedor_id) { const refs = d.remitos_referenciados || []; c.remitos = S.d.comprobantes.filter((r) => r.tipo === "remito" && r.proveedor_id === c.proveedor_id && refs.some((x) => mismoNumeroComp(r.numero, x))).map((r) => r.id); }
      c.mueve_stock = c.tipo === "remito";
      c.items = (d.items || []).map((it) => Comprobantes.asignar({ ...it, sugerido_id: it.producto_id || null, producto_id: null }));
      /* El remito no lleva precios: proveedor, fecha, número y cantidades */
      if (c.tipo === "remito") { c.letra = c.letra || "R"; c.total = null; c.tipo_cambio = null; c.items = c.items.map((it) => ({ ...it, precio_unitario: null, alicuota_iva: null, subtotal: null })); }
      c.ia_error = null;
      c.campana = campanaDeFecha(c.fecha);
      await guardar("comprobantes", c);
    } catch (e) {
      if (e.red || Red.esDeRed(e)) { c.ia = { ...(c.ia || {}), pendiente: true }; try { await guardar("comprobantes", c); } catch (e2) {} toast("Se cortó internet: el comprobante quedó guardado y se lee con IA cuando vuelva la conexión.", 6000); return; }
      c.ia_error = e.message; try { await guardar("comprobantes", c); } catch (e2) {} toast("No pude leerlo automáticamente: " + e.message + ". Completalo a mano.", 8000);
    }
    finally { fin(); }
  },
  /* Reconoce el insumo de un renglón: por nombre ya visto (seguro) o por sugerencia de la IA (a confirmar) */
  asignar(it) {
    const p = productoPorTexto(it.descripcion);
    if (p) return { ...it, producto_id: p.id, producto: p.nombre, match: "conocido" };
    const s = productoDe(it.sugerido_id);
    if (s) return { ...it, producto_id: s.id, producto: s.nombre, match: "sugerido" };
    return { ...it, producto_id: null, producto: null, match: null };
  },
  nombreSugerido(it) { return String(it.descripcion || "").replace(/\b(x\s*)?\d+([ .,]\d+)?\s*(l|lt|lts|litros|kg|kgs|cc)\b/gi, "").replace(/\s+/g, " ").trim().slice(0, 60); },

  async revisar(c) {
    const urls = []; for (const a of c.archivos || []) { try { urls.push({ ...a, url: await DB.url("comprobantes", a.path) }); } catch (e) {} }
    const it0 = { descripcion: "", producto_id: null, match: "manual", cantidad: null, unidad: "L", precio_unitario: null, alicuota_iva: null, tipo_producto: "herbicida" };
    let items = (c.items || []).map((x) => (c.estado === "confirmado" || x.producto_id || x.ignorar ? { ...x } : Comprobantes.asignar(x)));
    const prov = proveedorDe(c.proveedor_id);
    modal(`<div class="row" style="justify-content:space-between"><h4>${c.estado === "confirmado" ? "Comprobante" : "Revisar comprobante"}</h4>${c.estado === "confirmado" ? '<span class="pill ok">Confirmado</span>' : '<span class="pill warn">Borrador</span>'}</div>
      ${c.ia?.pendiente ? `<div class="aviso">Se cargó sin internet: se lee con IA solo cuando vuelva la conexión. También lo podés completar a mano.</div>` : ""}
      ${c.ia_error && !c.ia ? `<div class="aviso">No se pudo leer automáticamente (${esc(c.ia_error)}). Probá <b>Leer de nuevo con IA</b> o completalo mirando la imagen.</div>` : ""}
      ${c.ia?.observaciones ? `<div class="aviso"><b>Para revisar:</b> ${esc(c.ia.observaciones)}</div>` : ""}
      <div class="small muted solo-remito">Remito: proveedor, fecha, número y productos con sus cantidades. Los precios se cargan después, con la factura.</div>
      ${DB.modo === "local" && !c.ia ? `<div class="aviso">En modo prueba no se lee automáticamente. Completá los datos mirando la imagen.</div>` : ""}
      <div class="visor">
        <div class="doc">${urls.length ? urls.map((u) => u.tipo.includes("pdf") ? `<iframe src="${esc(u.url)}" title="Comprobante PDF"></iframe>` : `<a href="${esc(u.url)}" target="_blank" rel="noopener"><img src="${esc(u.url)}" alt="Página del comprobante"></a>`).join("") : '<div class="muted" style="padding:20px;color:#bbb">Sin archivo adjunto</div>'}</div>
        <div class="col" style="gap:10px;min-width:0">
          <div class="row"><div class="field"><label class="lbl" for="cTipo">Tipo</label><select id="cTipo">${opciones(TIPOS_COMP, c.tipo)}</select></div>
            <div class="field"><label class="lbl" for="cLetra">Letra</label><input id="cLetra" value="${esc(c.letra || "")}" style="width:52px" maxlength="1"></div>
            <div class="field grow"><label class="lbl" for="cNum" id="cNumLbl">${c.tipo === "remito" ? "Número de remito" : "Número"}</label><input id="cNum" value="${esc(c.numero || "")}" placeholder="0003-00012345"></div>
            <div class="field"><label class="lbl" for="cFecha">Fecha</label><input type="date" id="cFecha" value="${esc(c.fecha || "")}"></div></div>
          <div class="field"><label class="lbl" for="cProvSel">Proveedor</label><select id="cProvSel"><option value="">Elegir proveedor…</option>${opciones([...S.d.proveedores].sort((a, b) => a.nombre.localeCompare(b.nombre)).map((p) => [p.id, p.nombre + (p.cuit ? " · " + p.cuit : "")]), c.proveedor_id || "")}<option value="__nuevo" ${!c.proveedor_id && (c.proveedor_nombre || c.cuit) ? "selected" : ""}>+ Proveedor nuevo…</option></select></div>
          <div class="row" id="cProvNuevo"><div class="field grow"><label class="lbl" for="cProv">Nombre del proveedor nuevo</label><input id="cProv" value="${esc(c.proveedor_nombre || "")}"></div>
            <div class="field"><label class="lbl" for="cCuit">CUIT</label><input id="cCuit" value="${esc(c.cuit || "")}" inputmode="numeric" style="width:140px"></div></div>
          <div class="small" id="cProvEstado"></div>
          <div class="row solo-factura" id="cPrecios"><div class="field"><label class="lbl" for="cMon">Moneda</label><select id="cMon">${opciones([["ARS", "Pesos"], ["USD", "Dólares"]], c.moneda)}</select></div>
            <div class="field"><label class="lbl" for="cTC">Tipo de cambio</label><input id="cTC" inputmode="decimal" value="${c.tipo_cambio ?? ""}" style="width:110px" placeholder="$ por US$"></div>
            <div class="field"><label class="lbl" for="cTot">Total con IVA</label><input id="cTot" inputmode="decimal" value="${c.total ?? ""}" style="width:130px"></div></div>
          <div class="row" style="justify-content:space-between"><h2>¿Qué insumo es cada renglón?</h2><button id="cAddIt" class="small">+ Renglón</button></div>
          <div id="cResumen" class="small"></div>
          <div id="cItems" class="col" style="gap:8px"></div>
          <div id="cRemBox" class="col" style="gap:6px"></div>
          <div class="small muted"><span class="solo-remito">Al confirmar el remito, la mercadería entra al galpón.</span><span class="solo-factura">Las facturas no mueven el stock: sirven para controlar que lo remitido se haya facturado.</span></div>
          <div class="field"><label class="lbl" for="cNot">Notas</label><input id="cNot" value="${esc(c.notas || "")}"></div>
        </div>
      </div>
      <div class="pie"><button class="ghost danger" id="cDel" style="margin-right:auto">Eliminar</button>${c.estado !== "confirmado" && c.archivos?.length && DB.modo !== "local" ? '<button id="cReleer">🔄 Leer de nuevo con IA</button>' : ""}<button id="mNo">Cerrar</button>${c.estado === "confirmado" ? '<button class="primary" id="cOk">Guardar cambios</button>' : '<button id="cBorr">Guardar borrador</button><button class="primary" id="cOk">Confirmar</button>'}</div>`, (m, close) => {
      const $ = (q) => m.querySelector(q);
      const chip = (it) => {
        if (it.ignorar) return `<span class="pill mut">No va al galpón</span>`;
        if (!it.producto_id) return `<span class="pill bad">¿A qué insumo pertenece?</span>`;
        if (it.match === "conocido") return `<span class="pill ok">Reconocido</span>`;
        if (it.match === "sugerido") return `<span class="pill warn">¿Es este insumo?</span> <button type="button" class="small primary" data-si>Sí, es este</button>`;
        return `<span class="pill ok">Asignado</span>`;
      };
      const avisoUnidad = (it) => { const p = productoDe(it.producto_id); return p && !it.ignorar && it.unidad && it.unidad !== p.unidad ? `<div class="small" style="color:var(--warn)">${esc(p.nombre)} se mide en ${esc(p.unidad)}: pasá la cantidad a ${esc(p.unidad)}.</div>` : ""; };
      const resumen = () => { const falta = items.filter((it) => !it.producto_id && !it.ignorar).length, dudas = items.filter((it) => it.match === "sugerido" && !it.ignorar).length; $("#cResumen").innerHTML = c.estado === "confirmado" ? "" : falta || dudas ? `<div class="aviso">${falta ? `${falta} renglón${falta > 1 ? "es" : ""} sin insumo asignado. ` : ""}${dudas ? `${dudas} con nombre distinto al de tu lista: confirmá si corresponde al insumo sugerido o elegí otro.` : ""} Lo que elijas queda guardado y la próxima vez se reconoce solo.</div>` : items.length ? `<span class="pill ok">Todos los renglones tienen insumo</span>` : ""; };
      const pintarItems = () => {
        $("#cItems").innerHTML = items.length ? items.map((it, i) => `<div class="card" style="padding:10px;gap:6px" data-i="${i}">
            <div class="row" style="justify-content:space-between;align-items:flex-start"><div class="grow"><span class="lbl">En el comprobante dice</span><input data-k="descripcion" value="${esc(it.descripcion || "")}" placeholder="Descripción" style="width:100%"></div><button class="ghost small danger" data-del="${i}" title="Quitar renglón">✕</button></div>
            <div class="row"><div class="field grow" style="min-width:200px"><label class="lbl">Insumo de tu lista</label><select data-k="producto_id" aria-label="Insumo">${opcionesProductos(it.ignorar ? "" : it.producto_id).replace('<option value="__nuevo">', `<option value="__ignorar" ${it.ignorar ? "selected" : ""}>No va al galpón (flete, servicio, otro)</option><option value="__nuevo">`)}</select></div><div style="align-self:flex-end;padding-bottom:4px">${chip(it)}</div></div>
            <div class="row"><div class="field"><label class="lbl">Cantidad</label><input data-k="cantidad" inputmode="decimal" value="${it.cantidad ?? ""}" style="width:100px"></div>
              <div class="field"><label class="lbl">Unidad</label><select data-k="unidad">${opciones(["L", "kg", "u", "ha", "otro"], it.unidad || "L")}</select></div>
              <div class="field solo-factura"><label class="lbl">Precio unit. sin IVA</label><input data-k="precio_unitario" inputmode="decimal" value="${it.precio_unitario ?? ""}" placeholder="${c.tipo === "remito" ? "sin precio" : ""}" style="width:120px"></div></div>
            ${avisoUnidad(it)}</div>`).join("") : `<div class="empty">Sin renglones. Agregá los insumos del comprobante.</div>`;
        $("#cItems").querySelectorAll("[data-i]").forEach((row) => {
          const i = +row.dataset.i; const it = items[i];
          row.querySelectorAll("input[data-k],select[data-k=unidad]").forEach((inp) => (inp.onchange = () => { const k = inp.dataset.k; it[k] = k === "cantidad" || k === "precio_unitario" ? num(inp.value) : inp.value; if (k === "unidad") pintarItems(); }));
          row.querySelector("select[data-k=producto_id]").onchange = (e) => {
            const v = e.target.value;
            if (v === "__nuevo") {
              e.target.value = it.producto_id || "";
              Insumos.formProducto(null, (p) => { it.producto_id = p.id; it.producto = p.nombre; it.match = "nuevo"; it.ignorar = false; it.unidad = p.unidad; pintarItems(); }, { nombre: Comprobantes.nombreSugerido(it), tipo: it.tipo_producto || "herbicida", principio_activo: it.principio_activo || null, concentracion: it.concentracion || null, unidad: ["L", "kg", "u"].includes(it.unidad) ? it.unidad : "L" });
              return;
            }
            if (v === "__ignorar") { it.ignorar = true; it.producto_id = null; it.producto = null; it.match = "manual"; }
            else { const p = productoDe(v); it.ignorar = false; it.producto_id = p?.id || null; it.producto = p?.nombre || null; it.match = p ? "manual" : null; }
            pintarItems();
          };
          const si = row.querySelector("[data-si]"); if (si) si.onclick = () => { it.match = "manual"; pintarItems(); };
        });
        $("#cItems").querySelectorAll("[data-del]").forEach((b) => (b.onclick = () => { items.splice(+b.dataset.del, 1); pintarItems(); }));
        resumen();
      };
      let remSel = new Set(c.remitos || []);
      const provSel = () => proveedorDe($("#cProvSel").value);
      const leido = c.prov_leido || (c.ia ? { nombre: c.ia.proveedor?.nombre, cuit: c.ia.proveedor?.cuit } : null);
      const estadoProv = () => {
        const v = $("#cProvSel").value, p = provSel(); $("#cProvNuevo").hidden = v !== "__nuevo";
        const dice = leido?.nombre ? `En el comprobante dice <b>${esc(leido.nombre)}</b>${leido.cuit ? " · CUIT " + esc(leido.cuit) : ""}. ` : "";
        if (v === "__nuevo") { const parecido = buscarProveedor($("#cProv").value, $("#cCuit").value); $("#cProvEstado").innerHTML = parecido ? `<div class="aviso">${dice}Se parece a <b>${esc(parecido.nombre)}</b>, que ya está en tu lista. <button type="button" class="small primary" id="cUsarParecido">Es ese</button></div>` : `<span class="pill mut">Proveedor nuevo</span> ${dice ? dice + "No está en tu lista: si es uno de tus proveedores con otro nombre, elegilo arriba." : "Se agrega a tu lista al confirmar."}`; const b = $("#cUsarParecido"); if (b) b.onclick = () => { $("#cProvSel").value = parecido.id; c.prov_match = "manual"; estadoProv(); }; }
        else if (!p) $("#cProvEstado").innerHTML = dice ? `<div class="aviso">${dice}Elegí a qué proveedor de tu lista corresponde o creá uno nuevo.</div>` : "";
        else if (c.prov_match === "sugerido") { $("#cProvEstado").innerHTML = `<span class="pill warn">¿Es este proveedor?</span> ${dice} <button type="button" class="small primary" id="cProvSi">Sí, es ${esc(p.nombre)}</button>`; $("#cProvSi").onclick = () => { c.prov_match = "manual"; estadoProv(); }; }
        else $("#cProvEstado").innerHTML = `<span class="pill ok">Proveedor reconocido</span> ${esc(p.nombre)}${p.tipo === "contratista" ? " · contratista de labores" : ""}`;
        pintarRemitos();
      };
      /* Factura: elegir los remitos que incluye y comparar cantidades */
      const pintarRemitos = () => {
        const box = $("#cRemBox"); const p = provSel(); const tipo = $("#cTipo").value;
        if (!p || p.tipo === "contratista") { box.innerHTML = ""; return; }
        const fact = remitosFacturados();
        if (conciliado(c)) { box.innerHTML = `<div class="small muted">${tipo === "remito" ? "Dado por facturado" : "Dada por coincidente con sus remitos"} en la conciliación del ${fechaAR(c.ia.conciliado.fecha)} (punto de partida del control).</div>`; return; }
        if (tipo === "remito") { const f = fact.get(c.id); if (f?.tipo === "conciliado") { box.innerHTML = `<span class="pill ok">Facturado</span> <span class="small">dado por facturado en la conciliación del ${fechaAR(f.fecha)}</span>`; return; } box.innerHTML = c.estado === "confirmado" ? (f ? `<span class="pill ok">Facturado</span> <span class="small">en ${esc(nombreTipoComp(f.tipo))} ${esc(f.numero || "")} del ${fechaAR(f.fecha)}</span>` : `<span class="pill warn">Sin facturar todavía</span>`) : ""; return; }
        /* Remitos para elegir: los sin facturar y los facturados en parte (un remito puede ir en varias facturas) */
        const enParte = (r) => { const f = fact.get(r.id); return f && f.tipo !== "conciliado" && !conciliado(r) && Object.values(difGrupo(grupoFacturacion(r))).some((d) => d.dif < 0); };
        const disp = S.d.comprobantes.filter((r) => r.tipo === "remito" && r.estado === "confirmado" && r.proveedor_id === p.id && (!fact.has(r.id) || fact.get(r.id).id === c.id || remSel.has(r.id) || enParte(r))).sort((a, b) => (a.fecha || "").localeCompare(b.fecha || ""));
        for (const id of [...remSel]) if (!disp.some((r) => r.id === id)) remSel.delete(id);
        if (!disp.length) { box.innerHTML = `<div class="small muted">${esc(p.nombre)} no tiene remitos sin facturar. Cargá primero el remito para poder controlar lo facturado.</div>`; return; }
        const fac = {}; for (const it of items) if (it.producto_id && !it.ignorar) fac[it.producto_id] = (fac[it.producto_id] || 0) + (Number(it.cantidad) || 0);
        /* Se compara el grupo: esta factura y las otras que comparten remitos con ella, contra todos esos remitos
           (un remito facturado en partes, o una factura que junta varios remitos) */
        const g = grupoFacturacion({ id: c.id, tipo: $("#cTipo").value === "remito" ? "factura" : $("#cTipo").value, remitos: [...remSel], items: [] });
        const otras = g.facturas.filter((f) => f.id !== c.id);
        for (const f of otras) cantItems(f, fac, f.tipo === "nota_credito" ? -1 : 1);
        const rec = {}; for (const r of g.remitos) cantItems(r, rec);
        const otrosRem = g.remitos.filter((r) => !remSel.has(r.id));
        const ks = [...new Set([...Object.keys(rec), ...Object.keys(fac)])];
        box.innerHTML = `<h2>Remitos que incluye esta factura</h2>
          <div class="col" style="gap:2px">${disp.map((r) => `<label class="row small" style="gap:6px"><input type="checkbox" data-rem="${r.id}" ${remSel.has(r.id) ? "checked" : ""}> Remito <b class="num">${esc(r.numero || "s/n")}</b> · ${fechaAR(r.fecha)}${enParte(r) && fact.get(r.id)?.id !== c.id ? ' <span class="pill warn">facturado en parte</span>' : ""} · <span class="muted">${(r.items || []).filter((i) => i.producto_id).map((i) => `${esc(productoDe(i.producto_id)?.nombre || "")} ${fmt(i.cantidad, 0)} ${esc(i.unidad || "")}`).join(", ")}</span></label>`).join("")}</div>
          ${remSel.size ? `<div class="tablewrap"><table class="t"><tr><th>Insumo</th><th class="right">Recibido (remitos${otrosRem.length ? " + " + otrosRem.map((r) => esc(r.numero || "s/n")).join(", ") : ""})</th><th class="right">Facturado${otras.length ? " (con " + otras.map((f) => esc(f.numero || "s/n")).join(", ") + ")" : ""}</th><th class="right">Diferencia</th></tr>${ks.map((k) => { const d = (fac[k] || 0) - (rec[k] || 0); const pr = productoDe(k); return `<tr><td>${esc(pr?.nombre || "")}</td><td class="num right">${fmt(rec[k] || 0, 1)}</td><td class="num right">${fmt(fac[k] || 0, 1)}</td><td class="num right">${Math.abs(d) < 0.001 ? '<span class="pill ok">OK</span>' : `<span class="pill ${d > 0 ? "bad" : "warn"}">${d > 0 ? "+" : ""}${fmt(d, 1)} ${esc(pr?.unidad || "")}</span><div class="small muted">${d > 0 ? "facturado de más" : "falta facturar"}</div>`}</td></tr>`; }).join("")}</table></div>` : `<div class="small muted">Tildá los remitos que corresponden a esta factura para comparar lo recibido con lo facturado.</div>`}`;
        box.querySelectorAll("[data-rem]").forEach((ck) => (ck.onchange = () => { ck.checked ? remSel.add(ck.dataset.rem) : remSel.delete(ck.dataset.rem); pintarRemitos(); }));
      };
      /* Contratistas: sus renglones son servicios, no van al galpón */
      const marcarServicios = () => { if (provSel()?.tipo === "contratista") for (const it of items) if (!it.producto_id && !it.match) { it.ignorar = true; it.match = "manual"; } };
      marcarServicios(); pintarItems(); estadoProv();
      $("#cProvSel").onchange = () => { c.prov_match = "manual"; marcarServicios(); pintarItems(); estadoProv(); };
      $("#cProv").oninput = estadoProv; $("#cCuit").oninput = estadoProv;
      const modoTipo = () => { const t = $("#cTipo").value; m.classList.toggle("comp-remito", t === "remito"); m.classList.toggle("comp-factura", t !== "remito"); $("#cNumLbl").textContent = t === "remito" ? "Número de remito" : "Número"; if (t === "remito" && !$("#cLetra").value) $("#cLetra").value = "R"; };
      modoTipo();
      $("#cTipo").onchange = () => { modoTipo(); pintarRemitos(); };
      if ($("#cReleer")) $("#cReleer").onclick = async () => {
        if ((c.items || []).length && !(await confirmar("Se vuelve a leer la imagen y se reemplazan los datos cargados. ¿Seguir?", "Leer de nuevo"))) return;
        close(); await Comprobantes.leer(c); refrescar(); Comprobantes.revisar(c);
      };
      $("#cItems").addEventListener("change", () => setTimeout(pintarRemitos, 0));
      $("#cAddIt").onclick = () => { items.push({ ...it0 }); pintarItems(); };
      $("#mNo").onclick = close;
      $("#cDel").onclick = async () => {
        if (!(await confirmar("¿Eliminar este comprobante y sus imágenes? Si era un remito confirmado, sus cantidades salen del stock."))) return;
        if (c.origen === "web") await Auto.descartar(c); /* que la búsqueda en las páginas no lo vuelva a traer */
        for (const a of c.archivos || []) await DB.borrarArchivo("comprobantes", a.path).catch(() => {});
        await borrar("comprobantes", c.id); close(); refrescar(); toast("Comprobante eliminado");
      };
      const juntar = () => {
        m.querySelectorAll("#cItems [data-i]").forEach((row) => { const it = items[+row.dataset.i]; row.querySelectorAll("input[data-k],select[data-k=unidad]").forEach((inp) => { const k = inp.dataset.k; it[k] = k === "cantidad" || k === "precio_unitario" ? num(inp.value) : inp.value; }); });
        Object.assign(c, { tipo: $("#cTipo").value, letra: $("#cLetra").value.trim().toUpperCase() || null, numero: $("#cNum").value.trim() || null, fecha: $("#cFecha").value || null, proveedor_nombre: $("#cProvSel").value === "__nuevo" ? $("#cProv").value.trim() || null : provSel()?.nombre || null, cuit: $("#cProvSel").value === "__nuevo" ? soloDig($("#cCuit").value) || null : provSel()?.cuit || c.cuit || null, proveedor_id: provSel()?.id || null, remitos: esFactura({ tipo: $("#cTipo").value }) ? [...remSel] : [], moneda: $("#cMon").value, tipo_cambio: num($("#cTC").value), total: num($("#cTot").value), mueve_stock: $("#cTipo").value === "remito", notas: $("#cNot").value.trim() || null });
        c.campana = campanaDeFecha(c.fecha);
        c.items = items.filter((it) => it.descripcion || it.producto_id).map((it) => ({ ...it, subtotal: it.cantidad != null && it.precio_unitario != null ? +(it.cantidad * it.precio_unitario).toFixed(2) : it.subtotal ?? null }));
        if (c.tipo === "remito") { c.total = null; c.tipo_cambio = null; c.items = c.items.map((it) => ({ ...it, precio_unitario: null, alicuota_iva: null, subtotal: null })); }
      };
      if ($("#cBorr")) $("#cBorr").onclick = async () => { juntar(); try { await guardar("comprobantes", c); close(); refrescar(); toast("Borrador guardado"); } catch (e) { toast(e.message, 6000); } };
      $("#cOk").onclick = async () => {
        juntar();
        if (!c.proveedor_id && !c.proveedor_nombre) { toast("Elegí el proveedor de tu lista, o cargá uno nuevo."); $("#cProvSel").focus(); return; }
        if (c.prov_match === "sugerido" && c.proveedor_id && !(await confirmar(`¿El comprobante es de <b>${esc(provSel().nombre)}</b>?`, "Sí"))) return;
        if (!c.items.length) { toast("Agregá al menos un renglón."); return; }
        /* El mismo comprobante cargado dos veces (por ejemplo, otra foto de la misma factura) */
        const igual = mismoComprobante(c);
        if (igual && !(await confirmar(`Ya está cargado ${esc(nombreTipoComp(igual.tipo).toLowerCase())} <b>${esc(igual.numero)}</b> de ${esc(proveedorDe(igual.proveedor_id)?.nombre || "")} (${fechaAR(igual.fecha)}). Si es el mismo, cerrá este y eliminalo para que no se cuente dos veces. ¿Confirmarlo igual?`, "Confirmar igual"))) return;
        const sinAsignar = c.items.filter((it) => !it.producto_id && !it.ignorar);
        if (sinAsignar.length) { toast(`Elegí a qué insumo pertenece «${sinAsignar[0].descripcion}», o marcalo como que no va al galpón.`, 7000); return; }
        const dudas = c.items.filter((it) => it.match === "sugerido");
        if (dudas.length && !(await confirmar(`${dudas.length === 1 ? "Un renglón tiene" : dudas.length + " renglones tienen"} el insumo sugerido sin confirmar:<br>${dudas.map((it) => `«${esc(it.descripcion)}» → <b>${esc(productoDe(it.producto_id)?.nombre)}</b>`).join("<br>")}<br><br>¿Son correctos?`, "Sí, confirmar"))) return;
        const malUnidad = c.items.filter((it) => { const p = productoDe(it.producto_id); return p && it.unidad !== p.unidad; });
        if (malUnidad.length && !(await confirmar(`Hay renglones en otra unidad que la del insumo (por ejemplo «${esc(malUnidad[0].descripcion)}» en ${esc(malUnidad[0].unidad)}). El stock se suma tal cual. ¿Confirmar igual?`, "Confirmar igual"))) return;
        if (c.moneda === "ARS" && c.tipo !== "remito" && !c.tipo_cambio && c.items.some((it) => it.precio_unitario)) {
          if (!(await confirmar("No cargaste tipo de cambio. Sin él, los precios en pesos de este comprobante no se usan como precio del insumo en dólares. ¿Confirmar igual?", "Confirmar igual"))) return;
        }
        const fin = cargando("Guardando…");
        try {
          let p = proveedorDe(c.proveedor_id);
          if (!p) p = await guardar("proveedores", { id: uid(), nombre: c.proveedor_nombre, cuit: c.cuit, tipo: "proveedor", alias: [] });
          /* Recordar cómo figura el proveedor en el comprobante, para reconocerlo la próxima vez */
          let cambio = false;
          if (leido?.cuit && !p.cuit) { p.cuit = soloDig(leido.cuit); cambio = true; }
          if (leido?.nombre && claveEmpresa(leido.nombre) !== claveEmpresa(p.nombre) && !(p.alias || []).some((a) => claveEmpresa(a.texto ?? a) === claveEmpresa(leido.nombre))) { p.alias = [...(p.alias || []), { texto: leido.nombre, cuit: soloDig(leido.cuit) || null }]; cambio = true; }
          if (cambio) await guardar("proveedores", p);
          c.proveedor_id = p.id; c.proveedor_nombre = p.nombre; c.prov_match = "manual";
          /* Recordar cómo figura cada insumo en los comprobantes de este proveedor */
          const cambiados = new Map();
          for (const it of c.items) {
            if (!it.producto_id) continue;
            const pr = productoDe(it.producto_id); it.producto = pr.nombre; it.match = it.match === "sugerido" ? "manual" : it.match;
            const k = claveInsumo(it.descripcion);
            if (k && k !== claveInsumo(pr.nombre) && !(pr.alias || []).some((a) => claveInsumo(a.texto ?? a) === k)) { pr.alias = [...(pr.alias || []), { texto: String(it.descripcion).trim(), proveedor_id: p.id }]; cambiados.set(pr.id, pr); }
          }
          for (const pr of cambiados.values()) await guardar("productos", pr);
          c.estado = "confirmado";
          await guardar("comprobantes", c); close(); refrescar();
          const dif = Object.keys(difFactura(c)).length;
          toast(dif ? `Confirmado. Atención: ${dif} insumo${dif > 1 ? "s" : ""} con diferencia entre lo recibido y lo facturado.` : c.tipo === "remito" && c.items.some((it) => it.producto_id) ? `Confirmado: ${c.items.filter((it) => it.producto_id).length} insumo(s) ingresados al galpón` : (c.remitos || []).length ? "Confirmado: coincide con los remitos" : "Comprobante confirmado", dif ? 8000 : 3500);
        } catch (e) { toast(e.message, 7000); } finally { fin(); }
      };
    }, "ancho");
  },
};

document.getElementById("fFoto").onchange = (e) => { const f = [...e.target.files]; e.target.value = ""; const t = Comprobantes.tipoFoto; Comprobantes.tipoFoto = null; Comprobantes.desdeArchivos(f, "foto", t); };
document.getElementById("fDoc").onchange = (e) => { const f = [...e.target.files]; e.target.value = ""; Comprobantes.desdeArchivos(f, "pdf"); };

Vistas.comprobantes = function () {
  const el = document.getElementById("v-comprobantes");
  const f = S.filtroComp || (S.filtroComp = { estado: "", prov: "", tipo: "", todas: false });
  const lista = S.d.comprobantes.filter((c) => c.tipo !== "ajuste" && (f.todas || !c.campana || c.campana === S.campana || c.estado === "borrador") && (!f.estado || c.estado === f.estado) && (!f.prov || c.proveedor_id === f.prov) && (!f.tipo || c.tipo === f.tipo))
    .sort((a, b) => (a.estado === "borrador" ? 0 : 1) - (b.estado === "borrador" ? 0 : 1) || (b.fecha || b.creado || "").localeCompare(a.fecha || a.creado || ""));
  const pend = S.d.comprobantes.filter((c) => c.estado === "borrador" && c.tipo !== "ajuste").length;
  const fact = remitosFacturados();
  let totUSD = 0, sinTC = 0;
  for (const c of S.d.comprobantes) if (c.estado === "confirmado" && c.campana === S.campana && c.tipo !== "remito" && c.tipo !== "ajuste") { const neto = (c.items || []).reduce((a, it) => a + (it.subtotal || 0), 0) * (c.tipo === "nota_credito" ? -1 : 1); const u = aUSD(neto, c.moneda, c.tipo_cambio); if (u == null) { if (neto) sinTC++; } else totUSD += u; }
  el.innerHTML = `<div class="page-in">
    <div class="page-head"><h1>Comprobantes</h1><div class="row"><button class="primary" id="bFoto">📷 Sacar foto</button><button id="bPdf">Subir PDF o imagen</button><button id="bMan">Cargar a mano</button><button id="bCtl">⚖ Remitos contra facturas</button><button id="bWeb">🌐 Páginas de proveedores</button></div></div>
    <div class="kpis"><div class="kpi ${pend ? "alerta" : ""}"><span>Para revisar</span><b>${pend}</b></div><div class="kpi"><span>Compras netas ${esc(S.campana)}</span><b>${fmtM(totUSD, "USD")}</b>${sinTC ? `<div class="small muted">${sinTC} en pesos sin tipo de cambio</div>` : ""}</div></div>
    <div class="filtros"><div class="field"><label class="lbl" for="fE">Estado</label><select id="fE"><option value="">Todos</option>${opciones([["borrador", "Para revisar"], ["confirmado", "Confirmados"]], f.estado)}</select></div>
      <div class="field"><label class="lbl" for="fTi">Tipo</label><select id="fTi"><option value="">Todos</option>${opciones(TIPOS_COMP, f.tipo)}</select></div>
      <div class="field grow"><label class="lbl" for="fP">Proveedor</label><select id="fP"><option value="">Todos</option>${opciones(S.d.proveedores.filter((p) => p.tipo !== "contratista").sort((a, b) => a.nombre.localeCompare(b.nombre)).map((p) => [p.id, p.nombre]), f.prov)}</select></div>
      <label class="row small"><input type="checkbox" id="fTodas" ${f.todas ? "checked" : ""}> Todas las campañas</label></div>
    ${lista.length ? `<div class="card" style="padding:0"><div class="tablewrap"><table class="t"><tr><th>Fecha</th><th>Comprobante</th><th>Proveedor</th><th class="hide-m">Productos</th><th class="right">Total</th><th>Estado</th></tr>
      ${lista.map((c) => `<tr class="click" data-c="${c.id}"><td class="num">${fechaAR(c.fecha)}</td><td>${esc(nombreTipoComp(c.tipo))} ${esc(c.letra || "")}<div class="small muted num">${esc(c.numero || "")}${c.origen === "web" ? ' <span title="Bajada automáticamente de la página del proveedor">· 🌐 web</span>' : ""}${c.ia?.pendiente ? ' <span title="Se cargó sin internet: se lee con IA cuando vuelva la conexión">· ⏳ sin leer</span>' : ""}</div></td><td>${esc(proveedorDe(c.proveedor_id)?.nombre || c.proveedor_nombre || "—")}</td><td class="small hide-m">${(c.items || []).filter((i) => !i.ignorar).slice(0, 3).map((i) => esc(productoDe(i.producto_id)?.nombre || i.descripcion)).join(", ")}${(c.items || []).length > 3 ? "…" : ""}</td><td class="num right">${c.total != null ? fmtM(c.total, c.moneda, 2) : "—"}</td><td>${c.estado === "confirmado" ? pillControl(c, fact) || '<span class="pill ok">Confirmado</span>' : '<span class="pill warn">Revisar</span>'}</td></tr>`).join("")}</table></div></div>`
      : `<div class="empty">No hay comprobantes${f.estado || f.prov || f.tipo ? " con ese filtro" : " en esta campaña"}. Sacá una foto de una factura o remito, o subí el PDF de una factura electrónica: se leen el proveedor, los productos, las cantidades y los precios, y vos lo revisás antes de confirmar.</div>`}
  </div>`;
  const $ = (q) => el.querySelector(q);
  $("#bFoto").onclick = () => { Comprobantes.tipoFoto = null; document.getElementById("fFoto").click(); };
  $("#bPdf").onclick = () => document.getElementById("fDoc").click();
  $("#bCtl").onclick = () => Control.abrir();
  $("#bWeb").onclick = () => Auto.panel();
  $("#bMan").onclick = async () => { const c = await guardar("comprobantes", { id: uid(), tipo: "factura", estado: "borrador", origen: "manual", items: [], archivos: [], mueve_stock: false, moneda: "ARS", fecha: hoy() }); Comprobantes.revisar(c); };
  $("#fE").onchange = (e) => { f.estado = e.target.value; Vistas.comprobantes(); };
  $("#fTi").onchange = (e) => { f.tipo = e.target.value; Vistas.comprobantes(); };
  $("#fP").onchange = (e) => { f.prov = e.target.value; Vistas.comprobantes(); };
  $("#fTodas").onchange = (e) => { f.todas = e.target.checked; Vistas.comprobantes(); };
  el.querySelectorAll("[data-c]").forEach((tr) => (tr.onclick = () => Comprobantes.revisar(S.d.comprobantes.find((c) => c.id === tr.dataset.c))));
};
