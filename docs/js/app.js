"use strict";
/* ============ Utilidades y estado común ============ */
const CULTIVOS = {
  "Maíz": "#E3B23C", "Soja": "#5E9E3F", "Soja 2da": "#9BC46A", "Trigo": "#D2B37A", "Cebada": "#B98B4E",
  "Girasol": "#F08A24", "Avena": "#A3B86C", "Sorgo": "#A85B3A", "Maíz de pastoreo": "#B8862B", "Pastura": "#2E8B7A", "Verdeo": "#6CC4A1",
  "Ryegrass": "#3FA7C9", "Promoción de ryegrass": "#8FCFE0", "Colza": "#E8D44D", "Centeno": "#B5A27A", "Moha": "#9DB35A", "Vicia": "#7E6BB0", "Arveja": "#6FA86A", "Campo natural": "#7D8F4E", "Barbecho": "#9C8B7A", "Otro": "#8E7CC3",
};
const SIN = "#7C8794";
/* Categorías de labor: agrupan el catálogo y deciden qué datos se piden (las pulverizaciones llevan condiciones de aplicación) */
const TIPOS_LABOR = ["Siembra", "Pulverización", "Fertilización", "Cosecha", "Labranza", "Rolo", "Picado", "Enfardado", "Embolsado", "Desmalezado", "Flete", "Otra"];
const CATALOGO_INICIAL = [
  ["Pulverización terrestre", "Pulverización"], ["Pulverización aérea", "Pulverización"],
  ["Siembra directa grano grueso", "Siembra"], ["Siembra directa grano fino", "Siembra"], ["Siembra de pasturas y verdeos", "Siembra"],
  ["Fertilización al voleo", "Fertilización"], ["Fertilización incorporada", "Fertilización"],
  ["Cosecha grano grueso", "Cosecha"], ["Cosecha grano fino", "Cosecha"],
  ["Rastra de discos", "Labranza"], ["Disco doble acción", "Labranza"], ["Cincel / descompactador", "Labranza"], ["Rastra de dientes", "Labranza"],
  ["Rolo", "Rolo"], ["Picado de forraje", "Picado"], ["Rollos", "Enfardado"], ["Embolsado de grano", "Embolsado"], ["Desmalezadora", "Desmalezado"],
];
const TIPOS_CON_INSUMOS = new Set(["Siembra", "Pulverización", "Fertilización"]);
const TIPOS_PRODUCTO = ["herbicida", "insecticida", "fungicida", "fertilizante", "semilla", "coadyuvante", "combustible", "servicio", "otro"];
const UNIDADES_DOSIS = ["L/ha", "cc/ha", "kg/ha", "g/ha", "u/ha"];

const S = {
  campana: campanaActual(),
  d: { lotes: [], siembras: [], rindes: [], infra: [], proveedores: [], productos: [], labores_tipo: [], comprobantes: [], ordenes: [], labores: [] },
  esquemaOk: true,
  vista: null,
};

function campanaActual() { const d = new Date(); const y = d.getMonth() >= 6 ? d.getFullYear() : d.getFullYear() - 1; return `${y}/${String(y + 1).slice(2)}`; }
function campanas() { const y = +campanaActual().slice(0, 4); const out = []; for (let i = y + 1; i >= y - 6; i--) out.push(`${i}/${String(i + 1).slice(2)}`); return out; }
function campanaDeFecha(f) { if (!f) return S.campana; const d = new Date(f + "T12:00"); const y = d.getMonth() >= 6 ? d.getFullYear() : d.getFullYear() - 1; return `${y}/${String(y + 1).slice(2)}`; }
const uid = () => nuevoId();
const hoy = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); };
const fmt = (n, d = 1) => n == null || n === "" || isNaN(n) ? "—" : Number(n).toLocaleString("es-AR", { minimumFractionDigits: d, maximumFractionDigits: d });
const fmtM = (n, mon = "USD", d = 0) => n == null || isNaN(n) ? "—" : (mon === "USD" ? "US$ " : "$ ") + fmt(n, d);
const fechaAR = (f) => f ? new Date(String(f).slice(0, 10) + "T12:00").toLocaleDateString("es-AR") : "—";
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const norm = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
const soloDig = (s) => String(s || "").replace(/\D/g, "");
const num = (v) => { if (v === "" || v == null) return null; const n = Number(String(v).replace(",", ".")); return isFinite(n) ? n : null; };

function haDe(geom) { try { return turf.area({ type: "Feature", geometry: geom }) / 10000; } catch (e) { return 0; } }
const loteDe = (id) => S.d.lotes.find((l) => l.id === id);
const subDe = (l, id) => (l?.subs || []).find((s) => s.id === id);
/* Un trabajo puede ser en el lote completo (sub_id vacío) o en uno o varios sectores ("idA,idB") */
/* Sector del campo de un lote: el establecimiento cargado, o el que figura en el nombre ("32 Santa Clara Norte").
   Los lotes sin sector en el nombre (Casco, Feed Lot…) toman el del lote vecino más cercano. */
const SECTORES = ["Santa Clara Norte", "Santa Clara Sur", "Flores Chicas"];
function sectorPorNombre(l) { if (l.campo) return l.campo; const n = norm(l.nombre); return SECTORES.find((s) => n.endsWith(norm(s))) || null; }
function sectorDe(l) {
  const s = sectorPorNombre(l); if (s) return s;
  try {
    const c = turf.centroid({ type: "Feature", geometry: l.geom }).geometry.coordinates; let mejor = null, dmin = Infinity;
    for (const v of S.d.lotes) { const sv = sectorPorNombre(v); if (!sv || v.id === l.id) continue; const cv = turf.centroid({ type: "Feature", geometry: v.geom }).geometry.coordinates; const d = (cv[0] - c[0]) ** 2 + (cv[1] - c[1]) ** 2; if (d < dmin) { dmin = d; mejor = sv; } }
    return mejor;
  } catch (e) { return null; }
}
const subIds = (v) => (v ? String(v).split(",").filter(Boolean) : []);
const subsDe = (l, v) => subIds(v).map((id) => subDe(l, id)).filter(Boolean);
function nombreUbic(loteId, subId) { const l = loteDe(loteId); if (!l) return "Sin lote"; const ss = subsDe(l, subId); return l.nombre + (ss.length ? " · " + ss.map((s) => s.nombre).join(" + ") : ""); }
function haUbic(loteId, subId) { const l = loteDe(loteId); if (!l) return null; const ss = subsDe(l, subId); return ss.length ? ss.reduce((a, s) => a + haDe(s.geom), 0) : haDe(l.geom); }
/* Casillas para elegir lote completo o uno o varios sectores. Guarda el valor en el input oculto y avisa con su onchange. */
function pintarSectores(chips, oculto, l, valor) {
  const ss = l?.subs || []; const sel = new Set(subIds(valor).filter((id) => ss.some((s) => s.id === id)));
  const fijar = () => { const v = sel.size && sel.size < ss.length ? ss.filter((s) => sel.has(s.id)).map((s) => s.id).join(",") : ""; oculto.value = v; };
  const pintar = () => {
    chips.innerHTML = `<label class="chip" style="cursor:pointer;padding:5px 10px"><input type="checkbox" data-sc="" ${!sel.size ? "checked" : ""}> Lote completo</label>` + ss.map((s) => `<label class="chip" style="cursor:pointer;padding:5px 10px"><input type="checkbox" data-sc="${s.id}" ${sel.has(s.id) ? "checked" : ""}> ${esc(s.nombre)} <span class="muted num">${fmt(haDe(s.geom))} ha</span></label>`).join("");
    chips.querySelectorAll("[data-sc]").forEach((ck) => (ck.onchange = () => {
      const id = ck.dataset.sc;
      if (!id) sel.clear(); else { ck.checked ? sel.add(id) : sel.delete(id); if (sel.size === ss.length) sel.clear(); }
      fijar(); pintar(); oculto.onchange && oculto.onchange();
    }));
  };
  fijar(); pintar();
}
const proveedorDe = (id) => S.d.proveedores.find((p) => p.id === id);
const productoDe = (id) => S.d.productos.find((p) => p.id === id);
const contratistas = () => S.d.proveedores.filter((p) => p.tipo === "contratista" || p.tipo === "ambos");

