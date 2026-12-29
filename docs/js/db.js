"use strict";
/* Capa de datos. Con Supabase configurado usa la base compartida; si no, guarda en este navegador (modo prueba). */
const TABLAS = {
  lotes: ["id", "nombre", "campo", "geom", "subs", "notas", "creado"],
  siembras: ["id", "lote_id", "sub_id", "campana", "cultivo", "hibrido", "fecha", "notas", "creado"],
  infra: ["id", "tipo", "nombre", "geom", "notas", "creado"],
  rindes: ["id", "lote_id", "campana", "cultivo", "campo", "unidad", "archivo", "n", "stats", "path", "creado"],
  proveedores: ["id", "nombre", "cuit", "tipo", "alias", "telefono", "notas", "creado"],
  productos: ["id", "nombre", "tipo", "principio_activo", "concentracion", "unidad", "alias", "precio", "moneda", "notas", "creado"],
  labores_tipo: ["id", "nombre", "categoria", "precios", "insumos", "activo", "notas", "creado"],
  comprobantes: ["id", "tipo", "letra", "numero", "fecha", "proveedor_id", "proveedor_nombre", "cuit", "moneda", "tipo_cambio", "total", "items", "remitos", "mueve_stock", "archivos", "estado", "origen", "ia", "notas", "campana", "creado", "creado_por"],
  ordenes: ["id", "numero", "labor_tipo_id", "lote_id", "sub_id", "campana", "tipo", "contratista_id", "contratista", "fecha_emision", "fecha_prevista", "superficie_ha", "insumos", "indicaciones", "estado", "labor_id", "creado", "creado_por"],
  labores: ["id", "lote_id", "sub_id", "campana", "fecha", "labor_tipo_id", "tipo", "contratista_id", "contratista", "superficie_ha", "costo_ha", "moneda", "costo_estado", "insumos", "condiciones", "orden_id", "origen", "notas", "creado", "creado_por"],
};
const nuevoId = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));

function limpiarFila(t, f) {
  const o = {};
  for (const c of TABLAS[t]) if (f[c] !== undefined) o[c] = f[c] === "" && /fecha|_id$|numero$|costo_ha|superficie|tipo_cambio|total/.test(c) ? null : f[c];
  return o;
}

/* ---------- Modo prueba: IndexedDB ---------- */
const Local = {
  db: null,
  abrir() {
    return new Promise((res) => {
      try {
        const r = indexedDB.open("campo-flores-chicas-app", 3);
        r.onupgradeneeded = () => {
          const db = r.result, hay = (n) => db.objectStoreNames.contains(n);
          for (const t of Object.keys(TABLAS)) if (!hay(t)) db.createObjectStore(t, { keyPath: "id" });
          if (!hay("archivos")) db.createObjectStore("archivos");
          if (!hay("kv")) db.createObjectStore("kv");
        };
        r.onsuccess = () => { this.db = r.result; res(); };
        r.onerror = () => res();
      } catch (e) { res(); }
    });
  },
  st(n, m) { return this.db.transaction(n, m).objectStore(n); },
  req(r) { return new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }); },
};

