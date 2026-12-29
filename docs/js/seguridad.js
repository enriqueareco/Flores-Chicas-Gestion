"use strict";
/* ============ Seguridad: verificación en dos pasos y copia de seguridad completa ============ */

const Seg = {
  mfa() { return DB.modo === "nube" ? DB.sb.auth.mfa : null; },
  /* Factores (apps de autenticación) ya activados */
  async factores() {
    const m = this.mfa(); if (!m) return [];
    const { data, error } = await m.listFactors(); if (error) throw error;
    return (data?.totp || []).filter((f) => f.status === "verified");
  },
  /* true si la cuenta tiene verificación en dos pasos y esta sesión todavía no puso el código */
  async faltaCodigo() {
    const m = this.mfa(); if (!m || !DB.usuario || !navigator.onLine) return false; /* sin internet no se puede verificar: se pide al volver la conexión */
    try { const { data } = await m.getAuthenticatorAssuranceLevel(); return !!data && data.nextLevel === "aal2" && data.currentLevel !== "aal2"; }
    catch (e) { return false; }
  },
  /* Pantalla que pide el código de 6 números de la app de autenticación */
  pantallaCodigo() {
    return new Promise((res) => {
      const d = document.createElement("div"); d.className = "login";
      d.innerHTML = `<form class="box" id="fCod"><h1>Flores Chicas</h1>
        <div class="small">Escribí el código de 6 números que muestra la app de autenticación del teléfono (Google Authenticator, Microsoft Authenticator…).</div>
        <div class="field"><label class="lbl" for="cdCod">Código</label><input id="cdCod" inputmode="numeric" autocomplete="one-time-code" maxlength="6" pattern="[0-9]{6}" required style="font-size:22px;letter-spacing:6px;text-align:center"></div>
        <div id="cdErr" class="small" style="color:var(--danger)"></div>
        <button class="primary" type="submit" style="justify-content:center;padding:10px">Verificar</button>
        <button type="button" class="ghost small" id="cdSal">Salir y entrar con otra cuenta</button></form>`;
      document.body.appendChild(d);
      const $ = (q) => d.querySelector(q);
      setTimeout(() => $("#cdCod").focus(), 50);
      $("#cdCod").oninput = () => { const v = $("#cdCod").value.replace(/\D/g, "").slice(0, 6); $("#cdCod").value = v; if (v.length === 6) $("#fCod").requestSubmit(); };
      $("#fCod").onsubmit = async (e) => {
        e.preventDefault(); $("#cdErr").textContent = "";
        try {
          const fs = await this.factores(); if (!fs.length) { d.remove(); res(); return; }
          const { error } = await this.mfa().challengeAndVerify({ factorId: fs[0].id, code: $("#cdCod").value });
          if (error) throw error;
          d.remove(); res();
        } catch (err) { $("#cdErr").textContent = /invalid|expired/i.test(err.message || "") ? "Código incorrecto o vencido. Probá con el que aparece ahora." : err.message; $("#cdCod").value = ""; $("#cdCod").focus(); }
      };
      $("#cdSal").onclick = async () => { await DB.salir(); location.reload(); };
    });
  },
  /* Activa la verificación en dos pasos: QR para la app del teléfono y un código para confirmar */
  async activar(despues) {
    const m = this.mfa(); if (!m) return;
    const fin = cargando("Preparando…"); let f;
    try {
      const { data: lf } = await m.listFactors();
      for (const x of (lf?.all || []).filter((x) => x.status !== "verified")) await m.unenroll({ factorId: x.id });
      const r = await m.enroll({ factorType: "totp", friendlyName: "Teléfono " + new Date().toISOString().slice(0, 16) });
      if (r.error) throw r.error; f = r.data;
    } catch (e) { toast("No se pudo empezar: " + e.message, 7000); return; } finally { fin(); }
    const movil = matchMedia("(max-width:820px)").matches;
    modal(`<h4>Verificación en dos pasos</h4>
      <div class="small">Además de la contraseña, para entrar va a hacer falta un código que cambia cada 30 segundos y sale de una app en tu teléfono. Si alguien consigue tu contraseña, igual no puede entrar.</div>
      <ol class="small" style="margin:0;padding-left:18px;display:flex;flex-direction:column;gap:6px">
        <li>Instalá en el teléfono <b>Google Authenticator</b> o <b>Microsoft Authenticator</b> (son gratis).</li>
        <li>En la app tocá <b>+</b> y <b>Escanear código QR</b>, y apuntá a este código.${movil ? " Si estás en el mismo teléfono, tocá <b>Copiar clave</b> y en la app elegí <b>Ingresar clave de configuración</b>." : ""}</li>
        <li>Escribí abajo el código de 6 números que aparece en la app.</li></ol>
      <div style="display:grid;place-items:center;gap:6px"><img src="${f.totp.qr_code}" alt="Código QR" style="width:190px;height:190px;background:#fff;padding:6px;border-radius:8px">
        <div class="small muted">Clave: <code id="sgSec" style="user-select:all;word-break:break-all">${esc(f.totp.secret)}</code></div>
        <button type="button" class="small" id="sgCop">Copiar clave</button></div>
      <div class="aviso small">Si perdés el teléfono no vas a poder entrar. Conviene escanear el mismo código con un segundo teléfono de confianza o anotar la clave y guardarla en un lugar seguro, fuera de la computadora.</div>
      <div class="field"><label class="lbl" for="sgCod">Código de la app</label><input id="sgCod" inputmode="numeric" autocomplete="one-time-code" maxlength="6" style="font-size:20px;letter-spacing:5px;width:150px"></div>
      <div class="pie"><button id="mNo">Cancelar</button><button class="primary" id="mOk">Activar</button></div>`, (mm, close) => {
      const $ = (q) => mm.querySelector(q);
      $("#sgCop").onclick = async () => { try { await navigator.clipboard.writeText(f.totp.secret); toast("Clave copiada"); } catch (e) { toast("Seleccioná la clave y copiala a mano."); } };
      $("#mNo").onclick = async () => { close(); try { await m.unenroll({ factorId: f.id }); } catch (e) {} };
      $("#mOk").onclick = async () => {
        const code = $("#sgCod").value.replace(/\D/g, ""); if (code.length !== 6) { $("#sgCod").focus(); return; }
        const { error } = await m.challengeAndVerify({ factorId: f.id, code });
        if (error) { toast("Código incorrecto. Escribí el que aparece ahora en la app.", 6000); $("#sgCod").value = ""; $("#sgCod").focus(); return; }
        close(); toast("Verificación en dos pasos activada", 5000); despues && despues();
      };
    }, "medio");
  },
  async desactivar(despues) {
    const fs = await this.factores(); if (!fs.length) return;
    if (!(await confirmar("¿Quitar la verificación en dos pasos? Para entrar alcanzará otra vez solo con la contraseña.", "Quitar"))) return;
    if (await this.faltaCodigo()) await this.pantallaCodigo();
    for (const f of fs) { const { error } = await this.mfa().unenroll({ factorId: f.id }); if (error) { toast(error.message, 7000); return; } }
    await DB.renovar(); toast("Verificación en dos pasos quitada"); despues && despues();
  },
};