/* Cultivos */
function ordenSiembras(a, b) { return (a.fecha || "9999").localeCompare(b.fecha || "9999") || (a.creado || "").localeCompare(b.creado || ""); }
/* Cultivos que se mantienen de una campaña a la siguiente hasta que se cargue otro */
const PERENNES = new Set(["Campo natural", "Promoción de ryegrass", "Pastura"]);
function cultivosCargados(l, subId, c) { const ids = subId === undefined ? null : subIds(subId); return S.d.siembras.filter((s) => s.lote_id === l.id && s.campana === c && (!ids || !s.sub_id || ids.includes(s.sub_id))).sort(ordenSiembras); }
/* Si en la campaña no hay nada cargado y la última campaña con datos terminó con un cultivo perenne, ese cultivo continúa */
function cultivoHeredado(l, subId, c) {
  const anteriores = [...new Set(S.d.siembras.filter((s) => s.lote_id === l.id && s.campana < c).map((s) => s.campana))].sort().reverse();
  for (const ca of anteriores) {
    const cs = cultivosCargados(l, subId, ca);
    if (!cs.length) continue;
    const ult = cs[cs.length - 1];
    return PERENNES.has(ult.cultivo) ? { ...ult, campana: c, heredado: true, desde_campana: ult.heredado ? ult.desde_campana : ca } : null;
  }
  return null;
}
function cultivosDe(l, subId, c = S.campana) {
  const r = cultivosCargados(l, subId, c); if (r.length) return r;
  if (subId === undefined && (l.subs || []).length) { const hs = l.subs.map((sb) => cultivoHeredado(l, sb.id, c)).filter(Boolean); if (hs.length) return hs; }
  const h = cultivoHeredado(l, subId, c); return h ? [h] : [];
}
function siembraDe(l, c = S.campana) { return cultivosDe(l, undefined, c)[0]; }
/* Cultivos propios: los que el usuario agrega se guardan con la siembra y aparecen en la lista desde entonces */
const PALETA_EXTRA = ["#C0632E", "#4C8FBF", "#B04C7A", "#5FA39A", "#C9A227", "#7A8C2E", "#8C5AB5", "#D17A9A", "#3E7C59", "#A0522D"];
function colorCult(n) { if (CULTIVOS[n]) return CULTIVOS[n]; if (!n) return CULTIVOS.Otro; let h = 0; for (const ch of String(n)) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return PALETA_EXTRA[h % PALETA_EXTRA.length]; }
S.cultivosNuevos = [];
function listaCultivos() {
  const extra = [...new Set([...S.d.siembras.map((s) => s.cultivo), ...S.cultivosNuevos].filter((c) => c && !CULTIVOS[c]))].sort((a, b) => a.localeCompare(b, "es"));
  return [...Object.keys(CULTIVOS).filter((k) => k !== "Otro"), ...extra, "Otro"];
}
function opcionesCultivos(sel) { return opciones(listaCultivos(), sel) + `<option value="__nuevo">+ Agregar otro cultivo…</option>`; }
/* Al elegir "Agregar otro cultivo" en un select, pide el nombre y lo deja elegido */
function selectCultivo(sel, alCambiar) {
  let previo = sel.value;
  sel.addEventListener("change", () => {
    if (sel.value !== "__nuevo") { previo = sel.value; return; }
    sel.value = previo;
    modal(`<h4>Agregar un cultivo</h4><div class="field"><label class="lbl" for="ncNom">Nombre del cultivo</label><input id="ncNom" placeholder="Ej. Colza" autofocus></div>
      <div class="small muted">Queda en la lista para todos los usuarios desde que lo cargás en un lote.</div>
      <div class="pie"><button id="mNo">Cancelar</button><button class="primary" id="mOk">Agregar</button></div>`, (m, close) => {
      const ok = () => {
        const v = m.querySelector("#ncNom").value.trim().replace(/\s+/g, " "); if (!v) return;
        const ya = listaCultivos().find((c) => norm(c) === norm(v)); const nombre = ya || v.charAt(0).toUpperCase() + v.slice(1);
        if (!ya) S.cultivosNuevos.push(nombre);
        const vacio = sel.querySelector('option[value=""]') ? '<option value="">Elegir cultivo…</option>' : "";
        sel.innerHTML = vacio + opcionesCultivos(nombre); sel.value = nombre; previo = nombre; close(); alCambiar && alCambiar(nombre);
      };
      m.querySelector("#mNo").onclick = close; m.querySelector("#mOk").onclick = ok; m.querySelector("#ncNom").onkeydown = (e) => { if (e.key === "Enter") ok(); };
    });
  });
}
function colorDe(l) { const s = siembraDe(l); return s ? colorCult(s.cultivo) : SIN; }
function colorSub(l, sub) { const s = cultivosDe(l, sub.id)[0]; return s ? colorCult(s.cultivo) : SIN; }
function textoCultivos(l, subId) { return [...new Set(cultivosDe(l, subId).map((s) => s.cultivo))].join(" / "); }

/* Unidades y costos */
function dosisABase(dosis, unidad) { const d = Number(dosis) || 0; switch (unidad) { case "cc/ha": return [d / 1000, "L"]; case "g/ha": return [d / 1000, "kg"]; case "kg/ha": return [d, "kg"]; case "u/ha": return [d, "u"]; default: return [d, "L"]; } }
function cantidadInsumo(ins, ha) { const [b, u] = dosisABase(ins.dosis, ins.unidad); return { cant: b * (Number(ha) || 0), unidad: u }; }
function aUSD(monto, moneda, tc) { if (monto == null) return null; if (moneda === "USD") return monto; return tc ? monto / tc : null; }
/* Precio vigente de cada insumo en US$ por unidad: el de la última factura confirmada (por fecha); si no hay, el precio de referencia cargado a mano */
function preciosDetalle() {
  const out = {};
  const comps = S.d.comprobantes.filter((c) => c.estado === "confirmado" && (c.tipo === "factura" || c.tipo === "nota_debito" || c.tipo === "otro")).sort((a, b) => (a.fecha || "").localeCompare(b.fecha || "") || (a.creado || "").localeCompare(b.creado || ""));
  for (const c of comps) for (const it of c.items || []) {
    if (!it.producto_id || !it.precio_unitario) continue;
    const pu = aUSD(Number(it.precio_unitario), c.moneda, Number(c.tipo_cambio));
    if (pu != null) out[it.producto_id] = { usd: pu, fecha: c.fecha, origen: `${nombreTipoCompCorto(c.tipo)} ${c.numero || ""} · ${c.proveedor_nombre || ""}`.trim() };
  }
  for (const p of S.d.productos) if (!out[p.id] && p.precio != null && (p.moneda || "USD") === "USD") out[p.id] = { usd: Number(p.precio), fecha: null, origen: "precio de referencia" };
  return out;
}
function preciosProductos() { const d = preciosDetalle(); const o = {}; for (const k in d) o[k] = d[k].usd; return o; }
/* Precio de los insumos para los costos de las labores: promedio ponderado de lo facturado en la campaña de la labor
   (cantidad × precio de cada factura; las notas de crédito restan). Si en esa campaña no hay facturas del insumo,
   se usa el último precio facturado o, si no hay, el precio de referencia. */
