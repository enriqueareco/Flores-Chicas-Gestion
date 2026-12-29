"use strict";
/* ============ Vistas Mapa y Cargar, y arranque ============ */
Vistas.mapa = function () { badgeOrdenes(); setTimeout(() => Mapa.map && Mapa.map.invalidateSize(), 0); render(); };

Vistas.cargar = function () {
  const el = document.getElementById("v-cargar");
  el.innerHTML = `<div class="page-in">
    <div class="page-head"><h1>Cargar</h1>${DB.modo === "local" ? '<span class="small muted">Modo prueba · los datos quedan en este navegador</span>' : ""}</div>
    ${!S.esquemaOk ? avisoEsquema() : ""}
    <div class="acciones">
      <button class="accion" id="aFoto"><span class="ic">📷</span><span><b>Foto de remito o factura</b><span>Se reconoce el proveedor y cada insumo entra al stock del galpón. Si tiene varias hojas, elegí todas las fotos juntas.</span></span></button>
      <button class="accion" id="aPdf"><span class="ic">📄</span><span><b>Factura digital</b><span>El PDF de la factura electrónica que te mandan por correo o WhatsApp.</span></span></button>
      <button class="accion" id="aLab"><span class="ic">⚒</span><span><b>Labor</b><span>Cualquier labor realizada: siembra, pulverización, fertilización, disco, cosecha… Toma el precio de "Precios de labores".</span></span></button>
      <button class="accion" id="aOrd"><span class="ic">☑</span><span><b>Orden de trabajo</b><span>Para cualquier trabajo a hacer. Se manda por WhatsApp con la foto del lote.</span></span></button>
    </div>
  </div>`;
  const $ = (q) => el.querySelector(q);
  $("#aFoto").onclick = () => { Comprobantes.tipoFoto = null; document.getElementById("fFoto").click(); };
  $("#aPdf").onclick = () => document.getElementById("fDoc").click();
  $("#aLab").onclick = () => Labores.form(null, {});
  $("#aOrd").onclick = () => Ordenes.form(null);
};

(async () => {
  await Cache.abrir();
  await DB.iniciar();
  await Red.iniciar();
  document.getElementById("modoChip").hidden = DB.modo !== "local";
  document.getElementById("btnCuenta").onclick = menuCuenta;
  if (DB.modo === "nube") {
    DB.sb.auth.onAuthStateChange((ev) => { if (ev === "PASSWORD_RECOVERY") pedirClaveNueva(); });
    if (!DB.usuario) await pantallaIngreso();
    else if (await Seg.faltaCodigo()) await Seg.pantallaCodigo();
  }
  const fin = cargando("Cargando datos…");
  try {
    await cargarDatos();
    S.esquemaOk = S.esquemaOk && (await DB.esquemaAlDia());
    /* La primera vez, cargar las labores habituales en el catálogo (sin precio) */
    if (S.esquemaOk && !Red.sinConexion && !S.d.labores_tipo.length) {
      const filas = CATALOGO_INICIAL.map(([nombre, categoria]) => ({ id: uid(), nombre, categoria, precios: [], insumos: [], activo: true }));
      await DB.guardarVarios("labores_tipo", filas); S.d.labores_tipo = filas;
    }
  } catch (e) { toast(e.message, 9000); } finally { fin(); }

  const sc = document.getElementById("selCamp");
  try { const c = localStorage.getItem("fc-camp"); if (c && campanas().includes(c)) S.campana = c; } catch (e) {}
  sc.innerHTML = opciones(campanas(), S.campana);
  sc.onchange = () => { S.campana = sc.value; try { localStorage.setItem("fc-camp", S.campana); } catch (e) {} dibujarLotes(); refrescar(); };

  document.getElementById("v-mapa").hidden = false;
  document.getElementById("btnOrdenes").onclick = () => irA("ordenes");
  Mapa.init(); Infra.iniciar(); badgeOrdenes(); dibujarLotes(); encuadrar(); render();
  const inicial = location.hash.slice(1) || (matchMedia("(max-width:820px)").matches ? "cargar" : "mapa");
  mostrarVista(inicial);
  /* En la computadora, recordar la copia de seguridad si pasó más de una semana */
  if (DB.modo === "nube" && !matchMedia("(max-width:820px)").matches) { const dc = Copia.dias(); if (dc == null || dc >= 7) setTimeout(() => toast(dc == null ? "Todavía no bajaste una copia de seguridad en esta computadora: menú ☰ → Descargar copia de seguridad." : `Hace ${dc} días que no bajás una copia de seguridad: menú ☰ → Descargar copia de seguridad.`, 9000), 2500); }

  /* Al volver a la app después de un rato, traer lo que cargaron otros */
  let oculto = 0;
  document.addEventListener("visibilitychange", async () => {
    if (document.hidden) { oculto = Date.now(); return; }
    if (DB.modo !== "nube" || Date.now() - oculto < 60000 || document.querySelector(".modal-bg") || S.drawing || S.editing) return;
    try { if (navigator.onLine) { await DB.renovar(); if (await Seg.faltaCodigo()) await Seg.pantallaCodigo(); } await Red.sincronizar(); } catch (e) {}
  });
  if (DB.modo === "nube" && Red.cola.length && navigator.onLine) Red.programar(2000);

  /* El programa queda guardado en el equipo (abre sin internet) y se actualiza solo a la última versión */
  if ("serviceWorker" in navigator && DB.modo === "nube" && (location.protocol === "https:" || location.hostname === "localhost")) {
    /* Versión con la que abrió esta página (null si abrió sin service worker, la primera vez) */
    const sw = navigator.serviceWorker;
    let cargada = null, recargando = false, avisado = false;
    const preguntar = () => new Promise((res) => {
      const ctl = sw.controller; if (!ctl) return res(null);
      const t = setTimeout(() => res(null), 3000);
      const f = (e) => { if (e.data?.tipo === "version") { clearTimeout(t); sw.removeEventListener("message", f); res(e.data.v); } };
      sw.addEventListener("message", f); ctl.postMessage("version");
    });
    const abrioControlada = !!sw.controller;
    if (abrioControlada) cargada = await preguntar();
    sw.register("sw.js").then((r) => document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && navigator.onLine) r.update().catch(() => {}); })).catch((e) => console.warn("sw", e));
    sw.addEventListener("controllerchange", async () => {
      const v = await preguntar();
      if (!abrioControlada || !v || v === cargada || recargando) return; /* primera instalación, o la misma versión: nada que hacer */
      if (document.querySelector(".modal-bg") || S.drawing || S.editing || Red.ocupado) { if (!avisado) toast("Hay una versión nueva del programa: se usa la próxima vez que lo abras.", 6000); avisado = true; return; }
      recargando = true; location.reload();
    });
  }
})();