/* ---------- Copia de seguridad completa: datos y archivos en un .zip ---------- */
const Copia = {
  ultima() { try { return localStorage.getItem("fc-copia"); } catch (e) { return null; } },
  dias() { const u = this.ultima(); return u ? Math.floor((Date.now() - new Date(u)) / 864e5) : null; },
  texto() { const d = this.dias(); return d == null ? "Todavía no descargaste ninguna copia en esta computadora." : d === 0 ? "Última copia: hoy." : `Última copia: hace ${d} día${d > 1 ? "s" : ""}.`; },
  /* Todos los archivos de un bucket, recorriendo carpetas */
  async archivos(bucket, carpeta = "") {
    if (DB.modo !== "nube") return [];
    const out = [];
    for (let off = 0; ; off += 1000) {
      const { data, error } = await DB._r(() => DB.sb.storage.from(bucket).list(carpeta, { limit: 1000, offset: off, sortBy: { column: "name", order: "asc" } }));
      if (error) throw new Error("No se pudo leer la carpeta " + bucket + "/" + carpeta + ": " + error.message);
      for (const x of data || []) {
        const p = carpeta ? carpeta + "/" + x.name : x.name;
        if (x.id == null) out.push(...(await this.archivos(bucket, p))); else if (x.name !== ".emptyFolderPlaceholder") out.push(p);
      }
      if (!data || data.length < 1000) break;
    }
    return out;
  },
  async descargar() {
    const d = document.createElement("div"); d.className = "cargando"; d.innerHTML = `<div><span class="spin"></span><span id="cpMsg">Juntando los datos…</span></div>`; document.body.appendChild(d);
    const msg = (t) => { const e = d.querySelector("#cpMsg"); if (e) e.textContent = t; };
    try {
      const zip = new JSZip();
      const tablas = {}; for (const t of Object.keys(TABLAS)) tablas[t] = await DB.listar(t);
      zip.file("datos.json", JSON.stringify({ app: "campo-flores-chicas", version: 2, exportado: new Date().toISOString(), tablas }), { compression: "DEFLATE" });
      let n = 0, mb = 0; const fallas = [];
      for (const bucket of ["comprobantes", "rindes"]) {
        msg(`Buscando archivos de ${bucket}…`);
        const ps = await this.archivos(bucket);
        let i = 0;
        const uno = async () => {
          while (i < ps.length) {
            const p = ps[i++];
            try { const b = await DB.bajar(bucket, p); if (b) { zip.file(`archivos/${bucket}/${p}`, b, { compression: /\.(jpe?g|png|webp|heic|pdf|zip)$/i.test(p) ? "STORE" : "DEFLATE" }); n++; mb += b.size / 1048576; } }
            catch (e) { fallas.push(bucket + "/" + p); }
            msg(`Bajando archivos de ${bucket}: ${i} de ${ps.length}…`);
          }
        };
        await Promise.all([uno(), uno(), uno(), uno()]);
      }
      const resumen = Object.entries(tablas).map(([t, v]) => `${t}: ${v.length}`).join("\n");
      zip.file("LEEME.txt", `Copia de seguridad de Flores Chicas · Gestión agrícola\nHecha el ${new Date().toLocaleString("es-AR")} por ${DB.usuario?.email || ""}\n\nContenido:\n- datos.json: todas las tablas (lotes, cultivos, labores, órdenes, comprobantes, insumos, proveedores, precios).\n- archivos/: fotos y PDF de comprobantes, mapas de rinde, ambientaciones y prescripciones (${n} archivos).\n\nRegistros por tabla:\n${resumen}\n${fallas.length ? "\nNo se pudieron bajar:\n" + fallas.join("\n") + "\n" : ""}\nPara recuperar todo: en el programa, menú ☰ → Cuenta y datos → Recuperar desde una copia, y elegí este archivo.\nGuardala fuera de la computadora también (pendrive o disco externo).\n`);
      msg("Armando el archivo…");
      const blob = await zip.generateAsync({ type: "blob" }, (m) => msg(`Armando el archivo… ${Math.round(m.percent)}%`));
      descargar(`Copia_Flores_Chicas_${hoy()}.zip`, blob);
      try { localStorage.setItem("fc-copia", new Date().toISOString()); } catch (e) {}
      toast(`Copia descargada: ${Object.values(tablas).reduce((a, v) => a + v.length, 0)} registros y ${n} archivos (${fmt(blob.size / 1048576, 1)} MB).${fallas.length ? ` ${fallas.length} archivos no se pudieron bajar.` : ""}`, 8000);
    } catch (e) { toast("No se pudo hacer la copia: " + e.message, 8000); } finally { d.remove(); }
  },
  /* Recupera desde un .zip de copia: vuelve a subir los archivos y los datos (lo que ya existe se actualiza) */
  async restaurar(file) {
    let zip; try { zip = await JSZip.loadAsync(file); } catch (e) { toast("El archivo no es una copia válida."); return; }
    const dj = zip.file("datos.json"); if (!dj) { toast("El .zip no tiene datos.json: no es una copia de este programa."); return; }
    const j = JSON.parse(await dj.async("string"));
    if (j.app !== "campo-flores-chicas") { toast("No es una copia de este programa."); return; }
    const arch = Object.values(zip.files).filter((f) => !f.dir && f.name.startsWith("archivos/"));
    const n = Object.fromEntries(Object.entries(j.tablas || {}).map(([k, v]) => [k, (v || []).length]));
    const ok = await confirmar(`Copia del ${fechaAR((j.exportado || "").slice(0, 10))}: ${n.lotes || 0} lotes, ${n.labores || 0} labores, ${n.comprobantes || 0} comprobantes, ${n.ordenes || 0} órdenes y ${arch.length} archivos.<br><br>Se vuelve a cargar todo lo de la copia. Lo que ya existe se reemplaza por la versión de la copia; lo cargado después de la copia no se borra.`, "Recuperar");
    if (!ok) return;
    const d = document.createElement("div"); d.className = "cargando"; d.innerHTML = `<div><span class="spin"></span><span id="cpMsg">Recuperando…</span></div>`; document.body.appendChild(d);
    const msg = (t) => { const e = d.querySelector("#cpMsg"); if (e) e.textContent = t; };
    try {
      let i = 0;
      for (const f of arch) {
        const [, bucket, ...resto] = f.name.split("/"); const p = resto.join("/");
        msg(`Subiendo archivos: ${++i} de ${arch.length}…`);
        await DB.subir(bucket, p, await f.async("blob"));
      }
      for (const t of ["lotes", "infra", "proveedores", "productos", "labores_tipo", "siembras", "comprobantes", "ordenes", "labores", "rindes"]) {
        const filas = j.tablas?.[t] || []; if (!filas.length) continue;
        msg(`Recuperando ${t}…`); await DB.guardarVarios(t, filas);
      }
      await cargarDatos(); Mapa.redibujar(); Infra.dibujar(); refrescar(); toast("Copia recuperada", 6000);
    } catch (e) { toast("No se pudo recuperar: " + e.message, 9000); } finally { d.remove(); }
  },
};