let _precCamp = { k: null, m: {} };
function preciosCampanaDetalle(camp) {
  const k = `${S.datosV || 0}|${S.d.comprobantes.length}|${S.d.productos.length}`;
  if (_precCamp.k !== k) _precCamp = { k, m: {} };
  if (_precCamp.m[camp]) return _precCamp.m[camp];
  const suma = {};
  for (const c of S.d.comprobantes) {
    if (c.estado !== "confirmado" || !["factura", "nota_debito", "otro", "nota_credito"].includes(c.tipo) || (c.campana || campanaDeFecha(c.fecha)) !== camp) continue;
    const sg = c.tipo === "nota_credito" ? -1 : 1;
    for (const it of c.items || []) {
      const q = Number(it.cantidad); if (!it.producto_id || it.ignorar || !it.precio_unitario || !q) continue;
      const pu = aUSD(Number(it.precio_unitario), c.moneda, Number(c.tipo_cambio)); if (pu == null) continue;
      const s = (suma[it.producto_id] ??= { q: 0, usd: 0, n: 0 }); s.q += sg * q; s.usd += sg * q * pu; if (sg > 0) s.n++;
    }
  }
  const out = {};
  for (const [pid, s] of Object.entries(suma)) if (s.q > 1e-9 && s.usd > 0 && s.n) out[pid] = { usd: s.usd / s.q, cant: s.q, origen: `promedio de ${s.n} factura${s.n > 1 ? "s" : ""} de la campaña ${camp}` };
  const ult = preciosDetalle();
  for (const pid in ult) if (!out[pid]) out[pid] = { ...ult[pid], origen: ult[pid].origen === "precio de referencia" ? "precio de referencia" : `sin facturas en ${camp}: ${ult[pid].origen}` };
  return (_precCamp.m[camp] = out);
}
function preciosCampana(camp) { const d = preciosCampanaDetalle(camp); const o = {}; for (const k in d) o[k] = d[k].usd; return o; }
const nombreTipoCompCorto = (t) => ({ factura: "Factura", remito: "Remito", nota_credito: "N. crédito", nota_debito: "N. débito", ajuste: "Ajuste" }[t] || "Comprob.");
/* Stock del galpón: entra por remitos/facturas confirmados (y ajustes de inventario), sale por labores realizadas */
/* Inventario inicial: un ajuste marcado como inicio fija el stock de sus insumos en ese momento.
   Lo cargado antes de ese momento (labores, remitos) no mueve el stock: se hizo con stock anterior.
   Los insumos que no figuran en ningún inventario usan el inventario general. */
function iniciosStock() {
  let glob = null; const por = {};
  for (const c of S.d.comprobantes) {
    if (c.tipo !== "ajuste" || c.estado !== "confirmado" || !c.ia?.inicio) continue;
    const m = { fecha: c.fecha, momento: c.ia.momento || c.fecha + "T03:00:00.000Z", comp: c.id };
    if (c.ia.global && (!glob || m.momento > glob.momento)) glob = m;
    for (const it of c.items || []) if (it.producto_id && (!por[it.producto_id] || m.momento > por[it.producto_id].momento)) por[it.producto_id] = m;
  }
  return { glob, por };
}
function cuentaStock(ini, prodId, fecha, creado, compId) {
  const m = ini.por[prodId] || ini.glob; if (!m) return true;
  if (compId && compId === m.comp) return true;
  if (compId) { const c = S.d.comprobantes.find((x) => x.id === compId); if (c?.ia?.inicio) return false; }
  if (!fecha) return (creado || "") > m.momento;
  if (fecha !== m.fecha) return fecha > m.fecha;
  return (creado || "") > m.momento;
}
/* Al galpón entra lo que llega con remito (y los ajustes de inventario). Las facturas nunca mueven stock:
   sirven para controlar que lo remitido se haya facturado. */
