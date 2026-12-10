"use strict";
/* ============ Catálogo de labores: labores fijas con precio por ha ============ */
const simboloMon = (m) => (m === "ARS" ? "$" : "US$");
const textoPrecio = (p) => (p ? `${simboloMon(p.moneda)} ${fmt(p.precio, 2)}/ha` : "Sin precio");

const Catalogo = {
  form(t, onSave, def = {}) {
    const nuevo = !t;
    const x = t ? { ...t } : { nombre: "", categoria: "Pulverización", precios: [], insumos: [], activo: true, ...def };
    const receta = (x.insumos || []).map((i) => ({ ...i }));
    const pv = precioCatalogo(x);
    const lsUso = t ? S.d.labores.filter((l) => l.labor_tipo_id === t.id) : [];
    const usos = lsUso.length; const porCult = usosPorCultivo(lsUso);
    const txtUsos = porCult.map(([c, n]) => `${n} de ${esc(c)}`).join(", ");
    modal(`<h4>${nuevo ? "Nueva labor" : esc(x.nombre)}</h4>
      <div class="row"><div class="field grow" style="min-width:200px"><label class="lbl" for="ctNom">Nombre</label><input id="ctNom" value="${esc(x.nombre)}" placeholder="Ej. Pulverización terrestre"></div>
        <div class="field"><label class="lbl" for="ctCat">Tipo</label><select id="ctCat">${opciones(TIPOS_LABOR, x.categoria)}</select></div></div>
      ${usos ? `<div class="small muted">La usan ${usos} labor${usos > 1 ? "es" : ""} cargada${usos > 1 ? "s" : ""}${porCult.length > 1 || porCult[0]?.[0] !== "Sin cultivo" ? `: ${txtUsos}` : ""}.</div>` : ""}
      <div id="ctNomAv" class="aviso" hidden></div>
      ${nuevo ? `<div class="row"><div class="field"><label class="lbl" for="ctPre">Precio por ha</label><input id="ctPre" inputmode="decimal" style="width:120px" placeholder="Ej. 7"></div>
        <div class="field"><label class="lbl" for="ctMon">Moneda</label><select id="ctMon">${opciones([["USD", "US$"], ["ARS", "$"]], "USD")}</select></div></div>
        <div class="small muted">Este precio se usa en todas las labores de este tipo hasta que lo cambies.</div>`
      : `<div class="card" style="padding:10px 12px;gap:6px"><div class="row" style="justify-content:space-between"><span><span class="lbl" style="display:block">Precio vigente</span><b class="num" style="font-size:18px">${textoPrecio(pv)}</b>${pv?.desde ? ` <span class="small muted">desde ${fechaAR(pv.desde)}</span>` : ""}</span><button id="ctCambiar" class="primary">${pv ? "Cambiar precio" : "Poner precio"}</button></div>
        ${(x.precios || []).length > 1 ? `<div class="small muted">Historial: ${[...x.precios].sort((a, b) => (b.desde || "").localeCompare(a.desde || "")).map((p) => `${textoPrecio(p)} ${p.desde ? "desde " + fechaAR(p.desde) : "(inicial)"}`).join(" · ")}</div>` : ""}</div>`}
      <div class="row" style="justify-content:space-between"><h2>Insumos que lleva normalmente</h2><button type="button" class="small" id="ctAddI">+ Insumo</button></div>
      <div class="small muted" style="margin-top:-6px">Se proponen al cargar esta labor en un lote. Después se pueden cambiar en cada lote.</div>
      <div id="ctIns" class="col" style="gap:6px"></div>
      <div class="field"><label class="lbl" for="ctNot">Notas</label><input id="ctNot" value="${esc(x.notas || "")}" placeholder="Ej. incluye flete del equipo"></div>
      ${nuevo ? "" : `<label class="row small"><input type="checkbox" id="ctAct" ${x.activo !== false ? "checked" : ""}> Activa (destildá para que no aparezca más en la lista)</label>`}
      <div class="pie">${!nuevo && !usos ? '<button class="ghost danger" id="ctDel" style="margin-right:auto">Eliminar</button>' : ""}<button id="mNo">Cancelar</button><button class="primary" id="ctOk">Guardar</button></div>`, (m, close) => {
      const $ = (q) => m.querySelector(q);
      const ed = editorInsumos($("#ctIns"), receta, { vacio: "Ninguno. Por ejemplo, una pulverización de barbecho puede llevar glifosato y 2,4-D.", tipoDef: () => tipoProdPorLabor($("#ctCat").value) });
      $("#ctAddI").onclick = () => ed.agregar();
      $("#mNo").onclick = close;
      /* Cambiar el nombre afecta a todas las labores que la usan: avisa si hay de varios cultivos */
      $("#ctNom").oninput = () => {
        const cambia = !nuevo && norm($("#ctNom").value) && norm($("#ctNom").value) !== norm(t.nombre);
        $("#ctNomAv").hidden = !(cambia && porCult.length > 1);
        if (cambia && porCult.length > 1) $("#ctNomAv").innerHTML = `El nombre nuevo va a aparecer en las ${usos} labores que la usan (${txtUsos}). Si querés una labor distinta para cada cultivo, en <b>Labores</b> filtrá por cultivo, seleccioná las que van a otra labor y tocá <b>Cambiar labor</b>.`;
      };
      /* Lo que dice el formulario, listo para guardar (o el error) */
      const leer = () => {
        const nombre = $("#ctNom").value.trim(); if (!nombre) { $("#ctNom").focus(); return null; }
        if (S.d.labores_tipo.some((y) => y.id !== x.id && norm(y.nombre) === norm(nombre))) { toast("Ya hay una labor con ese nombre en el catálogo."); return null; }
        const r = ed.resultado(); if (r.error) { toast(r.error, 6000); return null; }
        const n = { ...x, id: x.id || uid(), nombre, categoria: $("#ctCat").value, insumos: r.insumos.map(({ cantidad, ...i }) => i), notas: $("#ctNot").value.trim() || null, activo: $("#ctAct") ? $("#ctAct").checked : true };
        if (nuevo) { const p = num($("#ctPre").value); n.precios = p != null ? [{ desde: null, precio: p, moneda: $("#ctMon").value }] : []; }
        return n;
      };
      /* Antes de abrir el precio se guardan los cambios del formulario (el nombre, por ejemplo), para no perderlos */
      if ($("#ctCambiar")) $("#ctCambiar").onclick = async () => {
        const n = leer(); if (!n) return;
        const firma = (y) => JSON.stringify([y.nombre, y.categoria, y.insumos || [], y.notas || null, y.activo !== false]);
        if (firma(n) !== firma(t)) { try { n.precios = laborTipoDe(t.id)?.precios || n.precios; await guardar("labores_tipo", n); } catch (e) { toast(e.message, 7000); return; } }
        close(); const t2 = laborTipoDe(t.id); Catalogo.cambiarPrecio(t2, () => { refrescar(); Catalogo.form(laborTipoDe(t.id), onSave); });
      };
      if ($("#ctDel")) $("#ctDel").onclick = async () => { if (await confirmar(`¿Eliminar <b>${esc(t.nombre)}</b> del catálogo?`)) { await borrar("labores_tipo", t.id); close(); refrescar(); } };
      $("#ctOk").onclick = async () => {
        const n = leer(); if (!n) return;
        if (!nuevo) n.precios = laborTipoDe(t.id)?.precios || n.precios;
        try { await guardar("labores_tipo", n); close(); onSave ? onSave(n) : refrescar(); toast("Labor guardada en el catálogo"); } catch (e) { toast(e.message, 7000); }
      };
    }, "medio");
  },

  /* Cambia el precio desde una fecha (cambio de tarifa) o lo corrige para todas las fechas (estaba mal).
     Las labores ya cargadas conservan su precio, salvo que se elija actualizarlas. Las puestas a mano no se tocan. */
  cambiarPrecio(t, despues) {
    const pv = precioCatalogo(t);
    const ps = (t.precios || []).filter((p) => p.precio != null);
    const primero = !ps.length;
    const mios = S.d.labores.filter((l) => l.labor_tipo_id === t.id);
    /* Labores que toman el precio nuevo: las del catálogo o sin precio, desde la fecha (todas si se corrige) */
    const afectadas = (desde) => mios.filter((l) => (l.costo_estado === "catalogo" || !conPrecio(l)) && (!desde || (l.fecha || "") >= desde));
    const fechaIni = mios.map((l) => l.fecha).filter(Boolean).sort()[0];
    modal(`<h4>${primero ? "Poner precio" : "Cambiar precio"} · ${esc(t.nombre)}</h4>
      ${pv ? `<div class="small muted">Precio actual: <b>${textoPrecio(pv)}</b>${ps.length > 1 ? ` · historial: ${[...ps].sort((a, b) => (a.desde || "").localeCompare(b.desde || "")).map((p) => `${textoPrecio(p)} ${p.desde ? "desde " + fechaAR(p.desde) : "inicial"}`).join(" · ")}` : ""}</div>` : ""}
      <div class="row"><div class="field"><label class="lbl" for="cpP">Precio nuevo por ha</label><input id="cpP" inputmode="decimal" style="width:120px" autofocus></div>
        <div class="field"><label class="lbl" for="cpM">Moneda</label><select id="cpM">${opciones([["USD", "US$"], ["ARS", "$"]], pv?.moneda || "USD")}</select></div></div>
      ${primero ? "" : `<div class="col" style="gap:6px">
        <label class="row small cp-op"><input type="radio" name="cpModo" value="fecha" checked> <span>Cambió la tarifa: rige desde el <input type="date" id="cpD" value="${hoy()}" style="width:auto;display:inline-block;margin-left:4px"></span></label>
        <label class="row small cp-op"><input type="radio" name="cpModo" value="todo"> <span>Corregir el precio: estaba mal, vale para todas las fechas${fechaIni ? ` (todas las labores de este tipo, desde el ${fechaAR(fechaIni)})` : ""}</span></label></div>`}
      <div class="small muted" id="cpReemp"></div>
      <label class="row small" id="cpAct"><input type="checkbox" id="cpUpd" checked> <span id="cpTxt"></span></label>
      <div class="small muted" id="cpNota"></div>
      <div class="pie"><button id="mNo">Cancelar</button><button class="primary" id="cpOk">Guardar precio</button></div>`, (m, close) => {
      const $ = (q) => m.querySelector(q);
      const modo = () => (primero ? "todo" : m.querySelector('input[name="cpModo"]:checked').value);
      const desde = () => (modo() === "todo" ? null : $("#cpD").value || hoy());
      /* Precios cargados que el nuevo reemplaza: los posteriores a la fecha (todos si se corrige) */
      const reemplaza = () => { const d = desde(); return ps.filter((p) => (d ? (p.desde || "") >= d : true)).sort((a, b) => (a.desde || "").localeCompare(b.desde || "")); };
      const txt = () => {
        const d = desde(); const n = afectadas(d).length; const r = reemplaza();
        $("#cpReemp").textContent = !primero && r.length && (modo() === "todo" ? ps.length > 1 : true) ? `Reemplaza ${r.map((p) => `${textoPrecio(p)} ${p.desde ? "desde " + fechaAR(p.desde) : "inicial"}`).join(" y ")}.` : "";
        $("#cpAct").hidden = !n;
        $("#cpTxt").textContent = `Poner el precio nuevo a ${n === 1 ? "la labor ya cargada" : `las ${n} labores ya cargadas`}${d ? " desde el " + fechaAR(d) : ""}`;
        $("#cpNota").textContent = primero ? "Rige para todas las labores de este tipo." : modo() === "todo" ? "Las labores con precio puesto a mano no cambian." : "Las labores anteriores a esa fecha conservan el precio que tenían. Las puestas a mano no cambian.";
      };
      txt(); if ($("#cpD")) { $("#cpD").onchange = txt; $("#cpD").onclick = () => { m.querySelector('input[value="fecha"]').checked = true; txt(); }; }
      m.querySelectorAll('input[name="cpModo"]').forEach((r) => (r.onchange = txt));
      $("#mNo").onclick = () => { close(); despues && despues(); };
      $("#cpOk").onclick = async () => {
        const p = num($("#cpP").value); if (p == null) { $("#cpP").focus(); return; }
        const fin = cargando("Guardando…");
        try {
          const d = desde(); const nuevoP = { desde: d, precio: p, moneda: $("#cpM").value };
          const fuera = new Set(reemplaza());
          t.precios = [...ps.filter((x) => !fuera.has(x)), nuevoP];
          await guardar("labores_tipo", t);
          if ($("#cpUpd").checked && !$("#cpAct").hidden) {
            const ls = afectadas(d);
            for (const l of ls) { const pc = precioCatalogo(t, l.fecha || hoy()); if (pc) { l.costo_ha = pc.precio; l.moneda = pc.moneda; l.costo_estado = "catalogo"; } }
            if (ls.length) await DB.guardarVarios("labores", ls);
          }
          close(); toast("Precio actualizado"); despues ? despues() : refrescar();
        } catch (e) { toast(e.message, 7000); } finally { fin(); }
      };
    });
  },
};