const DB = {
  modo: "local",
  sb: null,
  usuario: null,
  async iniciar() {
    const c = window.CONFIG || {};
    if (c.SUPABASE_URL && c.SUPABASE_ANON_KEY && window.supabase) {
      this.modo = "nube";
      let url = String(c.SUPABASE_URL).trim();
      try { url = new URL(url).origin; } catch (e) {}
      /* Con señal débil una consulta puede quedar colgada: se corta a los 30 s (archivos e IA: 3 min) y se toma como sin internet */
      const conTiempo = (u, o = {}) => {
        if (o.signal || typeof AbortController === "undefined") return fetch(u, o);
        const ctl = new AbortController(), ms = /\/(storage|functions)\//.test(String(u?.url || u)) ? 180000 : 30000;
        const t = setTimeout(() => ctl.abort(), ms);
        return fetch(u, { ...o, signal: ctl.signal }).finally(() => clearTimeout(t));
      };
      this.sb = window.supabase.createClient(url, String(c.SUPABASE_ANON_KEY).trim(), { global: { fetch: conTiempo } });
      let data = {};
      try { data = (await this.sb.auth.getSession()).data || {}; } catch (e) {}
      this.usuario = data.session?.user || null;
      /* Sin internet y con el permiso vencido, la librería no devuelve la sesión aunque siga guardada: se usa la guardada
         (los datos están en el equipo y los cambios esperan en la cola); al volver internet se renueva sola. */
      if (!this.usuario && !navigator.onLine) {
        try {
          const k = "sb-" + new URL(url).hostname.split(".")[0] + "-auth-token";
          const g = JSON.parse(localStorage.getItem(k) || "null");
          this.usuario = g?.user || g?.currentSession?.user || null;
        } catch (e) {}
      }
      /* Si la sesión guardada ya venció (la compu estuvo apagada o en reposo), renovarla antes de empezar.
         Sin internet se sigue con la sesión guardada: los datos están en el equipo. */
      if (data.session && navigator.onLine && (data.session.expires_at || 0) * 1000 < Date.now() + 60000) await this.renovar();
      addEventListener("online", () => { if (this.usuario) this.renovar(); });
    } else {
      await Local.abrir();
      this.usuario = { email: "modo prueba" };
    }
  },
  /* Devuelve false si falta correr la actualización de la base (migracion_02.sql) */
  async esquemaAlDia() {
    if (this.modo !== "nube" || !navigator.onLine || Red.sinConexion) return true;
    await this._r(() => this.sb.from("lotes").select("id").limit(1));
    const r = await Promise.all([this.sb.from("labores_tipo").select("id").limit(1), this.sb.from("productos").select("alias").limit(1), this.sb.from("labores").select("labor_tipo_id").limit(1), this.sb.from("proveedores").select("alias").limit(1), this.sb.from("comprobantes").select("remitos").limit(1), this.sb.from("infra").select("id").limit(1)]);
    return r.every((x) => !x.error);
  },
  async entrar(email, clave) {
    const { data, error } = await this.sb.auth.signInWithPassword({ email, password: clave });
    if (error) throw new Error(error.message === "Invalid login credentials" ? "Correo o contraseña incorrectos." : error.message);
    this.usuario = data.user;
  },
  async recuperar(email) {
    const { error } = await this.sb.auth.resetPasswordForEmail(email, { redirectTo: location.href.split("#")[0] });
    if (error) throw error;
  },
  async cambiarClave(clave) { const { error } = await this.sb.auth.updateUser({ password: clave }); if (error) throw error; },
  /* Renueva el permiso de acceso. Devuelve false si hay que volver a ingresar. */
  async renovar() {
    try {
      const { data, error } = await this.sb.auth.refreshSession();
      if (error && Red.esDeRed(error)) return true; /* sin internet: se sigue con lo guardado */
      if (error || !data?.session) { this.usuario = null; return false; }
      this.usuario = data.session.user; return true;
    } catch (e) { return Red.esDeRed(e); }
  },
  /* Ejecuta una consulta y, si el permiso venció, lo renueva (o pide ingresar de nuevo) y la repite */
  async _r(fn) {
    let r;
    try { r = await fn(); } catch (e) { if (Red.esDeRed(e)) return { data: null, error: { message: "Sin internet: " + (e.message || ""), red: true } }; throw e; }
    const vencido = (x) => x?.error && (/jwt|token|expired|unauthorized/i.test(x.error.message || "") || x.error.status === 401 || x.error.statusCode === "401" || x.error.context?.status === 401);
    if (vencido(r)) {
      if (!(await this.renovar())) { if (typeof pantallaIngreso === "function") await pantallaIngreso(); else throw new Error("Tu sesión venció. Recargá la página e ingresá de nuevo."); }
      try { r = await fn(); } catch (e) { if (Red.esDeRed(e)) return { data: null, error: { message: "Sin internet: " + (e.message || ""), red: true } }; throw e; }
    }
    /* Cuenta con verificación en dos pasos y sesión sin el código: pedirlo y repetir */
    if (r?.error && /row-level security|42501/i.test((r.error.message || "") + (r.error.code || "")) && typeof Seg !== "undefined" && (await Seg.faltaCodigo())) { await Seg.pantallaCodigo(); r = await fn(); }
    return r;
  },
  async salir() { if (this.sb) await this.sb.auth.signOut(); this.usuario = null; },

  async listar(t) {
    if (this.modo === "local") return Local.db ? Local.req(Local.st(t, "readonly").getAll()) : [];
    let out = [], i = 0;
    for (;;) {
      const { data, error } = await this._r(() => this.sb.from(t).select("*").range(i, i + 999));
      if (error) { const e = new Error(`No pude leer ${t}: ${error.message}`); e.red = error.red || Red.esDeRed(error); throw e; }
      out = out.concat(data);
      if (data.length < 1000) break;
      i += 1000;
    }
    return out;
  },
  async guardar(t, fila) {
    if (!fila.id) fila.id = nuevoId();
    if (!fila.creado) fila.creado = new Date().toISOString();
    if (TABLAS[t].includes("creado_por") && !fila.creado_por) fila.creado_por = this.usuario?.email || null;
    const f = limpiarFila(t, fila);
    if (this.modo === "local") { await Local.req(Local.st(t, "readwrite").put(JSON.parse(JSON.stringify(f)))); return fila; }
    if (Red.encolar()) { await Red.anotar({ op: "upsert", t, filas: [JSON.parse(JSON.stringify(f))] }); return fila; }
    const { error } = await this._r(() => this.sb.from(t).upsert(f));
    if (error && (error.red || Red.esDeRed(error))) { Red.sinConexion = true; await Red.anotar({ op: "upsert", t, filas: [JSON.parse(JSON.stringify(f))] }); return fila; }
    if (error) throw new Error(`No se pudo guardar: ${error.message}`);
    return fila;
  },
  async guardarVarios(t, filas) {
    if (this.modo === "local") { for (const f of filas) await this.guardar(t, f); return; }
    for (const f of filas) { if (!f.id) f.id = nuevoId(); if (!f.creado) f.creado = new Date().toISOString(); }
    const limpias = filas.map((f) => limpiarFila(t, f));
    if (Red.encolar()) { await Red.anotar({ op: "upsert", t, filas: JSON.parse(JSON.stringify(limpias)) }); return; }
    for (let i = 0; i < limpias.length; i += 200) {
      const { error } = await this._r(() => this.sb.from(t).upsert(limpias.slice(i, i + 200)));
      if (error && (error.red || Red.esDeRed(error))) { Red.sinConexion = true; await Red.anotar({ op: "upsert", t, filas: JSON.parse(JSON.stringify(limpias.slice(i))) }); return; }
      if (error) throw new Error(`No se pudo guardar: ${error.message}`);
    }
  },
  async borrar(t, id) {
    if (this.modo === "local") return Local.req(Local.st(t, "readwrite").delete(id));
    if (Red.encolar()) { await Red.anotar({ op: "delete", t, id }); return; }
    const { error } = await this._r(() => this.sb.from(t).delete().eq("id", id));
    if (error && (error.red || Red.esDeRed(error))) { Red.sinConexion = true; await Red.anotar({ op: "delete", t, id }); return; }
    if (error) throw new Error(`No se pudo borrar: ${error.message}`);
  },
  async subir(bucket, path, blob) {
    if (this.modo === "local") { await Local.req(Local.st("archivos", "readwrite").put(blob, bucket + "/" + path)); return path; }
    /* Queda también en el equipo, para verlo sin internet y para subirlo después si no hay conexión */
    await Red.guardarArchivo(bucket, path, blob);
    if (Red.encolar()) { await Red.anotar({ op: "subir", bucket, path }); return path; }
    const { error } = await this._r(() => this.sb.storage.from(bucket).upload(path, blob, { upsert: true, contentType: blob.type || "application/octet-stream" }));
    if (error && (error.red || Red.esDeRed(error))) { Red.sinConexion = true; await Red.anotar({ op: "subir", bucket, path }); return path; }
    if (error) throw new Error("No se pudo subir el archivo: " + error.message);
    return path;
  },
  async bajar(bucket, path) {
    if (this.modo === "local") return Local.req(Local.st("archivos", "readonly").get(bucket + "/" + path));
    const loc = await Red.archivoLocal(bucket, path); if (loc) return loc;
    const { data, error } = await this._r(() => this.sb.storage.from(bucket).download(path));
    if (error) throw new Error(error.red ? "Sin internet: ese archivo todavía no está guardado en este equipo." : "No se pudo descargar el archivo.");
    return data;
  },
  async url(bucket, path) {
    if (this.modo === "local") { const b = await this.bajar(bucket, path); return b ? URL.createObjectURL(b) : null; }
    const loc = await Red.archivoLocal(bucket, path); if (loc) return URL.createObjectURL(loc);
    if (!navigator.onLine) return null;
    const { data } = await this._r(() => this.sb.storage.from(bucket).createSignedUrl(path, 3600));
    /* Se guarda en el equipo en segundo plano, para verlo después sin internet */
    if (data?.signedUrl) fetch(data.signedUrl).then((r) => (r.ok ? r.blob() : null)).then((b) => b && b.size < 8e6 && Red.guardarArchivo(bucket, path, b)).catch(() => {});
    return data?.signedUrl || null;
  },
  async listarArchivos(bucket, carpeta) {
    if (this.modo === "local") { const ks = await Local.req(Local.st("archivos", "readonly").getAllKeys()); const pre = `${bucket}/${carpeta}/`; return ks.map(String).filter((k) => k.startsWith(pre)).map((k) => k.slice(pre.length)); }
    const { data, error } = await this._r(() => this.sb.storage.from(bucket).list(carpeta, { limit: 1000 }));
    if (error) throw new Error("No se pudo leer la carpeta: " + error.message);
    return (data || []).map((f) => f.name);
  },
  async borrarArchivo(bucket, path) {
    if (this.modo === "local") return Local.req(Local.st("archivos", "readwrite").delete(bucket + "/" + path));
    if (Red.encolar()) { await Red.anotar({ op: "borrarArchivo", bucket, path }); return; }
    await Cache.del(`arch:${bucket}/${path}`);
    await this._r(() => this.sb.storage.from(bucket).remove([path]));
  },
  async ia(accion, datos) {
    if (this.modo === "local") throw new Error("La lectura automática funciona cuando la app está conectada a Supabase con la clave de Claude. En modo prueba cargá los datos a mano.");
    if (!navigator.onLine || Red.sinConexion) throw Object.assign(new Error("Sin internet: esto se hace cuando vuelva la conexión"), { red: true });
    const { data, error } = await this._r(() => this.sb.functions.invoke("ia", { body: { accion, ...datos } }));
    if (error && (error.red || error.name === "FunctionsFetchError" || Red.esDeRed(error))) throw Object.assign(new Error("Sin internet: esto se hace cuando vuelva la conexión"), { red: true });
    if (error) {
      let msg = error.message;
      try { const j = await error.context.json(); if (j.error) msg = j.error; } catch (e) {}
      throw new Error(msg);
    }
    if (data?.error) throw new Error(data.error);
    return data;
  },
};

/* Caché local (NDVI, preferencias). Siempre en este navegador. */
const Cache = {
  db: null,
  abrir() {
    return new Promise((res) => {
      try {
        const r = indexedDB.open("campo-flores-chicas-cache", 1);
        r.onupgradeneeded = () => r.result.createObjectStore("kv");
        r.onsuccess = () => { this.db = r.result; res(); };
        r.onerror = () => res();
      } catch (e) { res(); }
    });
  },
  get(k) { if (!this.db) return Promise.resolve(undefined); return new Promise((res) => { const r = this.db.transaction("kv", "readonly").objectStore("kv").get(k); r.onsuccess = () => res(r.result); r.onerror = () => res(undefined); }); },
  set(k, v) { if (!this.db) return Promise.resolve(); return new Promise((res) => { const r = this.db.transaction("kv", "readwrite").objectStore("kv").put(v, k); r.onsuccess = r.onerror = () => res(); }); },
  del(k) { if (!this.db) return Promise.resolve(); return new Promise((res) => { const r = this.db.transaction("kv", "readwrite").objectStore("kv").delete(k); r.onsuccess = r.onerror = () => res(); }); },
};