/* Números de comprobante: "0004-00017029", "4-17029" y "17029" son el mismo si coincide el número (y el punto de venta, si están los dos) */
function partesNumero(x) {
  const t = String(x || "").trim(); if (!/\d/.test(t)) return null;
  const m = t.match(/(\d+)\D+(\d+)\s*$/);
  const z = (v) => v.replace(/^0+/, "") || "0";
  return m ? { pv: z(m[1]), n: z(m[2]) } : { pv: null, n: z(t.replace(/\D/g, "")) };
}
function mismoNumeroComp(a, b) { const x = partesNumero(a), y = partesNumero(b); return !!x && !!y && x.n === y.n && (!x.pv || !y.pv || x.pv === y.pv); }
/* Otro comprobante igual ya cargado: mismo proveedor, tipo y número */
function mismoComprobante(c) { return c.numero && c.proveedor_id ? S.d.comprobantes.find((x) => x.id !== c.id && x.proveedor_id === c.proveedor_id && x.tipo === c.tipo && mismoNumeroComp(x.numero, c.numero)) : null; }
function entraAlStock(c) { return c.estado === "confirmado" && (c.tipo === "ajuste" || (c.tipo === "remito" && c.mueve_stock !== false)); }
function stockProductos() {
  const st = {}; const ini = iniciosStock();
  const a = (id) => (st[id] ??= { entra: 0, sale: 0, ordenes: 0 });
  for (const c of S.d.comprobantes) {
    if (!entraAlStock(c)) continue;
    for (const it of c.items || []) if (it.producto_id && !it.ignorar && cuentaStock(ini, it.producto_id, c.fecha, c.creado, c.id)) a(it.producto_id).entra += Number(it.cantidad) || 0;
  }
  for (const l of S.d.labores) for (const ins of l.insumos || []) if (ins.producto_id && cuentaStock(ini, ins.producto_id, l.fecha, l.creado)) a(ins.producto_id).sale += ins.cantidad != null ? Number(ins.cantidad) : cantidadInsumo(ins, l.superficie_ha).cant;
  for (const o of S.d.ordenes) if (o.estado === "pendiente" || o.estado === "en_curso") for (const ins of o.insumos || []) if (ins.producto_id) a(ins.producto_id).ordenes += ins.cantidad != null ? Number(ins.cantidad) : cantidadInsumo(ins, o.superficie_ha).cant;
  return st;
}
/* ---------- Catálogo de labores ---------- */
const laborTipoDe = (id) => S.d.labores_tipo.find((t) => t.id === id);
function nombreLabor(l) { return laborTipoDe(l?.labor_tipo_id)?.nombre || l?.tipo || "Labor"; }
/* Cultivo al que corresponde una labor: el que se sembró con ella, o el que tiene el lote en esa campaña */
function cultivoDeLabor(l) {
  const ids = l?.condiciones?.siembra_ids || (l?.condiciones?.siembra_id ? [l.condiciones.siembra_id] : []);
  const sem = [...new Set(ids.map((id) => S.d.siembras.find((s) => s.id === id)?.cultivo).filter(Boolean))];
  if (sem.length) return sem.join(" + ");
  const lo = loteDe(l?.lote_id); if (!lo) return "Sin cultivo";
  const cs = [...new Set(cultivosCargados(lo, l.sub_id || undefined, l.campana).map((s) => s.cultivo).filter(Boolean))];
  return cs.join(" + ") || "Sin cultivo";
}
/* "20 de Girasol, 19 de Maíz" */
function usosPorCultivo(ls) {
  const g = {}; for (const l of ls) { const c = cultivoDeLabor(l); g[c] = (g[c] || 0) + 1; }
  return Object.entries(g).sort((a, b) => b[1] - a[1]);
}
/* Precio del catálogo que rige en una fecha. El primer precio cargado rige desde siempre. */
function precioCatalogo(t, fecha = hoy()) {
  const ps = (t?.precios || []).filter((p) => p.precio != null).sort((a, b) => (a.desde || "").localeCompare(b.desde || ""));
  let v = null; for (const p of ps) if (!p.desde || p.desde <= fecha) v = p;
  return v;
}
const conPrecio = (l) => l.costo_ha != null && l.costo_estado !== "a_definir";
function opcionesCatalogo(sel, extra = true) {
  const g = {}; for (const t of S.d.labores_tipo) if (t.activo !== false || t.id === sel) (g[t.categoria || "Otra"] ??= []).push(t);
  return `<option value="">Elegir labor…</option>` + TIPOS_LABOR.filter((c) => g[c]).map((c) => `<optgroup label="${esc(c)}">${g[c].sort((a, b) => a.nombre.localeCompare(b.nombre)).map((t) => { const p = precioCatalogo(t); return `<option value="${t.id}" ${t.id === sel ? "selected" : ""}>${esc(t.nombre)}${p ? ` · ${p.moneda === "ARS" ? "$" : "US$"} ${fmt(p.precio, 2)}/ha` : ""}</option>`; }).join("")}</optgroup>`).join("") + (extra ? `<option value="__nueva">+ Agregar una labor nueva…</option>` : "");
}
/* ---------- Insumos ---------- */
const unidadDosis = (p) => ({ kg: "kg/ha", u: "u/ha" }[p?.unidad] || "L/ha");
function opcionesProductos(sel, extra = true) {
  const g = {}; for (const p of S.d.productos) (g[p.tipo || "otro"] ??= []).push(p);
  return `<option value="">Elegir insumo…</option>` + TIPOS_PRODUCTO.filter((t) => g[t]).map((t) => `<optgroup label="${esc(t[0].toUpperCase() + t.slice(1))}">${g[t].sort((a, b) => a.nombre.localeCompare(b.nombre)).map((p) => `<option value="${p.id}" ${p.id === sel ? "selected" : ""}>${esc(p.nombre)}${p.principio_activo ? " · " + esc(p.principio_activo) : ""}</option>`).join("")}</optgroup>`).join("") + (extra ? `<option value="__nuevo">+ Crear un insumo nuevo…</option>` : "");
}
/* Clave para reconocer un nombre de insumo sin importar envase, mayúsculas ni acentos */
function claveInsumo(s) {
  return norm(s).replace(/\b(x\s*)?\d+([ .,]\d+)?\s*(l|lt|lts|litro|litros|kg|kgs|kilo|kilos|cc|ml|g|gr|grs)\b/g, " ").replace(/\b(x|bidon|bidones|bid|bolsa|bolsas|bls|envase|envases|caja|cajas|pack|unid|unidad|unidades|un|tambor|tambores|bigbag|big bag)\b/g, " ").replace(/\s+/g, " ").trim();
}
function productoPorTexto(txt) {
  const k = claveInsumo(txt); if (!k) return null;
  return S.d.productos.find((p) => claveInsumo(p.nombre) === k || (p.alias || []).some((a) => claveInsumo(a.texto ?? a) === k)) || null;
}
/* Editor de lista de insumos (producto de la lista + dosis por ha). lista se modifica en el lugar. */
function editorInsumos(cont, lista, opts = {}) {
  const ha = opts.ha || (() => 0);
  const totFila = (row, i) => { const el = row.querySelector(".tot"); if (!el) return; const t = cantidadInsumo(i, ha()); el.textContent = i.dosis && ha() ? fmt(t.cant, 1) + " " + t.unidad : ""; };
  const ed = {
    pintar() {
      cont.innerHTML = lista.length ? lista.map((i, k) => `<div class="ins-row" data-k="${k}"><div class="col" style="gap:2px;min-width:0"><select data-f="producto_id" aria-label="Insumo">${opcionesProductos(i.producto_id)}</select>${!i.producto_id && i.nombre ? `<span class="small" style="color:var(--warn)">Dictado: «${esc(i.nombre)}». Elegí el insumo de la lista.</span>` : ""}</div><input data-f="dosis" inputmode="decimal" value="${i.dosis ?? ""}" placeholder="Dosis" aria-label="Dosis por ha"><select data-f="unidad" aria-label="Unidad">${opciones(UNIDADES_DOSIS, i.unidad)}</select><span class="num small tot"></span><button type="button" class="ghost small danger" data-q="${k}" title="Quitar insumo">✕</button></div>`).join("") : `<div class="small muted">${opts.vacio || "Sin insumos."}</div>`;
      cont.querySelectorAll("[data-k]").forEach((row) => {
        const i = lista[+row.dataset.k]; totFila(row, i);
        row.querySelector("[data-f=dosis]").oninput = (e) => { i.dosis = num(e.target.value); totFila(row, i); };
        row.querySelector("[data-f=unidad]").onchange = (e) => { i.unidad = e.target.value; totFila(row, i); };
        row.querySelector("[data-f=producto_id]").onchange = (e) => {
          const v = e.target.value;
          if (v === "__nuevo") { e.target.value = i.producto_id || ""; Insumos.formProducto(null, (p) => { i.producto_id = p.id; i.nombre = p.nombre; i.unidad = unidadDosis(p); ed.pintar(); }, { nombre: i.nombre, tipo: opts.tipoDef?.() }); return; }
          const p = productoDe(v); i.producto_id = p?.id || null; i.nombre = p?.nombre || ""; if (p && dosisABase(1, i.unidad)[1] !== (p.unidad || "L")) i.unidad = unidadDosis(p); ed.pintar();
        };
      });
      cont.querySelectorAll("[data-q]").forEach((b) => (b.onclick = () => { lista.splice(+b.dataset.q, 1); ed.pintar(); }));
    },
    agregar() { lista.push({ producto_id: null, nombre: "", dosis: null, unidad: "L/ha" }); ed.pintar(); cont.querySelector(`[data-k="${lista.length - 1}"] select`)?.focus(); },
    reemplazar(nueva) { lista.splice(0, lista.length, ...nueva.map((i) => ({ ...i }))); ed.pintar(); },
    /* Devuelve los insumos listos para guardar, o null y un mensaje si falta elegir alguno */
    resultado() {
      const out = [];
      for (const i of lista) {
        if (!i.producto_id) { if (i.dosis || i.nombre) return { error: `Elegí de la lista el insumo${i.nombre ? " «" + i.nombre + "»" : ""}. Si no está, usá "Crear un insumo nuevo".` }; continue; }
        const p = productoDe(i.producto_id);
        out.push({ producto_id: p.id, nombre: p.nombre, dosis: i.dosis, unidad: i.unidad, cantidad: +cantidadInsumo(i, ha()).cant.toFixed(3) });
      }
      return { insumos: out };
    },
    refrescarTotales() { cont.querySelectorAll("[data-k]").forEach((row) => totFila(row, lista[+row.dataset.k])); },
  };
  ed.pintar();
  return ed;
}
function costoLabor(l, precios = preciosCampana(l.campana || campanaDeFecha(l.fecha))) {
  let ins = 0, insFalta = 0;
  for (const i of l.insumos || []) {
    const q = i.cantidad != null ? Number(i.cantidad) : cantidadInsumo(i, l.superficie_ha).cant;
    const p = precios[i.producto_id];
    if (p != null) ins += p * q; else if (q) insFalta++;
  }
  const lab = conPrecio(l) && l.superficie_ha ? Number(l.costo_ha) * Number(l.superficie_ha) : null;
  return { insumosUSD: ins, insumosSinPrecio: insFalta, labor: lab, moneda: l.moneda || "USD" };
}