Vistas.catalogo = function () {
  const el = document.getElementById("v-catalogo");
  const f = S.filtroCat || (S.filtroCat = { inactivas: false });
  const g = {}; for (const t of S.d.labores_tipo) if (f.inactivas || t.activo !== false) (g[t.categoria || "Otra"] ??= []).push(t);
  const sinPrecio = S.d.labores_tipo.filter((t) => t.activo !== false && !precioCatalogo(t)).length;
  const usosCamp = (id) => S.d.labores.filter((l) => l.labor_tipo_id === id && l.campana === S.campana);
  el.innerHTML = `<div class="page-in">
    <div class="page-head"><h1>Precios de labores</h1><button class="primary" id="bNC">+ Labor</button></div>
    ${!S.esquemaOk ? avisoEsquema() : ""}
    <div class="small muted" style="max-width:70ch">Cada labor tiene un precio por hectárea que se aplica solo al cargarla en un lote. Cuando cambia la tarifa, tocá la labor y "Cambiar precio": las labores anteriores conservan el precio que tenían.</div>
    ${sinPrecio ? `<div class="aviso">${sinPrecio} labor${sinPrecio > 1 ? "es" : ""} del catálogo sin precio. Tocalas para ponérselo.</div>` : ""}
    <div class="filtros"><label class="row small"><input type="checkbox" id="cInac" ${f.inactivas ? "checked" : ""}> Mostrar también las inactivas</label></div>
    ${Object.keys(g).length ? TIPOS_LABOR.filter((c) => g[c]).map((c) => `<div class="card" style="padding:0"><div style="padding:12px 14px 0"><h2>${esc(c)}</h2></div><div class="tablewrap"><table class="t fija"><tr><th style="width:34%">Labor</th><th class="right" style="width:18%">Precio vigente</th><th class="hide-m" style="width:11%">Desde</th><th class="hide-m" style="width:25%">Insumos que lleva</th><th class="right" style="width:12%">${esc(S.campana)}</th></tr>
      ${g[c].sort((a, b) => a.nombre.localeCompare(b.nombre)).map((t) => { const p = precioCatalogo(t); const u = usosCamp(t.id); return `<tr class="click" data-t="${t.id}"><td><b>${esc(t.nombre)}</b>${t.activo === false ? ' <span class="pill mut">inactiva</span>' : ""}${t.notas ? `<div class="small muted">${esc(t.notas)}</div>` : ""}</td><td class="num right">${p ? textoPrecio(p) : '<span class="pill warn">sin precio</span>'}</td><td class="num small hide-m">${p?.desde ? fechaAR(p.desde) : p ? "inicial" : ""}</td><td class="small hide-m">${(t.insumos || []).map((i) => `${esc(i.nombre)} ${fmt(i.dosis, 2)} ${esc(i.unidad)}`).join("<br>") || "—"}</td><td class="num right">${u.length ? `${u.length} · ${fmt(u.reduce((a, l) => a + (Number(l.superficie_ha) || 0), 0), 0)} ha` : ""}</td></tr>`; }).join("")}</table></div></div>`).join("")
      : `<div class="empty">El catálogo está vacío. Agregá las labores que hacés habitualmente con su precio por hectárea.</div>`}
  </div>`;
  el.querySelector("#bNC").onclick = () => Catalogo.form(null);
  el.querySelector("#cInac").onchange = (e) => { f.inactivas = e.target.checked; Vistas.catalogo(); };
  el.querySelectorAll("[data-t]").forEach((tr) => (tr.onclick = () => Catalogo.form(laborTipoDe(tr.dataset.t))));
};

function avisoEsquema() {
  return `<div class="aviso" style="border-color:var(--danger)"><b>Falta actualizar la base de datos.</b> En Supabase, abrí <b>SQL Editor → New query</b>, pegá el contenido de <code>supabase/migracion_04.sql</code> (está en tu repositorio de GitHub) y tocá <b>Run</b>. Después recargá esta página. Hasta entonces, el catálogo de labores, los nombres alternativos y el control de remitos y los molinos, mangas y caminos del mapa no se pueden guardar.</div>`;
}