/* ============ Interfaz común ============ */
let toastT;
function toast(msg, ms = 3500) { document.querySelectorAll(".toast").forEach((t) => t.remove()); const t = document.createElement("div"); t.className = "toast"; t.textContent = msg; document.body.appendChild(t); clearTimeout(toastT); toastT = setTimeout(() => t.remove(), ms); }
function modal(html, onMount, cls = "") {
  const bg = document.createElement("div"); bg.className = "modal-bg";
  bg.innerHTML = `<div class="modal ${cls}" role="dialog" aria-modal="true">${html}</div>`;
  document.body.appendChild(bg);
  const close = () => { bg.remove(); document.removeEventListener("keydown", onEsc); };
  const onEsc = (e) => { if (e.key === "Escape" && !S.drawing) close(); };
  document.addEventListener("keydown", onEsc);
  bg.addEventListener("mousedown", (e) => { if (e.target === bg) close(); });
  onMount && onMount(bg.firstChild, close);
  const f = bg.querySelector("[autofocus]") || bg.querySelector("input:not([type=checkbox]),select,textarea"); f && f.focus();
  return close;
}
function confirmar(txt, okTxt = "Eliminar") {
  return new Promise((res) => modal(`<h4>Confirmar</h4><p>${txt}</p><div class="pie"><button id="mNo">Cancelar</button><button class="primary" id="mSi">${okTxt}</button></div>`, (m, close) => {
    m.querySelector("#mNo").onclick = () => { close(); res(false); }; m.querySelector("#mSi").onclick = () => { close(); res(true); };
  }));
}
function cargando(msg) { const d = document.createElement("div"); d.className = "cargando"; d.innerHTML = `<div><span class="spin"></span>${esc(msg)}</div>`; document.body.appendChild(d); return () => d.remove(); }

/* Guardar y borrar manteniendo el estado en memoria */
async function guardar(t, fila) {
  await DB.guardar(t, fila);
  const arr = S.d[t]; const i = arr.findIndex((x) => x.id === fila.id);
  if (i >= 0) arr[i] = fila; else arr.push(fila);
  S.escrituras = (S.escrituras || 0) + 1; S.datosV = (S.datosV || 0) + 1;
  Red.guardarCopia();
  return fila;
}
async function borrar(t, id) { await DB.borrar(t, id); S.d[t] = S.d[t].filter((x) => x.id !== id); S.escrituras = (S.escrituras || 0) + 1; S.datosV = (S.datosV || 0) + 1; Red.guardarCopia(); }
/* Trae los datos de la nube y deja una copia en el equipo. Sin internet usa la copia del equipo. */
async function cargarDatos() {
  if (DB.modo === "nube" && Red.cola.length && navigator.onLine) { try { await Red.subirCola(); } catch (e) {} }
  let r;
  try {
    if (DB.modo === "nube" && Red.cola.length) throw Object.assign(new Error("Hay cambios sin subir"), { red: true }); /* no pisar lo que todavía no subió */
    /* Si mientras se traían los datos se guardó algo en este equipo, lo traído puede ser anterior a ese cambio:
       se vuelve a pedir, y si sigue cambiando se deja lo que hay en pantalla */
    for (let intento = 0; ; intento++) {
      const antes = S.escrituras || 0;
      r = await Promise.all(Object.keys(S.d).map((t) => DB.listar(t).catch((e) => { if (!e.red && (t === "labores_tipo" || t === "infra")) { S.esquemaOk = false; return []; } throw e; })));
      if ((S.escrituras || 0) === antes) break;
      if (intento >= 2) return;
    }
  } catch (e) {
    if (DB.modo !== "nube" || !(e.red || Red.esDeRed(e))) throw e;
    const copia = await Red.leerCopia();
    if (!copia) throw new Error("No hay internet y este equipo todavía no tiene los datos guardados. Abrí el programa una vez con internet.");
    Red.sinConexion = true;
    r = Object.keys(S.d).map((t) => copia[t] || []);
    Object.keys(S.d).forEach((t, i) => (S.d[t] = r[i]));
    S.datosV = (S.datosV || 0) + 1;
    normalizarDatos(); Red.pintar();
    return;
  }
  Object.keys(S.d).forEach((t, i) => (S.d[t] = r[i]));
  S.datosV = (S.datosV || 0) + 1;
  normalizarDatos();
  Red.sinConexion = false; Red.guardarCopia(new Date().toISOString()); Red.pintar();
}
function normalizarDatos() {
  for (const l of S.d.lotes) l.subs = l.subs || [];
  for (const p of S.d.productos) p.alias = p.alias || [];
  for (const p of S.d.proveedores) p.alias = p.alias || [];
  for (const c of S.d.comprobantes) c.remitos = c.remitos || [];
}

/* Selects */
function opcionesLotes(sel, conVacio = true) {
  const g = {}; for (const l of S.d.lotes) (g[l.campo || "Sin establecimiento"] ??= []).push(l);
  return (conVacio ? `<option value="">Elegir lote…</option>` : "") + Object.entries(g).sort().map(([c, ls]) => `<optgroup label="${esc(c)}">${ls.sort((a, b) => a.nombre.localeCompare(b.nombre, "es", { numeric: true })).map((l) => `<option value="${l.id}" ${l.id === sel ? "selected" : ""}>${esc(l.nombre)} · ${fmt(haDe(l.geom), 0)} ha</option>`).join("")}</optgroup>`).join("");
}
function opcionesSubs(l, sel) { return `<option value="">Lote completo</option>` + (l?.subs || []).map((s) => `<option value="${s.id}" ${s.id === sel ? "selected" : ""}>${esc(s.nombre)} · ${fmt(haDe(s.geom))} ha</option>`).join(""); }
const opciones = (arr, sel) => arr.map((v) => { const [val, txt] = Array.isArray(v) ? v : [v, v]; return `<option value="${esc(val)}" ${String(val) === String(sel ?? "") ? "selected" : ""}>${esc(txt)}</option>`; }).join("");
function datalistProductos(id = "dlProd") { return `<datalist id="${id}">${S.d.productos.map((p) => `<option value="${esc(p.nombre)}">`).join("")}</datalist>`; }
function datalistContratistas(id = "dlCont") { return `<datalist id="${id}">${S.d.proveedores.filter((p) => p.tipo !== "proveedor").map((p) => `<option value="${esc(p.nombre)}">`).join("")}</datalist>`; }
function buscarProducto(nombre) { const n = norm(nombre); if (!n) return null; return S.d.productos.find((p) => norm(p.nombre) === n) || null; }
/* Clave para comparar nombres de empresas sin S.A., S.R.L., etc. */
function claveEmpresa(s) { return norm(s).replace(/\b(s ?a|s ?r ?l|s ?a ?s|s ?a ?c ?i|s ?c ?a|soc anon|sociedad anonima|srl|sa|sas|saci|y cia|hnos|hermanos|e hijos)\b/g, " ").replace(/\s+/g, " ").trim(); }
function buscarProveedor(nombre, cuit) {
  const c = soloDig(cuit); if (c.length >= 10) { const p = S.d.proveedores.find((x) => soloDig(x.cuit) === c || (x.alias || []).some((a) => soloDig(a.cuit) === c)); if (p) return p; }
  const n = claveEmpresa(nombre); if (!n) return null;
  return S.d.proveedores.find((p) => claveEmpresa(p.nombre) === n || (p.alias || []).some((a) => claveEmpresa(a.texto ?? a) === n)) || S.d.proveedores.find((p) => n.length > 4 && (claveEmpresa(p.nombre).includes(n) || n.includes(claveEmpresa(p.nombre)))) || null;
}
/* ---------- Control de remitos contra facturas ---------- */
const esFactura = (c) => c.tipo === "factura" || c.tipo === "nota_debito" || c.tipo === "nota_credito" || c.tipo === "otro";
/* Remito id → factura confirmada que lo incluye */
/* Conciliación (punto de partida): facturas dadas por coincidentes con sus remitos y remitos viejos dados por facturados.
   Quedan fuera de la comparación de remitos contra facturas. Se guarda en ia.conciliado = { fecha, motivo }. */
const conciliado = (c) => !!c?.ia?.conciliado;
function fueraDeControl() {
  const s = new Set(S.d.comprobantes.filter(conciliado).map((c) => c.id));
  for (const f of S.d.comprobantes) if (conciliado(f) && esFactura(f)) for (const r of f.remitos || []) s.add(r);
  return s;
}
function remitosFacturados() {
  const m = new Map();
  for (const r of S.d.comprobantes) if (r.tipo === "remito" && conciliado(r)) m.set(r.id, { id: null, tipo: "conciliado", numero: "", fecha: r.ia.conciliado.fecha });
  for (const f of S.d.comprobantes) if (f.estado === "confirmado" && esFactura(f)) for (const r of f.remitos || []) m.set(r, f);
  return m;
}
const cantItems = (c, acc, sg = 1) => { for (const it of c.items || []) if (it.producto_id && !it.ignorar) acc[it.producto_id] = (acc[it.producto_id] || 0) + sg * (Number(it.cantidad) || 0); return acc; };
/* Una factura puede incluir varios remitos y un remito puede facturarse en partes, en varias facturas.
   Por eso se compara el grupo: las facturas que comparten remitos, contra todos esos remitos. */
function grupoFacturacion(inicio) {
  const F = new Map(), R = new Set(); const cola = [inicio];
  const facts = S.d.comprobantes.filter((f) => f.estado === "confirmado" && esFactura(f) && !conciliado(f));
  while (cola.length) {
    const x = cola.pop();
    if (esFactura(x)) { if (F.has(x.id)) continue; F.set(x.id, x); for (const r of x.remitos || []) if (!R.has(r)) { R.add(r); cola.push({ tipo: "remito", id: r }); } }
    else for (const f of facts) if (!F.has(f.id) && (f.remitos || []).includes(x.id)) cola.push(f);
  }
  return { facturas: [...F.values()], remitos: [...R].map((id) => S.d.comprobantes.find((r) => r.id === id && r.estado === "confirmado")).filter(Boolean) };
}
/* Diferencias del grupo de una factura (o de un remito): {producto_id: {recibido, facturado, dif}} con dif != 0 */
function difGrupo(g) {
  const rec = {}; for (const r of g.remitos) cantItems(r, rec);
  const fac = {}; for (const f of g.facturas) cantItems(f, fac, f.tipo === "nota_credito" ? -1 : 1);
  const out = {}; for (const k of new Set([...Object.keys(rec), ...Object.keys(fac)])) { const d = (fac[k] || 0) - (rec[k] || 0); if (Math.abs(d) > 0.001) out[k] = { recibido: rec[k] || 0, facturado: fac[k] || 0, dif: d }; }
  return out;
}
function difFactura(f) {
  if (!(f.remitos || []).length || conciliado(f)) return {};
  return difGrupo(grupoFacturacion(f));
}
/* Resumen de un proveedor: recibido vs facturado por insumo, remitos sin facturar y facturas con diferencias */
function controlProveedor(pid, campana) {
  const fuera = fueraDeControl();
  const comps = S.d.comprobantes.filter((c) => c.proveedor_id === pid && c.estado === "confirmado" && c.tipo !== "ajuste" && !fuera.has(c.id) && (!campana || c.campana === campana));
  const fact = remitosFacturados(); const porIns = {};
  const add = (k, campo, q) => ((porIns[k] ??= { recibido: 0, facturado: 0 })[campo] += q);
  let netoUSD = 0, sinTC = 0;
  for (const c of comps) {
    const sg = c.tipo === "nota_credito" ? -1 : 1;
    for (const it of c.items || []) {
      if (esFactura(c)) { const u = aUSD((it.subtotal ?? (it.cantidad || 0) * (it.precio_unitario || 0)) * sg, c.moneda, c.tipo_cambio); if (u != null) netoUSD += u; else if (it.precio_unitario) sinTC++; }
      if (!it.producto_id || it.ignorar) continue;
      const q = Number(it.cantidad) || 0;
      if (c.tipo === "remito") add(it.producto_id, "recibido", q);
      else add(it.producto_id, "facturado", sg * q);
    }
  }
  const remitosPend = comps.filter((c) => c.tipo === "remito" && !fact.has(c.id)).sort((a, b) => (a.fecha || "").localeCompare(b.fecha || ""));
  const facturasDif = comps.filter((c) => esFactura(c) && Object.keys(difFactura(c)).length);
  const difIns = Object.entries(porIns).filter(([, a]) => Math.abs(a.facturado - a.recibido) > 0.001);
  return { comps, porIns, difIns, remitosPend, facturasDif, netoUSD, sinTC };
}
/* Busca o crea un contratista por nombre. Devuelve {id, nombre} */
async function asegurarContratista(nombre) {
  nombre = String(nombre || "").trim(); if (!nombre) return { id: null, nombre: null };
  let p = buscarProveedor(nombre);
  if (p) { if (p.tipo === "proveedor") { p.tipo = "ambos"; await guardar("proveedores", p); } return { id: p.id, nombre: p.nombre }; }
  p = await guardar("proveedores", { id: uid(), nombre, tipo: "contratista" });
  return { id: p.id, nombre: p.nombre };
}
async function asegurarProducto(nombre, extra = {}) {
  nombre = String(nombre || "").trim(); if (!nombre) return null;
  let p = buscarProducto(nombre); if (p) return p;
  return guardar("productos", { id: uid(), nombre, tipo: extra.tipo || "otro", principio_activo: extra.principio_activo || null, concentracion: extra.concentracion || null, unidad: extra.unidad || "L" });
}

/* Descargas (CSV, JSON) */
function descargar(nombre, contenido, tipo) { const a = document.createElement("a"); a.href = URL.createObjectURL(contenido instanceof Blob ? contenido : new Blob([contenido], { type: tipo })); a.download = nombre; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500); }
function csv(filas) { return "﻿" + filas.map((r) => r.map((v) => { const s = v == null ? "" : typeof v === "number" ? String(v).replace(".", ",") : String(v); return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; }).join(";")).join("\r\n"); }

/* Imprimir un bloque HTML */
function imprimir(html) {
  const el = document.getElementById("imprimir"); el.innerHTML = html; el.hidden = false;
  document.body.classList.add("imprimiendo");
  const fin = () => { document.body.classList.remove("imprimiendo"); el.hidden = true; el.innerHTML = ""; window.removeEventListener("afterprint", fin); };
  window.addEventListener("afterprint", fin);
  setTimeout(() => window.print(), 50);
}

/* ============ Navegación ============ */
const Vistas = {};
function irA(v) { if (location.hash !== "#" + v) location.hash = v; else mostrarVista(v); }
function mostrarVista(v) {
  if (v === "mas") { menuMas(); v = S.vista || "mapa"; history.replaceState(null, "", "#" + v); }
  if (!Vistas[v]) v = "mapa";
  S.vista = v;
  document.querySelectorAll(".view").forEach((s) => (s.hidden = s.id !== "v-" + v));
  document.querySelectorAll("nav [data-v]").forEach((a) => a.classList.toggle("on", a.dataset.v === v));
  Vistas[v]();
}
window.addEventListener("hashchange", () => mostrarVista(location.hash.slice(1) || "mapa"));
/* Número de órdenes pendientes en el botón del mapa */
function badgeOrdenes() { const b = document.getElementById("ordBadge"); if (!b) return; const n = S.d.ordenes.filter((o) => o.estado === "pendiente" || o.estado === "en_curso").length; b.textContent = n; b.hidden = !n; }
function refrescar() { badgeOrdenes(); if (S.vista && Vistas[S.vista]) Vistas[S.vista](); }

function menuMas() {
  modal(`<h4>Más</h4><div class="col">
    <button class="big" data-ir="ordenes">Órdenes de trabajo</button>
    <button class="big" data-ir="comprobantes">Comprobantes</button>
    <button class="big" data-ir="proveedores">Proveedores</button>
    <button class="big" data-ir="catalogo">Precios de labores</button>
    <button class="big" id="mCuenta">Cuenta y datos</button></div>
    <div class="pie"><button id="mNo">Cerrar</button></div>`, (m, close) => {
    m.querySelectorAll("[data-ir]").forEach((b) => (b.onclick = () => { close(); irA(b.dataset.ir); }));
    m.querySelector("#mCuenta").onclick = () => { close(); menuCuenta(); };
    m.querySelector("#mNo").onclick = close;
  });
}

/* ============ Cuenta, exportar e importar ============ */
async function menuCuenta() {
  const nube = DB.modo === "nube";
  let dosPasos = false; if (nube) try { dosPasos = (await Seg.factores()).length > 0; } catch (e) {}
  modal(`<h4>Cuenta y datos</h4>
    <div class="small muted">${nube ? "Conectado como <b>" + esc(DB.usuario?.email) + "</b>" : "Modo prueba: los datos se guardan solo en este navegador. Para usarlo desde el teléfono y compartirlo, completá la configuración de Supabase (ver la guía de instalación)."}</div>
    ${nube ? `<h2>Seguridad</h2>
    <div class="row" style="justify-content:space-between"><span class="small">Verificación en dos pasos: ${dosPasos ? '<b style="color:var(--ok)">activada</b>' : '<b style="color:var(--danger)">no activada</b>'}</span>${dosPasos ? '<button class="ghost small" id="cMfaNo">Quitar</button>' : '<button class="primary small" id="cMfa">Activar</button>'}</div>
    <button id="cClave">Cambiar contraseña</button>` : ""}
    ${nube ? `<h2>Sin internet</h2>
    <div class="small muted">Los datos quedan guardados en este equipo y el programa abre sin internet. Lo que cargues sin señal se sube solo cuando vuelve la conexión. ${esc(Red.texto().t)}${Red.fecha ? `. Datos bajados el ${esc(new Date(Red.fecha).toLocaleString("es-AR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }))}` : ""}. ${esc(MapaSinRed.texto())}</div>
    <button id="cMapa">Bajar el mapa de los lotes para verlo sin internet</button>` : ""}
    <h2>Copia de seguridad</h2>
    <div class="small muted">Baja a esta computadora todos los datos y archivos (fotos de comprobantes, mapas de rinde, prescripciones) en un solo .zip. ${esc(Copia.texto())} Guardala también en un pendrive o disco externo.</div>
    <div class="col">
      <button id="cCopia" class="primary">Descargar copia de seguridad completa (.zip)</button>
      <button id="cImp">Recuperar desde una copia, o importar datos…</button>
      <button id="cExp" class="ghost small">Exportar solo los datos (.json)</button>
      <button id="cGeo" class="ghost small">Exportar contornos para QGIS (.geojson)</button>
      ${nube ? '<button id="cSalir" class="danger">Cerrar sesión</button>' : ""}
    </div>
    <div class="pie"><button id="mNo">Cerrar</button></div>`, (m, close) => {
    const $ = (q) => m.querySelector(q);
    $("#mNo").onclick = close;
    $("#cExp").onclick = async () => {
      const fin = cargando("Preparando la exportación…");
      try {
        const puntos = {}; for (const r of S.d.rindes) { try { const b = await DB.bajar("rindes", r.path || r.id + ".json"); if (b) puntos[r.id] = JSON.parse(await b.text()); } catch (e) {} }
        descargar(`Campo_Flores_Chicas_${hoy()}.json`, JSON.stringify({ app: "campo-flores-chicas", version: 2, exportado: new Date().toISOString(), tablas: S.d, puntos }), "application/json");
      } finally { fin(); }
      close();
    };
    $("#cImp").onclick = () => { close(); document.getElementById("fProj").click(); };
    $("#cCopia").onclick = () => { close(); Copia.descargar(); };
    if ($("#cMapa")) $("#cMapa").onclick = () => { close(); MapaSinRed.bajar(); };
    if ($("#cMfa")) $("#cMfa").onclick = () => { close(); Seg.activar(); };
    if ($("#cMfaNo")) $("#cMfaNo").onclick = () => { close(); Seg.desactivar(); };
    $("#cGeo").onclick = () => { exportarGeojson(); close(); };
    if (nube) {
      $("#cClave").onclick = () => { close(); pedirClaveNueva(); };
      $("#cSalir").onclick = async () => { await DB.salir(); location.reload(); };
    }
  });
}
function pedirClaveNueva() {
  modal(`<h4>Nueva contraseña</h4><div class="field"><label class="lbl" for="nc1">Contraseña nueva</label><input type="password" id="nc1" autocomplete="new-password"></div>
    <div class="pie"><button id="mNo">Cancelar</button><button class="primary" id="mOk">Guardar</button></div>`, (m, close) => {
    m.querySelector("#mNo").onclick = close;
    m.querySelector("#mOk").onclick = async () => { const v = m.querySelector("#nc1").value; if (v.length < 8) { toast("Usá al menos 8 caracteres."); return; } try { await DB.cambiarClave(v); close(); toast("Contraseña actualizada"); } catch (e) { toast(e.message, 6000); } };
  });
}
document.getElementById("fProj").onchange = async (e) => {
  const f = e.target.files[0]; e.target.value = ""; if (!f) return;
  if (/\.zip$/i.test(f.name)) { await Copia.restaurar(f); return; }
  let j; try { j = JSON.parse(await f.text()); } catch (err) { toast("El archivo no es un JSON válido."); return; }
  if (j.app !== "campo-flores-chicas") { toast("No es un archivo de esta plataforma."); return; }
  let tablas, puntos = j.puntos || {};
  if (j.version === 2) tablas = j.tablas;
  else {
    tablas = { lotes: [], siembras: [], rindes: j.rindes || [] };
    for (const l of j.lotes || []) {
      for (const s of l.siembras || []) tablas.siembras.push({ id: s.id || uid(), lote_id: l.id, sub_id: s.sub || null, campana: s.campana, cultivo: s.cultivo, hibrido: s.hibrido || null, fecha: s.fecha || null, notas: s.notas || null, creado: s.creado || null });
      tablas.lotes.push({ id: l.id, nombre: l.nombre, campo: l.campo || null, geom: l.geom, subs: l.subs || [], notas: l.notas || "", creado: l.creado });
    }
    tablas.rindes = tablas.rindes.map((r) => ({ ...r, lote_id: r.loteId || r.lote_id, path: r.id + ".json" }));
  }
  const n = Object.fromEntries(Object.entries(tablas).map(([k, v]) => [k, (v || []).length]));
  modal(`<h4>Importar datos</h4><p class="small">${n.lotes || 0} lotes, ${n.siembras || 0} cultivos cargados, ${n.rindes || 0} mapas de rinde${n.labores ? `, ${n.labores} labores, ${n.comprobantes || 0} comprobantes` : ""}.</p>
    <p class="small muted">Se agregan a lo que ya hay. Si un registro ya existe (mismo identificador) se actualiza.</p>
    <div class="pie"><button id="mNo">Cancelar</button><button class="primary" id="mOk">Importar</button></div>`, (m, close) => {
    m.querySelector("#mNo").onclick = close;
    m.querySelector("#mOk").onclick = async () => {
      close(); const fin = cargando("Importando…");
      try {
        for (const t of ["lotes", "infra", "proveedores", "productos", "labores_tipo", "siembras", "comprobantes", "ordenes", "labores", "rindes"]) {
          const filas = (tablas[t] || []).map((r) => { const o = { ...r }; delete o.loteId; return o; });
          if (!filas.length) continue;
          if (t === "rindes") for (const r of filas) { r.path = r.path || r.id + ".json"; if (puntos[r.id]) await DB.subir("rindes", r.path, new Blob([JSON.stringify(puntos[r.id])], { type: "application/json" })); }
          await DB.guardarVarios(t, filas);
        }
        await cargarDatos(); Mapa.redibujar(); Infra.dibujar(); Mapa.encuadrar(); refrescar(); toast("Datos importados");
      } catch (err) { console.error(err); toast("No se pudo importar: " + err.message, 7000); } finally { fin(); }
    };
  });
};
function exportarGeojson() {
  descargar("lotes_flores_chicas.geojson", JSON.stringify({ type: "FeatureCollection", features: S.d.lotes.flatMap((l) => [{ type: "Feature", properties: { tipo: "lote", nombre: l.nombre, establecimiento: l.campo, ha: +haDe(l.geom).toFixed(2), cultivo: textoCultivos(l), campana: S.campana }, geometry: l.geom }, ...l.subs.map((sb) => ({ type: "Feature", properties: { tipo: "sector", lote: l.nombre, nombre: sb.nombre, establecimiento: l.campo, ha: +haDe(sb.geom).toFixed(2), cultivo: textoCultivos(l, sb.id), campana: S.campana }, geometry: sb.geom }))]).concat(S.d.infra.map((x) => ({ type: "Feature", properties: { tipo: x.tipo, nombre: infraNombre(x), notas: x.notas }, geometry: x.geom }))) }), "application/geo+json");
}

/* ============ Pantalla de ingreso ============ */
function pantallaIngreso() {
  return new Promise((res) => {
    const d = document.createElement("div"); d.className = "login";
    d.innerHTML = `<form class="box" id="fLogin"><h1>Flores Chicas</h1><div class="muted small">Gestión agrícola · ingresá con tu cuenta</div>${navigator.onLine ? "" : '<div class="aviso small">No hay internet. Para ingresar por primera vez en este equipo hace falta conexión.</div>'}
      <div class="field"><label class="lbl" for="lgMail">Correo</label><input type="email" id="lgMail" autocomplete="username" required></div>
      <div class="field"><label class="lbl" for="lgClave">Contraseña</label><input type="password" id="lgClave" autocomplete="current-password" required></div>
      <div id="lgErr" class="small" style="color:var(--danger)"></div>
      <button class="primary" type="submit" style="justify-content:center;padding:10px">Ingresar</button>
      <button type="button" class="ghost small" id="lgOlv">Olvidé mi contraseña</button></form>`;
    document.body.appendChild(d);
    const $ = (q) => d.querySelector(q);
    $("#fLogin").onsubmit = async (e) => {
      e.preventDefault(); $("#lgErr").textContent = "";
      try { await DB.entrar($("#lgMail").value.trim(), $("#lgClave").value); d.remove(); if (await Seg.faltaCodigo()) await Seg.pantallaCodigo(); res(); } catch (err) { $("#lgErr").textContent = err.message; }
    };
    $("#lgOlv").onclick = async () => {
      const m = $("#lgMail").value.trim(); if (!m) { $("#lgErr").textContent = "Escribí tu correo y volvé a tocar el botón."; return; }
      try { await DB.recuperar(m); $("#lgErr").style.color = "var(--ok)"; $("#lgErr").textContent = "Te mandamos un correo para elegir una contraseña nueva."; } catch (err) { $("#lgErr").textContent = err.message; }
    };
  });
}
