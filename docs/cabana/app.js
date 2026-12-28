'use strict';
/* ================= Base de datos (SQLite dentro del navegador) ================= */
const VERSION = '2.1';
let Nube = {on:false}, soloMira = () => false, sinBajar = () => false; // la versión web los reemplaza en 09_nube.js
const App = { SQL:null, db:null, demo:false, ix:null, imp:null, carpeta:null, ultimaCopia:null };

const ESQUEMA_1 = `
CREATE TABLE config(clave TEXT PRIMARY KEY, valor TEXT);
CREATE TABLE animal(
  id INTEGER PRIMARY KEY,
  idv TEXT UNIQUE,
  ide TEXT,
  nombre TEXT,
  tipo TEXT NOT NULL DEFAULT 'CABANA' CHECK(tipo IN ('CABANA','EXTERNO')),
  origen TEXT,
  sexo TEXT CHECK(sexo IS NULL OR sexo IN ('M','H')),
  fecha_nac TEXT, peso_nac REAL,
  madre_id INTEGER REFERENCES animal(id),
  padre_id INTEGER REFERENCES animal(id),
  padre_sn INTEGER NOT NULL DEFAULT 0,
  baja_fecha TEXT, baja_motivo TEXT, baja_detalle TEXT,
  recomendacion TEXT, obs TEXT);
CREATE UNIQUE INDEX ux_animal_ide ON animal(ide) WHERE ide IS NOT NULL;
CREATE INDEX ix_animal_madre ON animal(madre_id);
CREATE INDEX ix_animal_padre ON animal(padre_id);
CREATE INDEX ix_animal_nac ON animal(fecha_nac);
CREATE TABLE ide_historial(id INTEGER PRIMARY KEY, animal_id INTEGER NOT NULL REFERENCES animal(id),
  ide_anterior TEXT, ide_nueva TEXT, fecha TEXT, motivo TEXT, importacion_id INTEGER);
CREATE INDEX ix_ideh ON ide_historial(animal_id);
CREATE TABLE toro_alias(id INTEGER PRIMARY KEY, nombre TEXT UNIQUE, animal_id INTEGER NOT NULL REFERENCES animal(id));
CREATE TABLE servicio(id INTEGER PRIMARY KEY, vaca_id INTEGER NOT NULL REFERENCES animal(id), fecha TEXT NOT NULL,
  tipo TEXT NOT NULL CHECK(tipo IN ('IA','NATURAL','EMBRION')),
  padre_id INTEGER REFERENCES animal(id), donante_id INTEGER REFERENCES animal(id),
  lote TEXT, inseminador TEXT, cc REAL, obs TEXT, importacion_id INTEGER);
CREATE INDEX ix_serv_vaca ON servicio(vaca_id, fecha);
CREATE TABLE parto(id INTEGER PRIMARY KEY, cria_id INTEGER NOT NULL UNIQUE REFERENCES animal(id),
  parida_id INTEGER REFERENCES animal(id), fecha TEXT NOT NULL, equipo TEXT, rodeo TEXT, dificultad TEXT, obs TEXT,
  es_embrion INTEGER NOT NULL DEFAULT 0, receptora_id INTEGER REFERENCES animal(id),
  servicio_id INTEGER REFERENCES servicio(id), dias_gestacion INTEGER, padre_regla TEXT, alerta TEXT, importacion_id INTEGER);
CREATE INDEX ix_parto_parida ON parto(parida_id);
CREATE INDEX ix_parto_fecha ON parto(fecha);
CREATE TABLE evaluacion(id INTEGER PRIMARY KEY, animal_id INTEGER NOT NULL REFERENCES animal(id), etapa TEXT NOT NULL,
  resultado TEXT NOT NULL CHECK(resultado IN ('ELEGIDO','DESCARTE')), motivo TEXT, fecha TEXT, obs TEXT, importacion_id INTEGER,
  UNIQUE(animal_id, etapa));
CREATE TABLE medicion(id INTEGER PRIMARY KEY, animal_id INTEGER NOT NULL REFERENCES animal(id), numero INTEGER NOT NULL,
  fecha TEXT NOT NULL, peso REAL, ce REAL, altura REAL, docilidad REAL, obs TEXT, importacion_id INTEGER);
CREATE INDEX ix_med ON medicion(animal_id, numero);
CREATE TABLE seminal(id INTEGER PRIMARY KEY, animal_id INTEGER NOT NULL REFERENCES animal(id), fecha TEXT NOT NULL,
  concentracion REAL, movilidad REAL, motilidad REAL, ce REAL, obs TEXT, importacion_id INTEGER);
CREATE INDEX ix_sem ON seminal(animal_id, fecha);
CREATE TABLE servicio_toro(id INTEGER PRIMARY KEY, animal_id INTEGER NOT NULL REFERENCES animal(id), fecha TEXT, lote TEXT, obs TEXT, importacion_id INTEGER);
CREATE INDEX ix_st ON servicio_toro(animal_id);
CREATE TABLE ecografia(id INTEGER PRIMARY KEY, vaca_id INTEGER NOT NULL REFERENCES animal(id), fecha TEXT NOT NULL,
  prenada INTEGER NOT NULL, dias INTEGER, detalle TEXT, lote TEXT, obs TEXT, importacion_id INTEGER);
CREATE INDEX ix_eco ON ecografia(vaca_id, fecha);
CREATE TABLE importacion(id INTEGER PRIMARY KEY, ts TEXT, usuario TEXT, tipo TEXT, archivo TEXT, hoja TEXT, opciones TEXT,
  filas INTEGER, cargadas INTEGER, repetidas INTEGER, pendientes INTEGER, estado TEXT NOT NULL DEFAULT 'CARGADA');
CREATE TABLE pendiente(id INTEGER PRIMARY KEY, importacion_id INTEGER, tipo TEXT, opciones TEXT, fila INTEGER, datos TEXT, problema TEXT,
  estado TEXT NOT NULL DEFAULT 'ABIERTO');
CREATE TABLE auditoria(id INTEGER PRIMARY KEY, ts TEXT, usuario TEXT, importacion_id INTEGER, tabla TEXT, registro_id INTEGER,
  accion TEXT, antes TEXT, despues TEXT);
CREATE INDEX ix_aud ON auditoria(tabla, registro_id);
CREATE INDEX ix_aud_imp ON auditoria(importacion_id);
CREATE TABLE alias_columna(tipo TEXT, encabezado TEXT, campo TEXT, PRIMARY KEY(tipo, encabezado));
`;
/* Cada versión nueva del programa agrega su paso acá: una base vieja siempre se puede abrir. */
/* 2: en los años viejos hay un macho y una hembra con el mismo IDV, así que el IDV es único por sexo. Se agrega el color del ternero. */
const ESQUEMA_2 = `
CREATE TABLE animal_n(
  id INTEGER PRIMARY KEY, idv TEXT, ide TEXT, nombre TEXT,
  tipo TEXT NOT NULL DEFAULT 'CABANA' CHECK(tipo IN ('CABANA','EXTERNO')), origen TEXT,
  sexo TEXT CHECK(sexo IS NULL OR sexo IN ('M','H')), fecha_nac TEXT, peso_nac REAL,
  madre_id INTEGER REFERENCES animal(id), padre_id INTEGER REFERENCES animal(id), padre_sn INTEGER NOT NULL DEFAULT 0,
  baja_fecha TEXT, baja_motivo TEXT, baja_detalle TEXT, recomendacion TEXT, obs TEXT);
INSERT INTO animal_n SELECT id,idv,ide,nombre,tipo,origen,sexo,fecha_nac,peso_nac,madre_id,padre_id,padre_sn,baja_fecha,baja_motivo,baja_detalle,recomendacion,obs FROM animal;
DROP TABLE animal;
ALTER TABLE animal_n RENAME TO animal;
CREATE UNIQUE INDEX ux_animal_idv ON animal(idv, coalesce(sexo,'')) WHERE idv IS NOT NULL;
CREATE INDEX ix_animal_idv ON animal(idv);
CREATE UNIQUE INDEX ux_animal_ide ON animal(ide) WHERE ide IS NOT NULL;
CREATE INDEX ix_animal_madre ON animal(madre_id);
CREATE INDEX ix_animal_padre ON animal(padre_id);
CREATE INDEX ix_animal_nac ON animal(fecha_nac);
CREATE INDEX ix_parto_serv ON parto(servicio_id);
ALTER TABLE parto ADD COLUMN color TEXT`;
const MIGRACIONES = [ESQUEMA_1, ESQUEMA_2];

const CONFIG_BASE = { usuario:'Alberto', limite_ia:'294', dias_embrion:'7', pn_alto:'36',
  motivos:'Falta de desarrollo|Falta de músculo|Fenotipo|Carácter|Aplomos|Blanco|Ojos' };

function abrirBase(bytes){
  const db = new App.SQL.Database(bytes || undefined);
  const ver = db.exec('PRAGMA user_version')[0].values[0][0];
  if(ver > MIGRACIONES.length) throw new Error('Esta base fue guardada con una versión más nueva del programa. Usá la última versión.');
  if(bytes){
    const ok = db.exec('PRAGMA integrity_check')[0].values[0][0];
    if(ok !== 'ok') throw new Error('La base está dañada: ' + ok);
    if(ver === 0) throw new Error('Ese archivo no es una base de este programa.');
  }
  db.exec('PRAGMA foreign_keys=OFF; PRAGMA legacy_alter_table=ON');
  for(let v = ver; v < MIGRACIONES.length; v++){ db.exec('BEGIN;' + MIGRACIONES[v] + `;PRAGMA user_version=${v+1};COMMIT;`); }
  db.exec('PRAGMA legacy_alter_table=OFF; PRAGMA foreign_keys=ON');
  for(const k in CONFIG_BASE) db.run('INSERT OR IGNORE INTO config VALUES(?,?)', [k, CONFIG_BASE[k]]);
  return db;
}
function exportar(){ const b = App.db.export(); App.db.exec('PRAGMA foreign_keys=ON'); return b; }

function q(sql, p){
  const st = App.db.prepare(sql); const out = [];
  try { if(p) st.bind(p); const c = st.getColumnNames(), n = c.length; while(st.step()){ const v = st.get(), o = {}; for(let i=0;i<n;i++) o[c[i]] = v[i]; out.push(o); } } finally { st.free(); }
  return out;
}
function q1(sql, p){ return q(sql, p)[0] || null; }
function val(sql, p){ const r = q1(sql, p); return r ? r[Object.keys(r)[0]] : null; }
function cfg(k){ return val('SELECT valor FROM config WHERE clave=?', [k]); }
function setCfg(k, v){ App.db.run('INSERT INTO config VALUES(?,?) ON CONFLICT(clave) DO UPDATE SET valor=excluded.valor', [k, String(v)]); }
function ahora(){ const d = new Date(); const p = n => String(n).padStart(2,'0'); return `${d.getFullYear()}-${p(d.getMonth()+1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`; }
function hoy(){ return ahora().slice(0,10); }

const COLS = {};
function cols(t){ return COLS[t] || (COLS[t] = q(`PRAGMA table_info(${t})`).map(c => c.name)); }
function auditar(tabla, id, accion, antes, despues){
  App.db.run('INSERT INTO auditoria(ts,usuario,importacion_id,tabla,registro_id,accion,antes,despues) VALUES(?,?,?,?,?,?,?,?)',
    [ahora(), App.usuario, App.imp, tabla, id, accion, antes ? JSON.stringify(antes) : null, despues ? JSON.stringify(despues) : null]);
}
function ins(tabla, o){
  const ks = Object.keys(o).filter(k => o[k] !== undefined && cols(tabla).includes(k));
  if(App.imp && cols(tabla).includes('importacion_id') && !ks.includes('importacion_id')){ ks.push('importacion_id'); o = {...o, importacion_id:App.imp}; }
  App.db.run(`INSERT INTO ${tabla}(${ks.join(',')}) VALUES(${ks.map(()=>'?').join(',')})`, ks.map(k => o[k]));
  const id = App.db.exec('SELECT last_insert_rowid()')[0].values[0][0];
  auditar(tabla, id, 'ALTA');
  return id;
}
/* Modifica solo lo que cambió y guarda el valor anterior. */
function upd(tabla, id, cambios){
  const act = q1(`SELECT * FROM ${tabla} WHERE id=?`, [id]); if(!act) throw new Error(`No existe ${tabla} ${id}`);
  const ks = Object.keys(cambios).filter(k => cols(tabla).includes(k) && (cambios[k] ?? null) !== (act[k] ?? null));
  if(!ks.length) return false;
  App.db.run(`UPDATE ${tabla} SET ${ks.map(k=>k+'=?').join(',')} WHERE id=?`, [...ks.map(k => cambios[k] ?? null), id]);
  auditar(tabla, id, 'CAMBIO', Object.fromEntries(ks.map(k=>[k,act[k]])), Object.fromEntries(ks.map(k=>[k,cambios[k] ?? null])));
  return true;
}
function transaccion(fn){
  if(soloMira()) throw new Error('Este equipo está solo para mirar.');
  App.db.exec('BEGIN');
  try { const r = fn(); App.db.exec('COMMIT'); return r; }
  catch(e){ App.db.exec('ROLLBACK'); App.ix = null; throw e; }
}

/* Deshacer: solo la última carga vigente, en orden inverso. */
function ultimaCarga(){ return q1("SELECT * FROM importacion WHERE estado='CARGADA' ORDER BY id DESC LIMIT 1"); }
function cambiosPosteriores(impId){
  return val(`SELECT count(*) FROM auditoria p WHERE p.id > (SELECT max(id) FROM auditoria WHERE importacion_id=?1) AND p.accion IN('ALTA','CAMBIO')
    AND (p.importacion_id IS NULL OR p.importacion_id<>?1)
    AND EXISTS(SELECT 1 FROM auditoria a WHERE a.importacion_id=?1 AND a.tabla=p.tabla AND a.registro_id=p.registro_id)`, [impId]) || 0;
}
function deshacerCarga(impId){
  const u = ultimaCarga(); if(!u || u.id !== impId) throw new Error('Solo se puede deshacer la última carga.');
  /* Las relaciones se controlan todas juntas al final: hacerlo fila por fila tarda más de un minuto en una carga grande. */
  App.db.exec('PRAGMA foreign_keys=OFF');
  try { transaccion(() => {
    const movs = q('SELECT * FROM auditoria WHERE importacion_id=? ORDER BY id DESC', [impId]);
    for(const m of movs){
      if(m.accion === 'ALTA') App.db.run(`DELETE FROM ${m.tabla} WHERE id=?`, [m.registro_id]);
      else if(m.accion === 'CAMBIO'){ const a = JSON.parse(m.antes), ks = Object.keys(a);
        App.db.run(`UPDATE ${m.tabla} SET ${ks.map(k=>k+'=?').join(',')} WHERE id=?`, [...ks.map(k=>a[k]), m.registro_id]); }
    }
    App.db.run("UPDATE importacion SET estado='DESHECHA' WHERE id=?", [impId]);
    App.db.run("DELETE FROM pendiente WHERE importacion_id=?", [impId]);
    App.db.run("UPDATE auditoria SET importacion_id=-importacion_id WHERE importacion_id=?", [impId]);
    if(q('PRAGMA foreign_key_check').length) throw new Error('No se puede deshacer: hay datos cargados después que usan estos animales.');
    auditar('importacion', impId, 'DESHECHA');
  }); } finally { App.db.exec('PRAGMA foreign_keys=ON'); App.ix = null; }
}

/* ================= Guardado en el disco del navegador y copias ================= */
const Disco = {
  idb:null,
  abrir(){ return new Promise((ok, no) => { const r = indexedDB.open('flores-chicas-cabana', 1);
    r.onupgradeneeded = () => { r.result.createObjectStore('kv'); r.result.createObjectStore('copias'); };
    r.onsuccess = () => { Disco.idb = r.result; ok(); }; r.onerror = () => no(r.error); }); },
  op(store, modo, fn){ return new Promise((ok, no) => { const t = Disco.idb.transaction(store, modo, {durability:'strict'}); const r = fn(t.objectStore(store));
    t.oncomplete = () => ok(r && r.result); t.onerror = () => no(t.error); t.onabort = () => no(t.error); }); },
  leer(k){ return Disco.op('kv','readonly', s => s.get(k)); },
  poner(k, v){ return Disco.op('kv','readwrite', s => s.put(v, k)); },
  /* varias claves en una sola operación: o se guardan todas o ninguna */
  varios(o){ return Disco.op('kv','readwrite', s => { for(const k in o) s.put(o[k], k); }); },
  copias(){ return Disco.op('copias','readonly', s => s.getAllKeys()); },
  leerCopia(k){ return Disco.op('copias','readonly', s => s.get(k)); },
  async copiar(motivo){ // conserva las últimas 8 más una por día de los últimos 14 días
    const k = ahora() + ' · ' + motivo; const b = exportar();
    await Disco.op('copias','readwrite', s => s.put(b, k));
    const ks = (await Disco.copias()).sort().reverse(); const dias = new Set(); const borrar = [];
    ks.forEach((x, i) => { const d = x.slice(0,10); const nuevo = !dias.has(d); dias.add(d); if(i >= 8 && !(nuevo && dias.size <= 14)) borrar.push(x); });
    for(const x of borrar) await Disco.op('copias','readwrite', s => s.delete(x));
  }
};
/* Mientras se escribe en el disco queda una marca. Si el equipo se apaga en ese instante, al reabrir se avisa que el último cambio pudo no haber quedado. */
const Marca = {n:0, k:'cabana-guardando',
  leer(){ try { return localStorage.getItem(this.k); } catch(e){ return null; } },
  olvidar(){ App.cortado = null; if(!this.n) try { localStorage.removeItem(this.k); } catch(e){} },
  poner(){ this.n++; try { localStorage.setItem(this.k, ahora()); } catch(e){} },
  sacar(bien){ this.n--; if(bien && !this.n) try { localStorage.removeItem(this.k); } catch(e){} }};
addEventListener('beforeunload', e => { if(Marca.n) e.preventDefault(); });
async function guardar(){
  if(App.demo) return;
  const b = exportar(); let bien = false; Marca.poner();
  try { if(Nube.on) await Nube.anotar(b); else await Disco.poner('actual', b); bien = true; } finally { Marca.sacar(bien); }
  App.guardado = ahora();
  await copiaEnCarpeta(b);
}
async function copiaEnCarpeta(b){
  if(!App.carpeta || App.demo) return;
  try {
    if((await App.carpeta.queryPermission({mode:'readwrite'})) !== 'granted'){ App.carpetaEstado = 'permiso'; return; }
    const nombre = `FloresChicas_${hoy()}.db`;
    const fh = await App.carpeta.getFileHandle(nombre, {create:true});
    const w = await fh.createWritable(); await w.write(b); await w.close();
    const f = await fh.getFile(); const leido = new Uint8Array(await f.arrayBuffer()); // relee la copia para comprobarla
    if(leido.length !== b.length || !leido.every((x, i) => x === b[i])) throw new Error('la copia no coincide');
    App.carpetaEstado = 'ok'; App.ultimaCopia = ahora(); await Disco.poner('ultimaCopia', App.ultimaCopia);
  } catch(e){ App.carpetaEstado = 'error: ' + e.message; }
}
/* rescate: lo que uno mismo cargó y no llegó a subir se guarda siempre, tenga el perfil que tenga */
function descargar(nombre, contenido, mime, rescate){
  if(sinBajar() && !rescate) return toast('Tu perfil es solo para mirar: no descarga datos.');
  const u = URL.createObjectURL(new Blob([contenido], {type:mime || 'application/octet-stream'}));
  const a = document.createElement('a'); a.href = u; a.download = nombre; document.body.append(a); a.click(); a.remove(); setTimeout(()=>URL.revokeObjectURL(u), 20000);
}

/* ================= Lectura de archivos y limpieza de datos ================= */
const sinAcento = s => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g,'');
const norm = s => sinAcento(s).toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
const esVacio = v => v == null || (typeof v === 'string' && v.trim() === '');

function leerCSV(texto){
  texto = texto.replace(/^\uFEFF/,''); const primera = texto.split(/\r?\n/).slice(0,5).join('\n');
  const cuenta = c => primera.split(c).length; const sep = [';','\t',','].sort((a,b)=>cuenta(b)-cuenta(a))[0];
  const filas = []; let f = [], c = '', com = false;
  for(let i=0;i<texto.length;i++){ const x = texto[i];
    if(com){ if(x==='"'){ if(texto[i+1]==='"'){c+='"';i++;} else com=false; } else c+=x; }
    else if(x==='"' && c==='') com = true;
    else if(x===sep){ f.push(c); c=''; }
    else if(x==='\n'){ f.push(c.replace(/\r$/,'')); filas.push(f); f=[]; c=''; }
    else c+=x; }
  if(c!==''||f.length){ f.push(c); filas.push(f); }
  return filas.map(r => r.map(v => v.trim()===''?null:v.trim()));
}
async function leerArchivo(file){
  const buf = new Uint8Array(await file.arrayBuffer());
  if(/\.(csv|txt|tsv)$/i.test(file.name)){
    let t; try { t = new TextDecoder('utf-8',{fatal:true}).decode(buf); } catch(e){ t = new TextDecoder('windows-1252').decode(buf); }
    return [{nombre:'(única)', filas:leerCSV(t)}];
  }
  const wb = XLSX.read(buf, {type:'array', cellDates:false, cellFormula:false, cellHTML:false});
  const d1904 = !!(wb.Workbook && wb.Workbook.WBProps && wb.Workbook.WBProps.date1904);
  return wb.SheetNames.map(n => ({nombre:n, d1904, filas:XLSX.utils.sheet_to_json(wb.Sheets[n], {header:1, raw:true, defval:null, blankrows:true})})).filter(h => h.filas.some(f => f.some(c => !esVacio(c))));
}

const p2 = n => String(n).padStart(2,'0');
function iso(a,m,d){ const x = new Date(Date.UTC(a,m-1,d)); return (x.getUTCFullYear()===a && x.getUTCMonth()===m-1 && x.getUTCDate()===d) ? `${a}-${p2(m)}-${p2(d)}` : null; }
function dias(a,b){ return Math.round((Date.parse(b) - Date.parse(a)) / 864e5); }
function sumarDias(f,n){ return new Date(Date.parse(f)+n*864e5).toISOString().slice(0,10); }
/* fmt 'md' cuando la columna entera viene en formato mes/día */
function leerFecha(v, fmt, d1904){
  if(esVacio(v)) return {v:null};
  if(typeof v === 'number'){ if(v < 20000 || v > 60000) return {err:`"${v}" no es una fecha`};
    const x = new Date(Math.round((Math.floor(v) + (d1904?1462:0) - 25569)*864e5)); return {v:x.toISOString().slice(0,10)}; }
  const s = String(v).trim(); let m;
  if(m = s.match(/^(\d{4})[-\/.](\d{1,2})[-\/.](\d{1,2})/)){ const r = iso(+m[1],+m[2],+m[3]); return r?{v:r}:{err:`"${s}" no es una fecha`}; }
  if(m = s.match(/^(\d{1,2})[-\/.](\d{1,2})[-\/.](\d{2}|\d{4})(?!\d)/)){ let a = +m[3]; if(a<100) a += 2000;
    const r = fmt==='md' ? iso(a,+m[1],+m[2]) : iso(a,+m[2],+m[1]); return r?{v:r}:{err:`"${s}" no es una fecha`}; }
  if(/^\d{5}$/.test(s)) return leerFecha(+s, fmt, d1904);
  return {err:`"${s}" no es una fecha`};
}
function formatoFecha(valores){ let dm=0, md=0; for(const v of valores){ const m = typeof v==='string' && v.trim().match(/^(\d{1,2})[-\/.](\d{1,2})[-\/.]\d{2,4}/); if(m){ if(+m[1]>12) dm++; if(+m[2]>12) md++; } } return md && !dm ? 'md' : 'dm'; }

function leerNum(v, miles){
  if(esVacio(v)) return {v:null}; if(typeof v === 'number') return {v};
  let s = String(v).trim().replace(/\s|%|kg|cm/gi,'');
  if(s.includes(',') && s.includes('.')) s = s.lastIndexOf(',')>s.lastIndexOf('.') ? s.replace(/\./g,'').replace(',','.') : s.replace(/,/g,'');
  else if(s.includes(',')) s = s.replace(',','.');
  else if(miles && /^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g,'');
  return /^-?\d*\.?\d+$/.test(s) ? {v:+s} : {txt:String(v).trim()};
}
/* IDE: 15 dígitos. Se guarda sin espacios y se muestra como 032 010000001234 */
function leerIDE(v){
  if(esVacio(v)) return {v:null};
  let s = typeof v==='number' ? (Number.isSafeInteger(v)?String(v):v.toExponential()) : String(v).trim();
  if(/\de\+?\d/i.test(s)) return {err:`Excel dañó la caravana electrónica (${s}). Hay que pasar esa columna como texto.`};
  let d = s.replace(/\.0+$/,'').replace(/\D/g,'');
  if(!d) return {v:null};
  if(d.length===12) d = '032'+d; if(d.length===14) d = '0'+d;
  return d.length===15 ? {v:d} : {err:`La caravana electrónica "${s}" tiene ${d.length} números y debería tener 15`};
}
const verIDE = d => d ? d.slice(0,3)+' '+d.slice(3) : '';
function leerIDV(v){
  if(esVacio(v)) return {v:null};
  let s = String(v).trim().toUpperCase().replace(/[\u2010-\u2015\u2212]/g,'-').replace(/\s*-\s*/g,'-').replace(/\.0$/,'').replace(/\s+/g,' '); let m;
  if(/^0?32\s?\d{12}$/.test(s)) return {esIDE:true, v:null, ide:leerIDE(s).v};
  if(m = s.match(/^(\d{2}) ([A-Z0-9]{3,5})$/)) s = m[1]+'-'+m[2];
  if(m = s.match(/^(\d)-([A-Z0-9]{3,5})$/)) s = '0'+m[1]+'-'+m[2];
  if(m = s.match(/^(\d{2})(\d{4})$/)) s = m[1]+'-'+m[2];
  return {v:s};
}
const ES_IDV = /^\d{2}-[A-Z0-9]{2,6}$/;
function leerSexo(v){
  if(esVacio(v)) return {v:null}; const s = norm(v);
  if(/^(m|macho|machos|male|torito|toro|bull|1)$/.test(s)) return {v:'M'};
  if(/^(h|hembra|hembras|f|female|ternera|vaquillona|heifer|2)$/.test(s)) return {v:'H'};
  return {err:`No entiendo el sexo "${v}"`};
}
const idvDeIDE = (ide, fecha) => fecha.slice(2,4)+'-'+ide.slice(-4);
const esSN = s => /^(servicio natural|serv natural|s n|sn|natural|repaso|toro repaso|toro de repaso|no sabe|no se sabe|ns|desconocido|sin dato)$/.test(norm(s));

/* Encuentra la fila de encabezados aunque arriba haya títulos */
function buscarEncabezado(filas, campos){
  let mejor = {i:0, pts:-1};
  for(let i=0;i<Math.min(filas.length,15);i++){ const f = filas[i]||[]; let pts = 0;
    for(const c of f) if(typeof c==='string'){ const n = norm(c); pts += 0.1; if(n && campos.some(k => k.syn.includes(n))) pts += 2; }
    if(pts > mejor.pts) mejor = {i, pts}; }
  return mejor.i;
}
function mapear(enc, tipo, campos){
  const alias = Object.fromEntries(q('SELECT encabezado,campo FROM alias_columna WHERE tipo=?',[tipo]).map(a=>[a.encabezado,a.campo]));
  const ks = campos.map(c=>c.k), usado = new Set(), mapa = enc.map(()=>null);
  enc.forEach((h,i)=>{ const n = norm(h); if(n && n in alias && (alias[n]==='' || (ks.includes(alias[n]) && !usado.has(alias[n])))){ mapa[i] = alias[n]; if(alias[n]) usado.add(alias[n]); } });
  for(const c of campos){ if(usado.has(c.k)) continue; let best = -1, pos = 1e9;
    enc.forEach((h,i)=>{ if(mapa[i]!==null) return; const p = c.syn.indexOf(norm(h)); if(p>=0 && p<pos){ pos=p; best=i; } });
    if(best>=0){ mapa[best]=c.k; usado.add(c.k); } }
  return mapa.map(m => m || '');
}

/* ================= Reglas de la cabaña ================= */
/* Índice en memoria para buscar rápido por caravana */
function indice(){
  if(App.ix) return App.ix;
  const ix = {a:new Map(), idv:new Map(), idvS:new Map(), ide:new Map(), viejo:new Map(), nom:new Map(), suf:new Map(), partos:new Map()};
  for(const x of q('SELECT a.id,a.idv,a.ide,a.nombre,a.tipo,a.sexo,a.fecha_nac,a.baja_fecha,a.baja_motivo,(p.id IS NOT NULL) con_parto FROM animal a LEFT JOIN parto p ON p.cria_id=a.id')) sumarIndice(ix, x);
  for(const h of q('SELECT animal_id,ide_anterior FROM ide_historial WHERE ide_anterior IS NOT NULL')) if(!ix.ide.has(h.ide_anterior)) ix.viejo.set(h.ide_anterior, h.animal_id);
  for(const t of q('SELECT nombre,animal_id FROM toro_alias')) ix.nom.set(t.nombre, t.animal_id);
  for(const p of q('SELECT parida_id,cria_id,fecha FROM parto WHERE parida_id IS NOT NULL')) sumarParto(ix, p.parida_id, p.fecha, p.cria_id);
  return App.ix = ix;
}
function sumarParto(ix, m, fecha, cria){ if(!ix.partos.has(m)) ix.partos.set(m, []); ix.partos.get(m).push({fecha, cria}); }
function sumarIndice(ix, x){
  ix.a.set(x.id, x); if(x.idv){ if(!ix.idv.has(x.idv)) ix.idv.set(x.idv, x.id); if(x.sexo) ix.idvS.set(x.sexo+x.idv, x.id); const s = x.idv.split('-').pop(); if(!ix.suf.has(s)) ix.suf.set(s, []); ix.suf.get(s).push(x.id); }
  if(x.ide) ix.ide.set(x.ide, x.id); if(x.nombre && !ix.nom.has(norm(x.nombre))) ix.nom.set(norm(x.nombre), x.id);
}
function altaAnimal(o){ const id = ins('animal', o); sumarIndice(indice(), {id, idv:null, ide:null, nombre:null, tipo:'CABANA', sexo:null, fecha_nac:null, baja_fecha:null, con_parto:0, ...o}); return id; }

/* Hay IDV viejos repetidos en un macho y una hembra: si se sabe el sexo, se busca primero ese */
const porIDV = (ix, idv, sexo) => (sexo && ix.idvS.get(sexo+idv)) || ix.idv.get(idv);

/* Fix Tag: cambia el IDE, conserva el IDV y guarda la caravana anterior */
function cambiarIDE(id, ide, motivo, fecha){
  const ix = indice(), a = ix.a.get(id); if(a.ide === ide) return;
  const ant = a.ide; upd('animal', id, {ide});
  if(ant){ ins('ide_historial', {animal_id:id, ide_anterior:ant, ide_nueva:ide, fecha:fecha||hoy(), motivo}); ix.ide.delete(ant); ix.viejo.set(ant, id); }
  a.ide = ide; if(ide){ ix.ide.set(ide, id); ix.viejo.delete(ide); }
}

/* Variantes de un IDV con un solo error de tipeo */
function parecidos(idv, ix, filtro){
  const out = new Set(), L = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  const prueba = s => { const id = ix.idv.get(s); if(id && (!filtro || filtro(ix.a.get(id)))) out.add(s); };
  for(let i=0;i<idv.length;i++){ if(i<idv.length-1) prueba(idv.slice(0,i)+idv[i+1]+idv[i]+idv.slice(i+2)); }
  if(!idv.includes('-') || idv.split('-')[0].length!==2) for(const id of (ix.suf.get(idv.split('-').pop())||[])) prueba(ix.a.get(id).idv);
  if(out.size < 4) for(let i=0;i<idv.length;i++) if(idv[i]!=='-') for(const c of L) prueba(idv.slice(0,i)+c+idv.slice(i+1));
  return [...out].slice(0,4);
}
function distancia(a,b){ const m=a.length,n=b.length; if(Math.abs(m-n)>2) return 9; let p=[...Array(n+1).keys()]; for(let i=1;i<=m;i++){ const c=[i]; for(let j=1;j<=n;j++) c[j]=Math.min(p[j]+1,c[j-1]+1,p[j-1]+(a[i-1]===b[j-1]?0:1)); p=c; } return p[n]; }

/* Padre: por ID o por nombre. Devuelve {sn} | {id} | {nuevo:clave,nombre,idv} | null */
function buscarPadre(idTxt, nombre, ix){
  const idv = idTxt ? leerIDV(idTxt).v : null;
  if((nombre && esSN(nombre)) || (!nombre && idTxt && esSN(idTxt))) return {sn:true};
  if(idv && ix.idv.has(idv)) return {id:porIDV(ix, idv, 'M')};
  for(const t of [nombre, idTxt]) if(t && ix.nom.has(norm(t))) return {id:ix.nom.get(norm(t))};
  if(!nombre && !idTxt) return null;
  const esId = idv && ES_IDV.test(idv);
  return {nuevo:norm(nombre || idv), nombre:nombre || (esId?null:String(idTxt).trim()), idv:esId?idv:null};
}
function parecidoPadre(nombre, ix){
  const n = norm(nombre||''); if(n.length<4) return null; let best=null, d0=3;
  for(const [k,id] of ix.nom){ const d = distancia(n,k); if(d<d0 && d<=Math.max(1,Math.floor(n.length/4))){ d0=d; best=id; } } return best;
}

/* Asignación de padre y de madre verdadera.
   IA: menos de 294 días entre la inseminación y el parto = hijo del toro usado; 294 o más = servicio natural (repaso). El límite está en Ajustes.
   Embrión: el implante se hace con un embrión de 7 días, así que el corte equivale a 287 días desde el implante. */
const VENTANA = 400;
function asignarPadre(partoId){
  const p = q1('SELECT * FROM parto WHERE id=?',[partoId]);
  if(!p || p.padre_regla==='ARCHIVO' || p.padre_regla==='MANUAL' || p.padre_regla==='SIN_MADRE') return;
  const lim = +cfg('limite_ia'), dEmb = +cfg('dias_embrion');
  let r = {servicio_id:null, dias_gestacion:null, es_embrion:0, receptora_id:null, padre_regla:'SIN_SERVICIO', alerta:null}, madre = p.parida_id, padre = null, sn = 1;
  const serv = p.parida_id ? q('SELECT * FROM servicio WHERE vaca_id=? AND fecha<=? AND fecha>=? ORDER BY fecha DESC, id DESC', [p.parida_id, p.fecha, sumarDias(p.fecha,-VENTANA)]) : [];
  if(serv.length){
    const conDias = serv.map(s => ({...s, d:dias(s.fecha,p.fecha) + (s.tipo==='EMBRION'?dEmb:0)}));
    const directos = conDias.filter(s => s.tipo!=='NATURAL');
    const s = directos.find(x => x.d<lim && x.d>=260) || directos.find(x => x.d<lim) || null;
    if(s && s.tipo==='EMBRION'){
      r = {...r, servicio_id:s.id, dias_gestacion:s.d, es_embrion:1, receptora_id:p.parida_id, padre_regla:'EMBRION'}; madre = s.donante_id; padre = s.padre_id; sn = padre?0:1;
      if(!madre) r.alerta = 'La planilla de embriones no tiene la donante';
    } else if(s){ r = {...r, servicio_id:s.id, dias_gestacion:s.d, padre_regla:'IA'}; padre = s.padre_id; sn = 0; if(!padre) r.alerta = 'La inseminación no tiene padre cargado'; }
    else if(directos.length){ const u = directos[0], n = conDias.find(x => x.tipo==='NATURAL' && x.fecha>=u.fecha); r = {...r, servicio_id:u.id, padre_regla:'REPASO'}; if(n && n.padre_id){ padre = n.padre_id; sn = 0; } }
    else { const n = conDias[0]; r = {...r, servicio_id:n.id, padre_regla:'NATURAL'}; padre = n.padre_id; sn = padre?0:1; }
    if(s && s.d<260) r.alerta = `Gestación muy corta (${s.d} días): revisar fecha de servicio o de parto`;
  } else r.alerta = 'La vaca no tiene planilla de servicio: queda como servicio natural';
  upd('parto', p.id, r); upd('animal', p.cria_id, {madre_id:madre, padre_id:padre, padre_sn:sn});
}
/* El año de un servicio es siempre el de la parición: las inseminadas en la primavera de 2024 van con los partos de 2025. Las de enero paren ese mismo año. */
const PARICION = "strftime('%Y',date(s.fecha,'+280 days'))";
/* ¿El ternero es de esta inseminación o de este embrión? Los partos del programa anterior a veces no traen la inseminación ligada: ahí se mira el toro y los días. */
const esHijoDe = () => `EXISTS(SELECT 1 FROM parto p JOIN animal c ON c.id=p.cria_id WHERE p.parida_id=s.vaca_id AND c.padre_id=s.padre_id AND (p.servicio_id=s.id OR (p.servicio_id IS NULL AND s.tipo='IA' AND julianday(p.fecha)-julianday(s.fecha)>=240 AND julianday(p.fecha)-julianday(s.fecha)<${+cfg('limite_ia')})))`;
const REGLA = {IA:'Inseminación', REPASO:'Repaso', NATURAL:'Servicio natural', EMBRION:'Trasplante embrionario', SIN_SERVICIO:'Sin planilla de servicio', ARCHIVO:'Programa anterior', MANUAL:'Corregido a mano', SIN_MADRE:'Falta la madre'};
const reglaTxt = r => r.padre_regla==='ARCHIVO' ? (r.padre_id ? (r.dias_gestacion?'Inseminación (programa anterior)':'Dato del programa anterior') : r.padre_sn ? 'Servicio natural (programa anterior)' : 'Sin padre') : REGLA[r.padre_regla]||'';

/* ---- Vacas que figuran con dos partos en la misma parición ----
   Pasa cuando al cargar se pisa la madre anterior. Decide la ecografía: preñada de IA, el bueno es el parto de antes de los 294 días; de 1er o 2º retorno, el de 294 o más.
   Si uno solo cumple, al otro ternero se le saca la madre. Si cumplen los dos, ninguno o no hay ecografía, no se toca nada y queda para revisar. */
function tipoEco(e){ if(!e) return null; if(!e.prenada) return 'VACIA'; const n = norm(e.detalle);
  if(/\b(2|2do|2da|2o|segundo)\b.*\bret|\br ?2\b|\b2 ?r\b/.test(n)) return 'R2'; if(/\b(1|1er|1ro|1o|primer|primero)\b.*\bret|\br ?1\b|\b1 ?r\b/.test(n)) return 'R1';
  if(/\bret|repaso|\btoro|natural/.test(n)) return 'R'; if(/\bia\b|insemin/.test(n)) return 'IA';
  if(e.dias!=null && e.fs){ const d = dias(e.fs,e.fecha)-e.dias; return d<=12 ? 'IA' : d<=31 ? 'R1' : 'R2'; } return null; }
const ECO = {IA:'preñada de IA', R1:'preñada de 1er retorno', R2:'preñada de 2º retorno', R:'preñada del repaso', VACIA:'vacía'};
const doblesOk = () => new Set((cfg('dobles_ok')||'').split(',').filter(Boolean));
function dobles(ids, solo){ if(ids && !ids.length) return []; const ok = doblesOk(), lim = +cfg('limite_ia'), out = [];
  const vs = q(`SELECT DISTINCT a.parida_id v FROM parto a JOIN parto b ON b.parida_id=a.parida_id AND b.fecha>a.fecha AND julianday(b.fecha)-julianday(a.fecha)<270 ${ids?`WHERE a.parida_id IN(${ids.map(Number).join(',')})`:solo?`WHERE a.fecha>='${+solo}-01-01' AND a.fecha<='${+solo}-12-31'`:''}`).map(r=>r.v);
  for(const v of vs){ const ps = q(`SELECT p.*,a.idv cria,a.sexo,a.peso_nac,a.madre_id,a.padre_sn,a.baja_fecha,coalesce(s.nombre,s.idv) padre FROM parto p JOIN animal a ON a.id=p.cria_id LEFT JOIN animal s ON s.id=a.padre_id WHERE p.parida_id=? ORDER BY p.fecha,p.id`,[v]);
    for(let i=0;i<ps.length;){ let j = i+1; while(j<ps.length && dias(ps[i].fecha,ps[j].fecha)<270) j++; const g = ps.slice(i,j); i = j; const fs = [...new Set(g.map(p=>p.fecha))]; if(fs.length<2) continue;
      const anio = g[0].fecha.slice(0,4), k = v+':'+anio; if(ok.has(k) || (solo && anio!==solo)) continue;
      const s = q1(`SELECT s.*,coalesce(t.nombre,t.idv) toro FROM servicio s LEFT JOIN animal t ON t.id=s.padre_id WHERE s.vaca_id=? AND s.tipo='IA' AND s.fecha<? AND s.fecha>=? ORDER BY s.fecha DESC LIMIT 1`,[v,sumarDias(fs[0],-200),sumarDias(fs[0],-VENTANA)]);
      const es = q(`SELECT * FROM ecografia WHERE vaca_id=? AND fecha>? AND fecha<=? ORDER BY fecha DESC`,[v,s?s.fecha:sumarDias(fs[0],-300),fs[fs.length-1]]).map(e=>({...e, tipo:tipoEco({...e, fs:s&&s.fecha})})), eco = es.find(e=>e.tipo) || es[0] || null, t = eco && eco.tipo;
      const d = {v, k, anio, idv:val('SELECT idv FROM animal WHERE id=?',[v]), serv:s, eco, tipo:t, partos:g.map(p=>({...p, dias:s?dias(s.fecha,p.fecha):null})), malos:null};
      if(s && t && t!=='VACIA'){ const bien = fs.filter(f=>(dias(s.fecha,f)<lim)===(t==='IA')); d.cumplen = bien.length;
        /* a uno o dos días pueden ser mellizos anotados en días distintos: eso lo decide una persona */
        if(bien.length===1 && fs.every(f=>f===bien[0]||Math.abs(dias(f,bien[0]))>2) && g.every(p=>!p.es_embrion && p.madre_id===v)){ d.bueno = bien[0]; d.malos = d.partos.filter(p=>p.fecha!==bien[0]); } }
      out.push(d); } }
  return out.sort((a,b)=>b.partos[0].fecha.localeCompare(a.partos[0].fecha)); }
function sacarMadre(p, texto){ upd('parto', p.id, {parida_id:null, servicio_id:null, dias_gestacion:null, padre_regla:'SIN_MADRE', alerta:texto}); upd('animal', p.cria_id, {madre_id:null, padre_id:null, padre_sn:0}); }
function resolverDobles(ids){ const r = {resueltos:0, revisar:0}; for(const d of dobles(ids)){ if(!d.malos){ r.revisar++; continue; } r.resueltos++; const b = d.partos.find(p=>p.fecha===d.bueno);
    for(const p of d.malos) sacarMadre(p, `La planilla decía madre ${d.idv}. La ecografía la dio ${ECO[d.tipo]}, así que su parto es el del ${verFecha(d.bueno)} (${b.dias} días) y no el de este ternero (${p.dias} días). Falta cargarle la madre verdadera`); } return r; }

/* ---- Resúmenes ---- */
const prom = v => v.length ? v.reduce((a,b)=>a+b,0)/v.length : null;
function resumenCrias(madreId){
  const c = q(`SELECT a.*, p.es_embrion, p.receptora_id, p.dificultad, p.obs obs_parto, e.resultado, e.motivo,
     EXISTS(SELECT 1 FROM parto x WHERE x.parida_id=a.id) fue_madre, coalesce(s.nombre,s.idv) padre
     FROM animal a LEFT JOIN parto p ON p.cria_id=a.id LEFT JOIN evaluacion e ON e.animal_id=a.id AND e.etapa='EVALUACION' LEFT JOIN animal s ON s.id=a.padre_id
     WHERE a.madre_id=? ORDER BY a.fecha_nac`, [madreId]);
  return {crias:c, ...calcCrias(c)};
}
/* Partos de una vaca. Los mellizos son un solo parto: se cuentan las fechas con más de 30 días de diferencia. */
function partosDe(id){ const f = []; for(const r of q('SELECT fecha FROM parto WHERE parida_id=? ORDER BY fecha',[id])) if(!f.length || dias(f[f.length-1], r.fecha)>30) f.push(r.fecha);
  return {n:f.length, primero:f[0]||null, ultimo:f[f.length-1]||null, intervalo:f.length>1?dias(f[0], f[f.length-1])/(f.length-1):null}; }
/* Las crías por embrión no entran en los pesos al nacer: las gestó otra vaca. */
function calcCrias(c, alto = +cfg('pn_alto')){
  const propias = c.filter(x=>!x.es_embrion), pn = propias.map(x=>x.peso_nac).filter(x=>x!=null), m = prom(pn);
  const de = pn.length>1 ? Math.sqrt(pn.reduce((a,b)=>a+(b-m)**2,0)/(pn.length-1)) : null;
  const ev = c.filter(x=>x.sexo==='M' && x.resultado);
  const deSexo = s => prom(propias.filter(x=>x.sexo===s).map(x=>x.peso_nac).filter(x=>x!=null));
  return {n:propias.length, nEmb:c.length-propias.length, pn:m, de, nPeso:pn.length, nAlto:pn.filter(x=>x>alto).length, pnM:deSexo('M'), pnH:deSexo('H'), muertas:c.filter(x=>x.baja_motivo==='Muerte').length, pct36:pn.length?100*pn.filter(x=>x>alto).length/pn.length:null, min:pn.length?Math.min(...pn):null, max:pn.length?Math.max(...pn):null,
    cv:de!=null?100*de/m:null, evaluados:ev.length, elegidos:ev.filter(x=>x.resultado==='ELEGIDO').length, hijasMadre:c.filter(x=>x.fue_madre).length, hembras:c.filter(x=>x.sexo==='H').length, machos:c.filter(x=>x.sexo==='M').length};
}
function resumenPadres(anio, soloId){
  const w = (anio?` AND substr(c.fecha_nac,1,4)='${+anio}'`:'') + (soloId!=null?` AND ${soloId?`c.padre_id=${+soloId}`:'c.padre_id IS NULL AND c.padre_sn=1'}`:'');
  const base = `FROM animal c %J WHERE c.tipo='CABANA' AND (c.padre_id IS NOT NULL OR c.padre_sn=1) AND EXISTS(SELECT 1 FROM parto pp WHERE pp.cria_id=c.id) ${w} GROUP BY coalesce(c.padre_id,0)`;
  const g = (sel, j) => new Map(q(`SELECT coalesce(c.padre_id,0) k, ${sel} ${base.replace('%J', j||'')}`).map(r=>[r.k,r]));
  const A = g(`count(*) crias, sum(c.sexo='M') machos, sum(c.sexo='H') hembras, avg(c.peso_nac) pn, sum(c.baja_motivo='Muerte') muertes`);
  const E = g(`count(*) evaluados, sum(e.resultado='ELEGIDO') elegidos, sum(e.resultado='DESCARTE') descartes`, `JOIN evaluacion e ON e.animal_id=c.id AND e.etapa='EVALUACION'`);
  const P = g(`count(DISTINCT c.id) posteriores`, `JOIN evaluacion e ON e.animal_id=c.id AND e.etapa<>'EVALUACION' AND e.resultado='DESCARTE'`);
  const M = n => g(`count(*) n, avg(m.peso) peso, avg(m.ce) ce, avg(m.altura) altura, avg(m.docilidad) doc`, `JOIN medicion m ON m.animal_id=c.id AND m.numero=${n}`);
  const M1 = M(1), M2 = M(2), S = g(`count(DISTINCT c.id) n, avg(s.concentracion) conc, avg(s.movilidad) mov, avg(s.motilidad) mot`, 'JOIN seminal s ON s.animal_id=c.id');
  const mot = {}; for(const r of q(`SELECT coalesce(c.padre_id,0) k, coalesce(e.motivo,'Sin motivo') motivo, count(*) n FROM animal c JOIN evaluacion e ON e.animal_id=c.id AND e.etapa='EVALUACION' AND e.resultado='DESCARTE' WHERE 1=1 ${w} GROUP BY 1,2`)) (mot[r.k] = mot[r.k]||{})[r.motivo] = r.n;
  const inf = new Map(q(`SELECT id,nombre,idv,origen,tipo FROM animal WHERE id IN(SELECT padre_id FROM animal)`).map(r=>[r.id,r]));
  return [...A.values()].map(a => { const i = inf.get(a.k)||{}, e = E.get(a.k)||{}, m1 = M1.get(a.k)||{}, m2 = M2.get(a.k)||{}, s = S.get(a.k)||{};
    return {id:a.k, padre:a.k?(i.nombre||i.idv):'Servicio natural', idv:i.idv||null, origen:i.origen||(a.k?(i.tipo==='EXTERNO'?'Externo':null):null), ...a, evaluados:e.evaluados||0, elegidos:e.elegidos||0, descartes:e.descartes||0,
      pctEleg:e.evaluados?100*e.elegidos/e.evaluados:null, pctDesc:e.evaluados?100*e.descartes/e.evaluados:null, motivos:mot[a.k]||{}, posteriores:(P.get(a.k)||{}).posteriores||0,
      n1:m1.n||0, peso1:m1.peso, ce1:m1.ce, alt1:m1.altura, doc:m1.doc, n2:m2.n||0, peso2:m2.peso, ce2:m2.ce, alt2:m2.altura, nSem:s.n||0, conc:s.conc, mov:s.mov, mot:s.mot}; });
}
/* Lista de toritos con su estado y últimos datos */
function toritos(anio){
  return q(`SELECT a.id,a.idv,a.ide,a.fecha_nac,a.peso_nac,a.recomendacion,a.obs obs_animal,a.baja_motivo,a.madre_id,a.padre_id,a.padre_sn,m.idv madre,coalesce(s.nombre,s.idv,CASE WHEN a.padre_sn=1 THEN 'Servicio natural' END) padre, pa.es_embrion,
    e.resultado,e.motivo,(SELECT group_concat(etapa||': '||coalesce(motivo,'sin motivo'),'; ') FROM evaluacion x WHERE x.animal_id=a.id AND x.etapa<>'EVALUACION' AND x.resultado='DESCARTE') desc_post,
    m1.fecha f1,m1.peso peso1,m1.ce ce1,m1.altura alt1,m1.docilidad doc,m1.obs obs1,m2.fecha f2,m2.peso peso2,m2.ce ce2,m2.altura alt2,m2.obs obs2,
    sm.fecha fsem,sm.concentracion conc,sm.movilidad mov,sm.motilidad mot,(SELECT min(fecha) FROM servicio_toro t WHERE t.animal_id=a.id) fserv, EXISTS(SELECT 1 FROM servicio_toro t WHERE t.animal_id=a.id) sirvio,
    (SELECT ce FROM (SELECT fecha,ce FROM medicion WHERE animal_id=a.id AND ce IS NOT NULL UNION ALL SELECT fecha,ce FROM seminal WHERE animal_id=a.id AND ce IS NOT NULL) ORDER BY fecha DESC LIMIT 1) ce_ult
    FROM animal a JOIN parto pa ON pa.cria_id=a.id LEFT JOIN animal m ON m.id=a.madre_id LEFT JOIN animal s ON s.id=a.padre_id
    LEFT JOIN evaluacion e ON e.animal_id=a.id AND e.etapa='EVALUACION'
    LEFT JOIN medicion m1 ON m1.id=(SELECT id FROM medicion WHERE animal_id=a.id AND numero=1 ORDER BY fecha DESC LIMIT 1)
    LEFT JOIN medicion m2 ON m2.id=(SELECT id FROM medicion WHERE animal_id=a.id AND numero=2 ORDER BY fecha DESC LIMIT 1)
    LEFT JOIN seminal sm ON sm.id=(SELECT id FROM seminal WHERE animal_id=a.id ORDER BY fecha DESC LIMIT 1)
    WHERE a.sexo='M' AND a.idv IS NOT NULL ${anio?`AND substr(a.fecha_nac,1,4)='${+anio}'`:''} ORDER BY a.idv`).map(t => ({...t, estado:estadoTorito(t)}));
}
function estadoTorito(t){ return t.baja_motivo ? t.baja_motivo : t.desc_post ? 'Descarte posterior' : t.resultado==='DESCARTE' ? 'Descarte' : t.sirvio ? 'En servicio' : t.f2 ? '2ª medición' : t.f1 ? '1ª medición' : t.resultado==='ELEGIDO' ? 'Elegido' : 'Sin evaluar'; }
const sigue = t => !['Muerte','Venta','Descarte','Descarte posterior'].includes(t.estado);
/* Planilla de venta */
function planillaVenta(lista){
  const cache = new Map();
  return lista.map(t => { let mm = cache.get(t.madre_id);
    if(!mm && t.madre_id){ const md = q1(`SELECT a.peso_nac,coalesce(s.nombre,s.idv,CASE WHEN a.padre_sn=1 THEN 'Servicio natural' END) padre FROM animal a LEFT JOIN animal s ON s.id=a.padre_id WHERE a.id=?`,[t.madre_id]); mm = {...resumenCrias(t.madre_id), propio:md.peso_nac, padreM:md.padre}; cache.set(t.madre_id, mm); }
    mm = mm||{};
    return {...t, m_pn:mm.propio, m_padre:mm.padreM, m_n:mm.n, m_prom:mm.pn, m_36:mm.pct36, m_rango:mm.min!=null?`${nf(mm.min)} a ${nf(mm.max)} (${nf(mm.max-mm.min)})`:null, m_cv:mm.cv}; });
}

/* ================= Asistente de carga ================= */
const C = (k, label, tipo, syn, req) => ({k, label, tipo, req:!!req, syn:[label,...syn].map(norm)});
/* Cada planilla reconoce solo los títulos de SU animal: en una de inseminación, "ID toro" es el padre y no la vaca. */
const SYN = { vaca:['idv vaca','id vaca','rp vaca','vaca'], toro:['idv toro','id toro','rp toro','toro'], ternero:['idv ternero','id ternero','id cria','ternero','cria'] };
const cIDE = (l='IDE (caravana electrónica)', de='toro') => C('ide', l, 'ide', ['ide','eid','rfid','caravana electronica','id electronico','electronic id','ide '+de,'eid '+de,'ide animal','eid animal','lid eid','tag']);
const cIDV = (l='IDV', de='toro') => C('idv', l, 'idv', ['idv','vid','id visual','visual id','caravana visual',...SYN[de],'idv animal','id animal','rp','caravana','animal','id']);
const cFecha = (l='Fecha', extra=[], req) => C('fecha', l, 'fecha', ['fecha',...extra,'date','fecha y hora','date time','dia'], req);
const cObs = C('obs','Observaciones','txt',['observaciones','observacion','obs','notas','nota','comentarios','notes','note','comentario']);
const FECHA_OP = {k:'fecha', label:'Fecha del trabajo (si la planilla no la trae)', type:'date'};

const TIPOS = {
  partos:{ nombre:'Partos', modulo:'Partos', desc:'La sesión del bastón. Acá nace la ficha de cada ternero.',
    campos:[ cIDE('IDE del ternero','ternero'), cIDV('IDV del ternero','ternero'), cFecha('Fecha de parto',['fecha parto','fecha nacimiento','fecha nac','nacimiento','birth date','fecha de nac'],true),
      C('sexo','Sexo','sexo',['sex','sexo ternero','sexo cria']), C('peso','Peso al nacer','num',['peso nac','peso nac.','pn','peso nacimiento','peso','weight','birth weight','peso ternero','peso kg']),
      C('madre','Madre (IDV)','idv',['madre','id madre','idv madre','rp madre','madre idv','vaca madre','dam','dam vid','dam id']), C('madre_ide','Madre (IDE)','ide',['ide madre','eid madre','madre ide','madre eid','dam eid']),
      C('rodeo','Rodeo de nacimiento','txt',['rodeo','rodeo nacimiento','rodeo nac','lote','lote nacimiento']), C('dificultad','Dificultad de parto','txt',['dificultad','dificultad parto','distocia','facilidad de parto','tipo de parto','ayuda']), cObs,
      C('muerte','Fecha de muerte','fecha',['fecha muerte','muerte','fecha de muerte ternero','muerto','fecha baja']), C('equipo','Equipo','txt',['campo','equipo de trabajo','unidad','establecimiento']),
      C('padre','Padre (solo planillas viejas)','txt',['padre','nombre padre','sire','padre nombre']), C('padre_idv','ID del padre (solo planillas viejas)','txt',['id padre','idv padre','rp padre','padre idv']) ],
    opciones:[ {k:'equipo', label:'Equipo que la tomó', type:'select', vals:['','Flores Chicas','Santa Clara']},
      {k:'crearMadres', label:'Crear la ficha de las madres que no estén en la base (solo para cargar partos históricos)', type:'check'} ] },
  servicios:{ nombre:'Inseminaciones', modulo:'Vacas', desc:'Una planilla por lote inseminado, con fecha y toro usado. Con esto se asignan los padres.',
    campos:[ cFecha('Fecha de servicio',['fecha servicio','fecha ia','fecha inseminacion','fecha de inseminacion'],true), cIDV('IDV de la vaca','vaca'), cIDE('IDE de la vaca','vaca'),
      C('padre','Padre (nombre)','txt',['nombre padre','padre','padre utilizado','toro utilizado','nombre toro','toro inseminacion','toro']), C('padre_idv','Padre (ID)','txt',['id toro','id padre','idv toro','rp toro','idv padre']),
      C('lote','Lote','txt',['lote','rodeo','grupo']), C('inseminador','Inseminador','txt',['inseminador','operador','tecnico']), C('cc','Condición corporal','num',['condicion corporal','cc','condicion']), cObs ],
    opciones:[FECHA_OP, {k:'lote', label:'Nombre del lote (si la planilla no lo trae)', type:'text'}] },
  natural:{ nombre:'Servicio natural (vaquillonas)', modulo:'Vacas', desc:'Lista de hembras que van a toro, con la fecha de entrada.',
    campos:[ cFecha('Fecha de entrada de toros',['fecha servicio','fecha entrada','inicio servicio'],true), cIDV('IDV de la vaquillona','vaca'), cIDE('IDE de la vaquillona','vaca'),
      C('padre','Toro (si fue uno solo)','txt',['nombre padre','padre','toro','nombre toro']), C('padre_idv','ID del toro','txt',['id toro','id padre','idv toro']), C('lote','Lote','txt',['lote','rodeo','grupo']), cObs ],
    opciones:[FECHA_OP, {k:'lote', label:'Nombre del lote (si la planilla no lo trae)', type:'text'}] },
  embriones:{ nombre:'Trasplante de embriones', modulo:'Vacas', desc:'Receptora, vaca donante, padre donante y fecha de implante.',
    campos:[ cFecha('Fecha de implante',['fecha implante','fecha transferencia','fecha trasplante','fecha servicio'],true), C('idv','IDV de la receptora','idv',['idv','receptora','idv receptora','id receptora','vid','rp','id vaca','vaca']), C('ide','IDE de la receptora','ide',['ide','eid','ide receptora','eid receptora']),
      C('donante','Vaca donante (IDV)','idv',['donante','donante vaca','vaca donante','idv donante','id donante','madre donante'],true), C('padre','Padre donante','txt',['donante padre','padre donante','padre','toro','nombre padre','toro donante']), C('padre_idv','ID del padre donante','txt',['id padre','id toro','idv padre donante']),
      C('lote','Lote','txt',['lote','rodeo']), cObs ],
    opciones:[FECHA_OP, {k:'lote', label:'Nombre del lote (si la planilla no lo trae)', type:'text'}] },
  ecografia:{ nombre:'Ecografía o tacto', modulo:'Vacas', desc:'No se muestra en la ficha de la vaca. Se usa para analizar los toros y los lotes.',
    campos:[ cFecha('Fecha',['fecha ecografia','fecha tacto']), cIDV('IDV de la vaca','vaca'), cIDE('IDE de la vaca','vaca'), C('resultado','Resultado','txt',['resultado','prenez','estado','diagnostico','tacto','ecografia','prenada','preg','pregnancy'],true),
      C('dias','Días de gestación','num',['dias','dias gestacion','dias de prenez','edad gestacional','gestacion']), C('lote','Lote','txt',['lote','rodeo','grupo']), cObs ],
    opciones:[FECHA_OP, {k:'lote', label:'Nombre del lote (si la planilla no lo trae)', type:'text'}] },
  elegidos:{ nombre:'Elegidos para toro', modulo:'Toros', desc:'Lista de los machos que siguen. Alcanza con IDE o IDV.', campos:[cIDE(), cIDV(), cFecha('Fecha'), cObs], opciones:[FECHA_OP] },
  descartes:{ nombre:'Descartes de la evaluación', modulo:'Toros', desc:'Lista de los machos descartados, con su motivo.',
    campos:[cIDE(), cIDV(), C('motivo','Motivo de descarte','txt',['motivo','motivo descarte','causa','descarte','razon'],true), cFecha('Fecha'), cObs], opciones:[FECHA_OP] },
  medicion:{ nombre:'Medición de toros', modulo:'Toros', desc:'Peso, CE, altura y docilidad (1ª medición) o peso, CE y altura (2ª medición).',
    campos:[ cIDE(), cIDV(), cFecha('Fecha',['fecha medicion']), C('peso','Peso','num',['peso','weight','peso kg','kg','live weight','peso vivo']), C('ce','CE','num',['ce','c e','circunferencia escrotal','circ escrotal','ce cm','scrotal']),
      C('altura','Altura','num',['altura','alt','height','altura cm']), C('docilidad','Docilidad','num',['docilidad','doc','temperamento','docility']), cObs,
      C('descarte','Descarte','txt',['descarte','motivo descarte','motivo','descartado','motivo de descarte']) ],
    opciones:[{k:'numero', label:'¿Qué medición es?', type:'select', vals:[['','Elegir…'],['1','1ª medición'],['2','2ª medición'],['3','3ª medición']], req:true}, FECHA_OP] },
  seminal:{ nombre:'Calidad seminal', modulo:'Toros', desc:'Concentración, movilidad y motilidad, con la fecha de extracción.',
    campos:[ cIDE(), cIDV(), cFecha('Fecha de extracción',['fecha extraccion','fecha revision','fecha rev seminal']), C('conc','Concentración','miles',['concentracion','conc','concentracion m ml','concentracion millones']),
      C('mov','Movilidad en masa','num',['movilidad','movilidad masal','movilidad de masa','movilidad en masa','mov','motilidad de masa']), C('mot','Motilidad (%)','num',['motilidad','motilidad %','motilidad individual','mot','de motilidad','de motilidad %']),
      C('ce','CE','num',['ce','c e','circunferencia escrotal']), cObs ], opciones:[FECHA_OP] },
  servicio_toros:{ nombre:'Toros que van a servicio', modulo:'Toros', desc:'Lista de toros que entran a servicio. Alcanza con IDE o IDV.',
    campos:[cIDE(), cIDV(), cFecha('Fecha'), C('lote','Lote','txt',['lote','rodeo','grupo','destino']), cObs], opciones:[FECHA_OP, {k:'lote', label:'Lote o rodeo (si la planilla no lo trae)', type:'text'}] },
  fichas:{ nombre:'Fichas sueltas y toros padres', modulo:'Base', desc:'Para completar caravanas de las vacas activas o cargar toros externos con su nombre y origen.',
    campos:[ cIDV(), cIDE(), C('nombre','Nombre','txt',['nombre','name','nombre toro','nombre padre','padre']), C('origen','Origen','txt',['origen','origen padre','tipo']), C('sexo','Sexo','sexo',['sex']),
      C('fecha_nac','Fecha de nacimiento','fecha',['fecha nac','fecha nac.','nacimiento','fecha nacimiento']), C('peso_nac','Peso al nacer','num',['peso nac','peso nac.','pn']), C('recomendacion','Recomendación','txt',['recomendacion']), cObs ],
    opciones:[{k:'crear', label:'Crear las fichas que no existan', type:'check', def:true}] }
};
const NUM_ORD = n => n===0?'Intermedia':n===1?'1ª':n===2?'2ª':n+'ª';

/* ---- análisis: convierte filas crudas en filas revisadas, sin tocar la base ---- */
class Fila {
  constructor(n, crudo){ this.n=n; this.crudo=crudo; this.d={}; this.msgs=[]; this.sug=[]; this.tag=null; this.repetida=false; }
  err(t){ this.msgs.push({t,n:'error'}); } aviso(t){ this.msgs.push({t,n:'aviso'}); } info(t){ this.msgs.push({t,n:'info'}); }
  sugerir(campo, valor, texto){ if(!this.sug.some(s=>s.campo===campo && s.valor===valor)) this.sug.push({campo,valor,texto}); }
  get nivel(){ return this.msgs.some(m=>m.n==='error')?'error':this.repetida?'repetida':this.msgs.some(m=>m.n==='aviso')?'aviso':'ok'; }
}
function analizar(tipo, crudas, op){
  const T = TIPOS[tipo], ix = indice(), ctx = {tipo, op, ix, vistos:new Map(), vistosIDE:new Map(), padresNuevos:new Map(), partosArch:new Map(), madresNuevas:new Set(), motivos:cfg('motivos').split('|')};
  const fmt = {}; for(const c of T.campos) if(c.tipo==='fecha') fmt[c.k] = formatoFecha(crudas.map(r=>r.datos[c.k]));
  ctx.filas = crudas.map(cr => { const r = new Fila(cr.fila, cr.datos);
    for(const c of T.campos){ const v = cr.datos[c.k]; let x;
      if(c.tipo==='fecha') x = leerFecha(v, fmt[c.k], op.d1904); else if(c.tipo==='ide') x = leerIDE(v); else if(c.tipo==='idv'){ x = leerIDV(v); if(x.esIDE){ const kI = c.k==='madre'?'madre_ide':'ide'; if(!r.d[kI]) r.d[kI]=x.ide; } }
      else if(c.tipo==='sexo') x = leerSexo(v); else if(c.tipo==='num'||c.tipo==='miles'){ x = leerNum(v, c.tipo==='miles'); if(x.txt){ r.aviso(`${c.label}: "${x.txt}" no es un número. Se guarda como observación.`); r.d.obsExtra = (r.d.obsExtra?r.d.obsExtra+'; ':'')+`${c.label}: ${x.txt}`; x={v:null}; } }
      else x = {v:esVacio(v)?null:String(v).trim()};
      if(x.err) r.err(x.err); if(x.v != null || r.d[c.k]===undefined) r.d[c.k] = x.v ?? null; }
    if('fecha' in r.d && !r.d.fecha && op.fecha) r.d.fecha = op.fecha;
    if(r.d.obsExtra) r.d.obs = [r.d.obs, r.d.obsExtra].filter(Boolean).join('; ');
    if(r.d.fecha && r.d.fecha > hoy()) r.err(`La fecha ${verFecha(r.d.fecha)} todavía no llegó`);
    ANALIZAR[tipo](r, ctx); return r; });
  return ctx;
}
/* Ubica un animal por IDE y/o IDV y detecta el cambio de caravana */
function ubicar(r, ctx, o={}){
  const ix = ctx.ix, kI = o.kI||'ide', kV = o.kV||'idv', que = o.que||'el animal', ide = r.d[kI], idv = r.d[kV];
  if(!ide && !idv){ if(!r.msgs.some(m=>m.n==='error')) r.err(`Falta la caravana de ${que}`); return null; }
  let a = idv ? ix.a.get(porIDV(ix, idv, o.sexo)) : null, b = ide ? ix.a.get(ix.ide.get(ide)) : null; const viejo = !b && ide ? ix.a.get(ix.viejo.get(ide)) : null;
  if(idv && !a && !idv.includes('-') && b && b.idv && b.idv.endsWith('-'+idv)) a = b;
  if(a && b && a.id!==b.id){ r.err(`El IDV ${idv} y la caravana ${verIDE(ide)} son de dos animales distintos (la caravana es de ${b.idv||b.nombre||'otro'})`); r.sugerir(kI,null,`Usar el IDV ${idv}`); if(b.idv) r.sugerir(kV,b.idv,`Usar ${b.idv}`); return null; }
  if(a && !b && ide){
    if(viejo && viejo.id===a.id) r.info('Trae una caravana anterior del mismo animal: no se cambia');
    else if(viejo){ r.err(`La caravana ${verIDE(ide)} fue antes de ${viejo.idv}`); r.sugerir(kI,null,`Usar el IDV ${idv}`); return null; }
    else { r.tag = {id:a.id, ide}; if(a.ide) r.aviso(`Cambió la caravana de ${a.idv}: ${verIDE(a.ide)} pasa a ${verIDE(ide)}`); else r.info('Se completa la caravana electrónica'); }
  }
  if(!a && b){ if(idv){ r.err(`La caravana ${verIDE(ide)} es de ${b.idv||'un animal sin IDV'}, pero la planilla dice ${idv}`); if(b.idv) r.sugerir(kV,b.idv,`Usar ${b.idv}`); return null; } a = b; }
  if(!a && viejo && !idv){ a = viejo; r.info(`Caravana anterior de ${viejo.idv}`); }
  if(!a){ r.err(idv ? `${idv} no está en la base` : `La caravana ${verIDE(ide)} no está en la base. Si se la cambiaron, agregá el IDV`); if(idv) for(const s of parecidos(idv, ix, x => !o.sexo || !x.sexo || x.sexo===o.sexo)) r.sugerir(kV,s,`¿Es ${s}?`); return null; }
  if(o.sexo && a.sexo && a.sexo!==o.sexo){ r.err(`${a.idv||a.nombre} está cargado como ${a.sexo==='M'?'macho':'hembra'}`); return null; }
  if(a.baja_fecha && r.d.fecha && r.d.fecha > a.baja_fecha) r.aviso(`${a.idv} figura con baja (${a.baja_motivo}) el ${verFecha(a.baja_fecha)}`);
  return a;
}
function unaVez(r, ctx, clave, que){ if(ctx.vistos.has(clave)){ r.repetida = true; r.info(`${que||'Repetido'}: ya está en la fila ${ctx.vistos.get(clave)}`); return false; } ctx.vistos.set(clave, r.n); return true; }
function anotarPadre(r, ctx, p){ r.padre = p; if(p && p.nuevo && !ctx.padresNuevos.has(p.nuevo)) ctx.padresNuevos.set(p.nuevo, {...p, parecido:parecidoPadre(p.nombre, ctx.ix), filas:0}); if(p && p.nuevo) ctx.padresNuevos.get(p.nuevo).filas++; }
const rango = (r, v, min, max, que) => { if(v!=null && (v<min || v>max)) r.aviso(`${que} ${nf(v)} está fuera de lo normal (${min} a ${max})`); };
function buscarMotivo(txt, ctx){ const n = norm(txt); const m = ctx.motivos.find(x=>norm(x)===n) || ctx.motivos.find(x=>n.length>3 && (norm(x).includes(n) || n.includes(norm(x).split(' ').pop()))) || ctx.motivos.find(x=>n.length>3 && distancia(norm(x),n)<=(n.length<8?1:2)); return m || null; }

const ANALIZAR = {
  partos(r, ctx){ const d = r.d, ix = ctx.ix, op = ctx.op;
    d.equipo = d.equipo || op.equipo || null;
    if(!d.fecha){ if(!r.msgs.some(m=>m.n==='error')) r.err('Falta la fecha de parto'); return; }
    if(d.fecha < '1985'){ r.err(`La fecha ${verFecha(d.fecha)} no puede ser: el bastón tenía mal la fecha`); return; }
    if(d.ide && !d.idv){ d.idv = idvDeIDE(d.ide, d.fecha); r.info(`IDV armado con el año y los últimos 4 números: ${d.idv}`); }
    if(d.idv && /^\d{4}$/.test(d.idv)) d.idv = d.fecha.slice(2,4)+'-'+d.idv;
    const mm = d.idv && d.idv.match(/^(\d{2})-(\d{4})$/);
    if(mm && d.ide && d.ide.slice(-4)!==mm[2]) r.aviso(`El IDV ${d.idv} no coincide con el final de la caravana (${d.ide.slice(-4)})`);
    if(d.idv && ES_IDV.test(d.idv) && d.idv.slice(0,2)!==d.fecha.slice(2,4)) r.aviso(`El IDV ${d.idv} no es del año del parto (${d.fecha.slice(0,4)})`);
    if(!d.idv && !d.ide){ if(d.muerte || /muert|murio|aborto/.test(norm(d.obs))){ r.info('Ternero muerto sin caravana'); if(!d.muerte) d.muerte = d.fecha; } else r.err('El ternero no tiene caravana y no figura muerto'); }
    if(d.muerte && d.muerte < d.fecha) r.err('La fecha de muerte es anterior al parto');
    if(!d.sexo && !r.msgs.some(m=>m.n==='error')) r.aviso('Falta el sexo');
    if(d.peso!=null && (d.peso<10 || d.peso>80)){ r.aviso(`Peso al nacer ${nf(d.peso)} kg: parece un error, se carga vacío`); d.peso = null; } else rango(r, d.peso, 18, 55, 'El peso al nacer');
    // madre
    r.madre = null;
    if(d.madre || d.madre_ide){
      const existe = (d.madre && ix.idv.has(d.madre)) || (d.madre_ide && (ix.ide.has(d.madre_ide) || ix.viejo.has(d.madre_ide)));
      if(!existe && op.crearMadres && d.madre){ if(!ctx.madresNuevas.has(d.madre)) ctx.madresNuevas.add(d.madre); if(!ES_IDV.test(d.madre)) r.aviso(`El IDV de la madre "${d.madre}" tiene un formato raro`); }
      else { const t0 = r.tag; const a = ubicar(r, ctx, {kI:'madre_ide', kV:'madre', que:'la madre', sexo:'H'}); r.tagMadre = r.tag; r.tag = t0; if(a) r.madre = a.id; }
    } else op.crearMadres ? r.aviso('Sin madre: queda sin vincular') : r.err('Falta la madre');
    const kM = r.madre || d.madre;
    // ¿ya está cargado?
    const a = d.idv && ix.a.get(porIDV(ix, d.idv, d.sexo)), b = d.ide && ix.a.get(ix.ide.get(d.ide)), ya = a || b;
    if(a && b && a!==b) r.err(`El IDV ${d.idv} y la caravana son de dos animales distintos`);
    else if(ya && ya.con_parto){ const p = q1('SELECT p.*,a.madre_id,a.baja_fecha FROM parto p JOIN animal a ON a.id=p.cria_id WHERE p.cria_id=?',[ya.id]);
      if(p.fecha===d.fecha && (!r.madre || p.parida_id===r.madre)){ r.existe = ya.id; if(d.muerte && !p.baja_fecha){ r.muerteTardia = true; r.info(`Ya estaba cargado: se agrega la fecha de muerte (${verFecha(d.muerte)})`); } else { r.repetida = true; r.info('Ya estaba cargado'); r.msgs = r.msgs.filter(m=>m.n!=='aviso'); } return; }
      r.err(`${ya.idv} ya existe: nació el ${verFecha(p.fecha)}${a?'. Puede ser otro ternero con los mismos 4 números finales':''}`); }
    else if(ya) r.completar = ya.id;
    for(const [mapa,k,nom] of [[ctx.vistos,d.idv,'IDV'],[ctx.vistosIDE,d.ide,'IDE']]) if(k){ if(mapa.has(k)) r.err(`El ${nom} está repetido en la fila ${mapa.get(k)} de esta planilla`); else mapa.set(k, r.n); }
    // coherencia con otros partos de la vaca
    if(kM){ const prev = [...((r.madre && ix.partos.get(r.madre))||[]), ...(ctx.partosArch.get(kM)||[])];
      const mel = prev.some(p=>p.fecha===d.fecha), cerca = prev.find(p=>{ const x = Math.abs(dias(p.fecha,d.fecha)); return x>0 && x<270; });
      if(!d.idv && !d.ide && r.madre && (ix.partos.get(r.madre)||[]).some(p=>p.fecha===d.fecha && !ix.a.get(p.cria).idv)){ r.repetida = true; r.info('Ya estaba cargado'); return; }
      if(mel){ r.mellizo = true; r.info('Mellizo: la vaca tiene otro parto en la misma fecha'); }
      if(cerca){ const x = Math.abs(dias(cerca.fecha,d.fecha)); r.aviso(`Vaca repetida: tiene otro parto el ${verFecha(cerca.fecha)}, a ${x} ${x===1?'día':'días'} de este. Al cargar se decide con la ecografía; si no alcanza, queda para revisar`); }
      if(!ctx.partosArch.has(kM)) ctx.partosArch.set(kM, []); ctx.partosArch.get(kM).push({fecha:d.fecha});
      const m = r.madre && ix.a.get(r.madre); if(m && m.fecha_nac && dias(m.fecha_nac,d.fecha)<600) r.aviso(`La madre tenía ${Math.round(dias(m.fecha_nac,d.fecha)/30.4)} meses al parir`);
    }
    if(d.padre || d.padre_idv) anotarPadre(r, ctx, buscarPadre(d.padre_idv, d.padre, ix));
  },
  servicios(r, ctx){ const d = r.d; d.lote = d.lote || ctx.op.lote || null; const a = ubicar(r, ctx, {que:'la vaca', sexo:'H'}); if(!d.fecha) r.err('Falta la fecha de servicio'); if(!a || !d.fecha) return; r.id = a.id;
    if(!unaVez(r, ctx, a.id+'|'+d.fecha, 'La vaca')) return;
    anotarPadre(r, ctx, buscarPadre(d.padre_idv, d.padre, ctx.ix)); if(!r.padre) r.aviso('No dice qué toro se usó'); else if(r.padre.sn) r.err('Dice servicio natural: cargala como "Servicio natural"');
    const y = q1("SELECT s.*, coalesce(t.nombre,t.idv) t FROM servicio s LEFT JOIN animal t ON t.id=s.padre_id WHERE vaca_id=? AND fecha=? AND s.tipo='IA'",[a.id,d.fecha]);
    if(y){ if(r.padre && r.padre.id && r.padre.id!==y.padre_id){ r.reemplaza = y.id; r.aviso(`Ya estaba cargada con ${y.t||'otro toro'}: se corrige el toro`); } else if(r.padre && r.padre.nuevo){ r.reemplaza = y.id; r.aviso(`Ya estaba cargada con ${y.t||'otro toro'}: se corrige el toro`); } else { r.repetida = true; r.info('Ya estaba cargada'); } }
    if(a.fecha_nac && dias(a.fecha_nac,d.fecha)<330) r.aviso('La vaca tenía menos de 11 meses'); },
  natural(r, ctx){ const d = r.d; d.lote = d.lote || ctx.op.lote || null; const a = ubicar(r, ctx, {que:'la vaquillona', sexo:'H'}); if(!d.fecha) r.err('Falta la fecha de entrada de toros'); if(!a || !d.fecha) return; r.id = a.id;
    if(!unaVez(r, ctx, a.id+'|'+d.fecha, 'La vaquillona')) return; const p = buscarPadre(d.padre_idv, d.padre, ctx.ix); if(p && !p.sn) anotarPadre(r, ctx, p);
    if(q1("SELECT 1 x FROM servicio WHERE vaca_id=? AND fecha=? AND tipo='NATURAL'",[a.id,d.fecha])){ r.repetida = true; r.info('Ya estaba cargada'); } },
  embriones(r, ctx){ const d = r.d; d.lote = d.lote || ctx.op.lote || null; const a = ubicar(r, ctx, {que:'la receptora', sexo:'H'}); if(!d.fecha) r.err('Falta la fecha de implante');
    const t0 = r.tag; const dn = d.donante ? ubicar(r, ctx, {kI:'_', kV:'donante', que:'la donante', sexo:'H'}) : (r.err('Falta la vaca donante'), null); r.tag = t0; if(!a || !dn || !d.fecha) return; r.id = a.id; r.donante = dn.id;
    if(a.id===dn.id){ r.err('La receptora y la donante son la misma vaca'); return; } if(!unaVez(r, ctx, a.id+'|'+d.fecha, 'La receptora')) return;
    anotarPadre(r, ctx, buscarPadre(d.padre_idv, d.padre, ctx.ix)); if(!r.padre || r.padre.sn) r.err('Falta el padre donante');
    const y = q1("SELECT * FROM servicio WHERE vaca_id=? AND fecha=? AND tipo='EMBRION'",[a.id,d.fecha]); if(y){ if(y.donante_id===dn.id && r.padre && r.padre.id===y.padre_id){ r.repetida = true; r.info('Ya estaba cargada'); } else { r.reemplaza = y.id; r.aviso('Ya estaba cargada con otra donante u otro padre: se corrige'); } } },
  ecografia(r, ctx){ const d = r.d; d.lote = d.lote || ctx.op.lote || null; const a = ubicar(r, ctx, {que:'la vaca', sexo:'H'}); if(!d.fecha) r.err('Falta la fecha'); const n = norm(d.resultado);
    if(!n) r.err('Falta el resultado'); else if(/^(v|vac|no|n|0|open|empty)/.test(n)) r.prenada = 0; else if(/^(p|si|s$|1|2|3|cabeza|cuerpo|cola|ia|insem|repaso|segundo|ret|r ?[12]|pregnant)/.test(n)) r.prenada = 1; else r.err(`No entiendo el resultado "${d.resultado}"`);
    if(!a || !d.fecha) return; r.id = a.id; if(!unaVez(r, ctx, a.id+'|'+d.fecha, 'La vaca')) return; if(q1('SELECT 1 x FROM ecografia WHERE vaca_id=? AND fecha=?',[a.id,d.fecha])){ r.repetida = true; r.info('Ya estaba cargada'); } },
  elegidos(r, ctx){ evaluar(r, ctx, 'ELEGIDO'); },
  descartes(r, ctx){ evaluar(r, ctx, 'DESCARTE'); if(!r.d.motivo) r.err('Falta el motivo de descarte'); else { const m = buscarMotivo(r.d.motivo, ctx); if(m){ if(norm(m)!==norm(r.d.motivo)) r.info(`"${r.d.motivo}" se toma como ${m}`); r.motivo = m; } else { r.err(`"${r.d.motivo}" no está en la lista de motivos`); for(const x of ctx.motivos) r.sugerir('motivo', x, x); } } },
  medicion(r, ctx){ const d = r.d, n = +ctx.op.numero, a = ubicar(r, ctx, {que:'el toro', sexo:'M'}); if(!d.fecha) r.err('Falta la fecha de la medición'); if(!a || !d.fecha) return; r.id = a.id; if(!unaVez(r, ctx, a.id, 'El toro')) return;
    if(d.ce===0){ d.ce=null; r.aviso('CE 0: se carga vacía'); } if(d.peso===0){ d.peso=null; r.aviso('Peso 0: se carga vacío'); } if(d.altura===0){ d.altura=null; r.aviso('Altura 0: se carga vacía'); }
    if(d.altura!=null && d.altura>0.8 && d.altura<2){ d.altura = Math.round(d.altura*1000)/10; r.info('Altura pasada de metros a centímetros'); }
    rango(r,d.peso,120,1200,'El peso'); rango(r,d.ce,15,50,'La CE'); rango(r,d.altura,80,165,'La altura');
    if(d.docilidad!=null && (d.docilidad<1 || d.docilidad>5)) r.err(`Docilidad ${nf(d.docilidad)}: la escala va de 1 a 5`);
    if(d.descarte && !/^(no|n|0|-)$/.test(norm(d.descarte))){ r.descarte = buscarMotivo(d.descarte, ctx) || (/^(si|s|x|1|descarte|descartado)$/.test(norm(d.descarte)) ? null : d.descarte); r.esDescarte = true; r.info('Queda como descarte posterior' + (r.descarte?`: ${r.descarte}`:'')); }
    if([d.peso,d.ce,d.altura,d.docilidad].every(x=>x==null) && !d.obs && !r.esDescarte) r.aviso('Sin datos medidos');
    const ev = q1("SELECT resultado FROM evaluacion WHERE animal_id=? AND etapa='EVALUACION'",[a.id]); if(ev && ev.resultado==='DESCARTE') r.aviso('Figura como descarte en la evaluación'); 
    const y = q1('SELECT * FROM medicion WHERE animal_id=? AND numero=? AND fecha=?',[a.id,n,d.fecha]);
    if(y){ const dif = ['peso','ce','altura','docilidad','obs'].filter(k=>d[k]!=null && d[k]!==y[k]); if(!dif.length && !r.esDescarte){ r.repetida = true; r.info('Ya estaba cargada'); return; } r.reemplaza = y.id; const pisa = dif.filter(k=>y[k]!=null); if(pisa.length) r.aviso('Corrige lo ya cargado: '+pisa.map(k=>`${k} ${nf(y[k])||y[k]} pasa a ${nf(d[k])||d[k]}`).join(', ')); }
    const pr = q1('SELECT * FROM medicion WHERE animal_id=? AND fecha<? ORDER BY fecha DESC LIMIT 1',[a.id,d.fecha]);
    if(pr){ if(d.peso!=null && pr.peso!=null && d.peso<pr.peso-20) r.aviso(`Bajó ${nf(pr.peso-d.peso)} kg desde el ${verFecha(pr.fecha)}`); if(d.ce!=null && pr.ce!=null && d.ce<pr.ce-2) r.aviso(`La CE bajó de ${nf(pr.ce)} a ${nf(d.ce)}`); if(d.altura!=null && pr.altura!=null && d.altura<pr.altura-2) r.aviso(`La altura bajó de ${nf(pr.altura)} a ${nf(d.altura)}`); } },
  seminal(r, ctx){ const d = r.d, a = ubicar(r, ctx, {que:'el toro', sexo:'M'}); if(!d.fecha) r.err('Falta la fecha de extracción: hace falta para calcular la edad'); if(!a || !d.fecha) return; r.id = a.id; if(!unaVez(r, ctx, a.id+'|'+d.fecha, 'El toro')) return;
    if(d.mot!=null && d.mot>0 && d.mot<=1){ d.mot = Math.round(d.mot*100); r.info(`Motilidad tomada como ${d.mot}%`); } if(d.mot!=null && (d.mot<0||d.mot>100)) r.err(`Motilidad ${nf(d.mot)}: tiene que ir de 0 a 100`); rango(r,d.mov,0,5,'La movilidad'); rango(r,d.conc,0,4000,'La concentración');
    if(a.fecha_nac){ const e = dias(a.fecha_nac,d.fecha); if(e<200) r.aviso(`El toro tenía ${e} días`); }
    const y = q1('SELECT * FROM seminal WHERE animal_id=? AND fecha=?',[a.id,d.fecha]); if(y){ const D={concentracion:d.conc,movilidad:d.mov,motilidad:d.mot,ce:d.ce,obs:d.obs}; const dif = Object.keys(D).filter(k=>D[k]!=null && D[k]!==y[k]); if(!dif.length){ r.repetida = true; r.info('Ya estaba cargada'); return; } r.reemplaza = y.id; r.aviso('Ya había una de esa fecha: se corrige'); } },
  servicio_toros(r, ctx){ const d = r.d; d.lote = d.lote || ctx.op.lote || null; const a = ubicar(r, ctx, {que:'el toro', sexo:'M'}); if(!d.fecha) r.err('Falta la fecha de entrada a servicio'); if(!a || !d.fecha) return; r.id = a.id; if(!unaVez(r, ctx, a.id+'|'+d.fecha, 'El toro')) return; if(q1('SELECT 1 x FROM servicio_toro WHERE animal_id=? AND fecha=?',[a.id,d.fecha])){ r.repetida = true; r.info('Ya estaba cargado'); } },
  fichas(r, ctx){ const d = r.d, ix = ctx.ix; if(!d.idv && !d.ide && !d.nombre){ r.err('La fila no tiene IDV, IDE ni nombre'); return; }
    if(!unaVez(r, ctx, d.idv||d.ide||norm(d.nombre), 'El animal')) return; const ex = (d.idv && ix.idv.has(d.idv)) || (d.ide && (ix.ide.has(d.ide)||ix.viejo.has(d.ide)));
    if(ex){ const a = ubicar(r, ctx, {}); if(a) r.id = a.id; } else if(d.nombre && ix.nom.has(norm(d.nombre))) r.id = ix.nom.get(norm(d.nombre));
    else if(ctx.op.crear){ r.nuevo = true; if(d.idv && !ES_IDV.test(d.idv)) r.aviso(`El IDV "${d.idv}" tiene un formato raro`); r.info('Se crea la ficha'); } else r.err('No está en la base');
    if(d.origen){ const o = norm(d.origen); d.origen = /^ext/.test(o)?'Externo':/^prop/.test(o)?'Propio':/^int/.test(o)?'Intermedio':d.origen; } }
};
function evaluar(r, ctx, res){ const d = r.d, a = ubicar(r, ctx, {que:'el ternero', sexo:'M'}); if(!a) return; r.id = a.id; r.res = res; if(!unaVez(r, ctx, a.id, 'El ternero')) return;
  if(a.fecha_nac && !d.fecha) r.info('Sin fecha de evaluación');
  const y = q1("SELECT * FROM evaluacion WHERE animal_id=? AND etapa='EVALUACION'",[a.id]);
  if(y){ if(y.resultado===res && (res==='ELEGIDO' || norm(y.motivo)===norm(buscarMotivo(d.motivo||'',ctx)||''))){ r.repetida = true; r.info('Ya estaba cargado'); } else if(y.resultado===res && !y.motivo){ r.reemplaza = y.id; r.info('Se completa el motivo del descarte'); } else { r.reemplaza = y.id; r.aviso(`Ya figuraba como ${y.resultado==='ELEGIDO'?'elegido':'descarte'+(y.motivo?` (${y.motivo})`:'')}: se cambia`); } } }

/* ---- carga: escribe en la base lo que quedó limpio ---- */
function aplicarCarga(ctx, info){
  const {tipo, op, ix, filas} = ctx, ahoraIx = ix, partosNuevos = [], vacas = new Set(), tot = {cargadas:0, repetidas:0, pendientes:0};
  return transaccion(() => {
    App.imp = null; const imp = ins('importacion', {ts:ahora(), usuario:App.usuario, tipo, archivo:info.archivo, hoja:info.hoja, opciones:JSON.stringify(op), filas:filas.length}); App.imp = imp;
    try {
      const padre = {}; for(const [k,p] of ctx.padresNuevos){ const dec = (info.padres||{})[k] || {accion:p.idv?'propio':'externo'};
        if(dec.accion==='mismo'){ padre[k] = dec.id; if(!ahoraIx.nom.has(k)){ ins('toro_alias',{nombre:k, animal_id:dec.id}); ahoraIx.nom.set(k, dec.id); } }
        else if(p.idv && ahoraIx.idv.has(p.idv)){ padre[k] = ahoraIx.idv.get(p.idv); if(p.nombre && !ahoraIx.nom.has(k)){ ins('toro_alias',{nombre:k, animal_id:padre[k]}); ahoraIx.nom.set(k, padre[k]); } }
        else padre[k] = altaAnimal({nombre:p.nombre, idv:p.idv, tipo:dec.accion==='propio'?'CABANA':'EXTERNO', origen:dec.accion==='propio'?'Propio':'Externo', sexo:'M'}); }
      const idPadre = p => !p ? null : p.sn ? null : p.id || padre[p.nuevo];
      for(const r of filas){ const d = r.d;
        if(r.nivel==='repetida'){ tot.repetidas++; continue; }
        if(r.nivel==='error'){ if(!r.omitir){ ins('pendiente',{tipo, opciones:JSON.stringify(op), fila:r.n, datos:JSON.stringify(r.crudo), problema:r.msgs.filter(m=>m.n==='error').map(m=>m.t).join('. ')}); tot.pendientes++; } continue; }
        if(r.tagMadre) cambiarIDE(r.tagMadre.id, r.tagMadre.ide, 'Cambio de caravana en planilla de '+TIPOS[tipo].nombre, d.fecha);
        if(r.tag) cambiarIDE(r.tag.id, r.tag.ide, 'Cambio de caravana en planilla de '+TIPOS[tipo].nombre, d.fecha);
        switch(tipo){
          case 'partos': {
            if(r.muerteTardia){ upd('animal', r.existe, {baja_fecha:d.muerte, baja_motivo:'Muerte'}); const a = ahoraIx.a.get(r.existe); a.baja_fecha = d.muerte; a.baja_motivo = 'Muerte'; break; }
            let m = r.madre; if(!m && d.madre) m = porIDV(ahoraIx, d.madre, 'H') || altaAnimal({idv:d.madre, ide:d.madre_ide && !ahoraIx.ide.has(d.madre_ide)?d.madre_ide:null, sexo:'H', fecha_nac:null});
            const conArch = !!r.padre, base = {sexo:d.sexo, fecha_nac:d.fecha, peso_nac:d.peso, madre_id:m, padre_id:idPadre(r.padre), padre_sn:conArch?(r.padre.sn?1:0):1};
            if(d.muerte){ base.baja_fecha = d.muerte; base.baja_motivo = 'Muerte'; }
            let id = r.completar || (d.idv && porIDV(ahoraIx, d.idv, d.sexo));
            if(id){ upd('animal', id, {...base, ...(d.ide?{}:{} )}); if(d.ide) cambiarIDE(id, d.ide, 'Planilla de partos', d.fecha); Object.assign(ahoraIx.a.get(id), {sexo:d.sexo, fecha_nac:d.fecha, baja_fecha:base.baja_fecha||null}); }
            else id = altaAnimal({idv:d.idv, ide:d.ide, ...base});
            ahoraIx.a.get(id).con_parto = 1; if(m) sumarParto(ahoraIx, m, d.fecha, id);
            const pid = ins('parto', {cria_id:id, parida_id:m, fecha:d.fecha, equipo:d.equipo, rodeo:d.rodeo, dificultad:d.dificultad, obs:d.obs, padre_regla:conArch?'ARCHIVO':null}); if(!conArch) partosNuevos.push(pid); break; }
          case 'servicios': case 'natural': case 'embriones': { const o = {vaca_id:r.id, fecha:d.fecha, tipo:{servicios:'IA',natural:'NATURAL',embriones:'EMBRION'}[tipo], padre_id:idPadre(r.padre), donante_id:r.donante||null, lote:d.lote, inseminador:d.inseminador, cc:d.cc, obs:d.obs};
            if(r.reemplaza) upd('servicio', r.reemplaza, Object.fromEntries(Object.entries(o).filter(([,v])=>v!=null))); else ins('servicio', o); vacas.add(r.id); break; }
          case 'ecografia': ins('ecografia', {vaca_id:r.id, fecha:d.fecha, prenada:r.prenada, dias:d.dias, detalle:d.resultado, lote:d.lote, obs:d.obs}); break;
          case 'elegidos': case 'descartes': { const o = {animal_id:r.id, etapa:'EVALUACION', resultado:r.res, motivo:r.motivo||null, fecha:d.fecha, obs:d.obs}; r.reemplaza ? upd('evaluacion', r.reemplaza, o) : ins('evaluacion', o); break; }
          case 'medicion': { const n = +op.numero, o = {animal_id:r.id, numero:n, fecha:d.fecha, peso:d.peso, ce:d.ce, altura:d.altura, docilidad:d.docilidad, obs:d.obs};
            r.reemplaza ? upd('medicion', r.reemplaza, Object.fromEntries(Object.entries(o).filter(([,v])=>v!=null))) : ins('medicion', o);
            if(r.esDescarte){ const et = NUM_ORD(n)+' medición', y = q1('SELECT id FROM evaluacion WHERE animal_id=? AND etapa=?',[r.id,et]), e = {animal_id:r.id, etapa:et, resultado:'DESCARTE', motivo:r.descarte, fecha:d.fecha, obs:d.obs}; y ? upd('evaluacion', y.id, e) : ins('evaluacion', e); } break; }
          case 'seminal': { const o = {animal_id:r.id, fecha:d.fecha, concentracion:d.conc, movilidad:d.mov, motilidad:d.mot, ce:d.ce, obs:d.obs}; r.reemplaza ? upd('seminal', r.reemplaza, Object.fromEntries(Object.entries(o).filter(([,v])=>v!=null))) : ins('seminal', o); break; }
          case 'servicio_toros': ins('servicio_toro', {animal_id:r.id, fecha:d.fecha, lote:d.lote, obs:d.obs}); break;
          case 'fichas': { const o = {nombre:d.nombre, origen:d.origen, sexo:d.sexo, fecha_nac:d.fecha_nac, peso_nac:d.peso_nac, recomendacion:d.recomendacion, obs:d.obs};
            if(r.nuevo) altaAnimal({...o, idv:d.idv, ide:d.ide, tipo:d.origen==='Externo'?'EXTERNO':'CABANA', sexo:d.sexo||(d.origen?'M':null)});
            else { upd('animal', r.id, Object.fromEntries(Object.entries(o).filter(([,v])=>v!=null))); if(d.nombre) ahoraIx.nom.set(norm(d.nombre), r.id); } break; }
        }
        tot.cargadas++;
      }
      for(const p of partosNuevos) asignarPadre(p);
      if(vacas.size){ // una planilla de servicio que llega después corrige los partos ya cargados
        for(const v of vacas) for(const p of q("SELECT id FROM parto WHERE parida_id=? AND coalesce(padre_regla,'') NOT IN('ARCHIVO','MANUAL')",[v])) asignarPadre(p.id); }
      const conDobles = tipo==='partos' ? q('SELECT DISTINCT parida_id v FROM parto WHERE importacion_id=? AND parida_id IS NOT NULL',[imp]).map(r=>r.v) : tipo==='ecografia' ? [...new Set(filas.filter(r=>r.id).map(r=>r.id))] : [...vacas]; if(conDobles.length) tot.dobles = resolverDobles(conDobles);
      for(const pid of info.pendientesPrevios||[]) upd('pendiente', pid, {estado:'RESUELTO'});
      App.db.run('UPDATE importacion SET cargadas=?,repetidas=?,pendientes=? WHERE id=?',[tot.cargadas,tot.repetidas,tot.pendientes,imp]);
    } finally { App.imp = null; }
    App.ix = null; return {...tot, id:imp};
  });
}

/* ================= Pantallas ================= */
const $ = (s, e=document) => e.querySelector(s), $$ = (s, e=document) => [...e.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const FORMATOS = {}; // se arman una sola vez: crearlos en cada número es muy lento
const nf = (v, d=1) => v==null||v==='' ? '' : typeof v==='number' ? (FORMATOS[d] || (FORMATOS[d] = new Intl.NumberFormat('es-AR',{maximumFractionDigits:d}))).format(v) : String(v);
const pct = v => v==null ? '' : nf(v,0)+'%';
const verFecha = f => f ? f.slice(8,10)+'/'+f.slice(5,7)+'/'+f.slice(0,4) : '';
const edad = (n, h) => { if(!n) return ''; const m = dias(n, h||hoy())/30.44; return m<24 ? nf(m,1)+' meses' : nf(m/12,1)+' años'; };
const tag = (idv, id, vacio) => idv ? `<a class="carav" href="#/ficha/${id}">${esc(idv)}</a>` : id ? `<a href="#/ficha/${id}">${vacio||'sin caravana'}</a>` : '';
/* acciones que modifican la base: no aparecen cuando el equipo está solo para mirar */
const ESCRIBE = new Set(['cargarTipo','editar','baja','anularBaja','nuevoParto','revisarPend','descartarPend','deshacer','guardarAjustes','confirmar','volverInicial','volverCopia','volverVersion','guardarEd','guardarBaja','guardarParto','analizar']);
const btn = (t, acc, o={}) => ESCRIBE.has(acc) && soloMira() ? '' : `<button type="button" class="btn ${o.c||''}" data-a="${acc}" ${o.d||''} ${o.off?'disabled':''}>${t}</button>`;
const S = {}; // estado de cada pantalla
let revCache = {};
function cambio(){ if(soloMira()) return Promise.reject(new Error('Este equipo está solo para mirar.')); revCache = {}; App.ix = null; return guardar().then(pintarEstado); }
const memo = (k, fn) => revCache[k] || (revCache[k] = fn());

/* ---- tablas ---- */
const Listas = {};
function lista(id, columnas, filas, o={}){
  const st = Listas[id] = {...(Listas[id]||{pag:0, ord:o.ord||null, desc:!!o.desc}), columnas, filas, o};
  if(st.n !== filas.length){ st.n = filas.length; st.pag = st.vistos = 0; } return `<div class="lista" id="L-${id}">${pintarLista(id)}</div>`;
}
function ordenar(st){ let f = st.filas;
  if(st.ord){ const c = st.columnas.find(c=>c.k===st.ord); if(c){ const g = c.o||(r=>r[c.k]); f = [...f].sort((a,b)=>{ const x=g(a), y=g(b); if(x==null||x==='') return 1; if(y==null||y==='') return -1; return (typeof x==='number'&&typeof y==='number'?x-y:String(x).localeCompare(String(y),'es',{numeric:true}))*(st.desc?-1:1); }); } }
  return f; }
function pintarLista(id){
  const st = Listas[id], por = 100;
  if(!st.filas.length) return `<p class="vacio">${st.o.vacio||'No hay datos para mostrar.'}</p>`;
  if(esApp() && FILA[id]) return pintarFilas(id);
  const f = ordenar(st);
  const pags = Math.ceil(f.length/por); st.pag = Math.min(st.pag, pags-1); const vis = f.slice(st.pag*por, (st.pag+1)*por);
  const grupos = st.columnas.some(c=>c.g) ? `<tr class="grupos">${st.columnas.reduce((a,c)=>{ const u=a[a.length-1]; if(u&&u.g===(c.g||'')) u.n++; else a.push({g:c.g||'',n:1}); return a; },[]).map(x=>`<th colspan="${x.n}" class="${x.g?'cg':''}">${esc(x.g)}</th>`).join('')}</tr>` : '';
  return `<div class="desliza"><table><thead>${grupos}<tr>${st.columnas.map(c=>`<th class="${c.num?'n':''}" ${c.ay?`title="${esc(c.ay)}"`:''}><button type="button" data-a="ordenar" data-l="${id}" data-k="${c.k}">${esc(c.t)}${st.ord===c.k?(st.desc?' ▾':' ▴'):''}</button></th>`).join('')}</tr></thead>
  <tbody>${vis.map(r=>`<tr>${st.columnas.map(c=>{ const v = c.f ? c.f(r) : c.num ? nf(r[c.k], c.dec??1) : esc(r[c.k]); return `<td class="${c.num?'n':''} ${c.c||''}">${v??''}</td>`; }).join('')}</tr>`).join('')}</tbody></table></div>
  <div class="pie-lista"><span>${nf(f.length)} ${f.length===1?'fila':'filas'}</span>${pags>1?`<span>${btn('Anterior','pagina',{d:`data-l="${id}" data-p="-1"`,off:!st.pag,c:'chico'})} Página ${st.pag+1} de ${pags} ${btn('Siguiente','pagina',{d:`data-l="${id}" data-p="1"`,off:st.pag>=pags-1,c:'chico'})}</span>`:''}${st.o.excel?btn('Bajar a Excel','excel',{d:`data-l="${id}"`,c:'chico'}):''}</div>`;
}
function hojaExcel(columnas, filas){
  const cab = columnas.map(c=>c.x===undefined&&c.g?`${c.t}`:c.t), datos = filas.map(r=>columnas.map(c=>{ const v = c.x ? c.x(r) : c.o ? c.o(r) : r[c.k]; return v==null ? null : c.fecha && v ? verFecha(v) : typeof v==='number' ? Math.round(v*100)/100 : v; }));
  const aoa = columnas.some(c=>c.g) ? [columnas.map((c,i)=>i&&columnas[i-1].g===c.g?null:c.g||null), cab, ...datos] : [cab, ...datos];
  const ws = XLSX.utils.aoa_to_sheet(aoa); ws['!cols'] = columnas.map((c,i)=>({wch:Math.min(34, Math.max(String(c.t).length, ...datos.slice(0,200).map(d=>String(d[i]??'').length))+2)})); return ws;
}
function bajarExcel(nombre, hojas){ const wb = XLSX.utils.book_new(); for(const [n,ws] of hojas) XLSX.utils.book_append_sheet(wb, ws, n.slice(0,31)); descargar(nombre+'.xlsx', XLSX.write(wb,{bookType:'xlsx',type:'array'}), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'); }

const FI = { // columnas de uso común
  idv:(t='IDV',k='idv',i='id') => ({k, t, f:r=>tag(r[k],r[i])}), ide:{k:'ide', t:'IDE', f:r=>`<span class="ide">${verIDE(r.ide)}</span>`, x:r=>verIDE(r.ide)},
  fecha:(t,k) => ({k, t, f:r=>verFecha(r[k]), fecha:true}), madre:{k:'madre', t:'Madre', f:r=>tag(r.madre,r.madre_id)},
  padre:{k:'padre', t:'Padre', f:r=>r.padre_id?`<a href="#/ficha/${r.padre_id}">${esc(r.padre)}</a>`:esc(r.padre)}
};
const anios = () => memo('anios', () => q("SELECT DISTINCT substr(fecha,1,4) a FROM parto ORDER BY 1 DESC").map(r=>r.a));
function selAnio(p, todas=true){ return `<label class="filtro">Camada <select data-f="${p}.anio">${todas?`<option value="">Todas</option>`:''}${anios().map(a=>`<option ${S[p].anio===a?'selected':''}>${a}</option>`).join('')}</select></label>`; }
const selF = (p, k, t, ops) => `<label class="filtro">${t} <select data-f="${p}.${k}">${ops.map(o=>Array.isArray(o)?o:[o,o]).map(([v,x])=>`<option value="${esc(v)}" ${String(S[p][k]??'')===v?'selected':''}>${esc(x)}</option>`).join('')}</select></label>`;
const buscF = p => `<label class="filtro">Buscar <input type="search" data-f="${p}.txt" value="${esc(S[p].txt||'')}" placeholder="IDV, padre, rodeo" ${esApp()?`inputmode="${Teclado.modo}"`:''}>${esApp()?Teclado.boton():''}</label>`;
const coincide = (r, t, ks) => { const n = norm(t), num = /^[\d\s-]{3,}$/.test(t||'') ? t.replace(/\D/g,'') : ''; return !n || ks.some(k => norm(r[k]).includes(n) || (num.length>2 && (k==='idv'||k==='madre') && String(r[k]||'').replace(/\D/g,'').includes(num))); };
const cab = (t, sub, acc='') => `<header class="cab"><div><h1>${t}</h1>${sub?`<p>${sub}</p>`:''}</div><div class="acc">${acc}</div></header>`;
const dato = (t, v, c='') => `<div class="dato ${c}"><dt>${t}</dt><dd>${v===''||v==null?'<span class="nada">sin dato</span>':v}</dd></div>`;
const pestanas = (p, xs) => `<nav class="pest">${xs.map(([k,t])=>`<a href="#/${p}/${k}" class="${S.sub===k?'on':''}">${esApp()?t.replace(' y tactos','').replace('Planilla de venta','Venta'):t}</a>`).join('')}</nav>`;

const P = {}; // páginas
const camadaDe = an => an && q1(`SELECT count(*) n, sum(a.sexo='M') m, sum(a.sexo='H') h, avg(a.peso_nac) pn, sum(a.baja_motivo='Muerte') mu, sum(p.es_embrion) em FROM parto p JOIN animal a ON a.id=p.cria_id WHERE substr(p.fecha,1,4)=?`,[an]);
function avisosInicio(){ return (Nube.on?cajaNube():'') + (App.cortado?`<div class="aviso-caja mal"><b>Puede faltar el último cambio del ${esc(App.cortado.slice(8,10)+'/'+App.cortado.slice(5,7)+' a las '+App.cortado.slice(11,16))}.</b><p>El programa se cerró justo mientras lo guardaba. Revisá si está; si falta, cargalo de nuevo. Lo anterior está completo.</p>${btn('Ya lo revisé','vistoCorte',{c:'chico'})}</div>`:'') + (App.corregido && App.corregido.length ? `<div class="aviso-caja"><b>${esc(App.avisoT||'Correcciones aplicadas a tu base')}</b><ul class="linea">${App.corregido.map(x=>`<li>${esc(x)}</li>`).join('')}</ul>${btn('Entendido','vistoCorr',{c:'chico'})}</div>` : ''); }
P.inicio = () => {
  const n = val('SELECT count(*) FROM animal'), pend = val("SELECT count(*) FROM pendiente WHERE estado='ABIERTO'");
  if(!n && Nube.on) return Nube.rol==='admin' && !soloMira() ? cab('Falta subir la base de la cabaña','Es una sola vez. Después queda en la nube y la bajan solos los demás equipos.')+cajaNube()+`<ol class="pasos"><li>Abrí el programa que tenés en la PC, entrá a <b>Copias y seguridad</b> y tocá <b>Bajar una copia de la base</b>.</li><li>Elegí acá ese archivo. ${btnSubirBase()}</li></ol>` : Nube.error ? cab('Falta un paso para empezar', esc(Nube.error)+'.')+`<p>${/migraci/.test(Nube.error)?'En Supabase, entrá a <b>SQL Editor</b>, pegá el archivo <b>migracion_06_cabana.sql</b> y tocá <b>Run</b>. Después volvé acá.':'Si sigue igual, avisame qué dice este mensaje.'}</p>${btn('Probar de nuevo','actualizar',{c:'pri'})}` : !Nube.intento && navigator.onLine ? '<p class="vacio">Buscando los datos en la nube…</p>' : cab('Todavía no hay datos','La base se sube una sola vez desde la computadora, con el usuario de Alberto. Después aparece sola acá.');
  if(!n) return cab('Empecemos por cargar tus planillas','La base está vacía. Este es el orden que más conviene, porque cada paso usa lo anterior.') + `
    <ol class="pasos"><li><b>Partos históricos.</b> Tu archivo de todos los partos, con madre y padre. Crea las fichas y los vínculos. ${btn('Cargar partos históricos','cargarTipo',{d:'data-t="partos" data-hist="1"',c:'pri'})}</li>
    <li><b>Caravanas de las vacas activas y toros padres.</b> Completa los IDE actuales y los nombres de los toros. ${btn('Cargar fichas','cargarTipo',{d:'data-t="fichas"'})}</li>
    <li><b>Planillas de servicio y de embriones.</b> Con esto se asignan los padres de los partos nuevos. ${btn('Cargar inseminaciones','cargarTipo',{d:'data-t="servicios"'})}</li>
    <li><b>Toros.</b> Elegidos, descartes, mediciones y calidad seminal. ${btn('Ver todas las planillas','ir',{d:'data-h="#/cargar"'})}</li></ol>
    <p class="nota">¿Querés recorrerlo antes? ${btn('Abrir con datos inventados','demo')} No se guarda nada y tu base no se toca. Si ya tenés una copia, la podés <a href="#/copias">restaurar</a>.</p>`;
  const an = anios()[0], c = camadaDe(an);
  const reg = an ? q(`SELECT coalesce(padre_regla,'') r, count(*) n FROM parto WHERE substr(fecha,1,4)=? GROUP BY 1 ORDER BY 2 DESC`,[an]) : [], eq = an ? q(`SELECT coalesce(equipo,'Sin equipo') e, count(*) n FROM parto WHERE substr(fecha,1,4)=? GROUP BY 1 ORDER BY 2 DESC`,[an]) : [];
  const al = an ? val(`SELECT count(*) FROM parto WHERE alerta IS NOT NULL AND substr(fecha,1,4)=?`,[an]) : 0;
  return cab(an?`Camada ${an}`:'Rodeo','', soloMira()?'':btn('Cargar una planilla','ir',{d:'data-h="#/cargar"',c:'pri'})) + avisosInicio() + (c?`<dl class="datos grandes">${dato('Terneros',nf(c.n))}${dato('Machos',nf(c.m))}${dato('Hembras',nf(c.h))}${dato('Peso al nacer',nf(c.pn)+' kg')}${dato('Muertos',`${nf(c.mu)} (${pct(100*c.mu/c.n)})`)}${c.em?dato('Por embrión',nf(c.em)):''}</dl>`:'') + `
   <div class="dos"><section><h2>Para revisar</h2><ul class="tareas">
     ${soloMira()?'':`<li>${pend?`<a href="#/pendientes"><b>${nf(pend)}</b> filas quedaron pendientes de una carga</a>`:'No hay filas pendientes'}</li>`}
     ${doblesHoy(an)?`<li><a href="#/dobles"><b>${nf(doblesHoy(an))}</b> ${doblesHoy(an)===1?'vaca figura':'vacas figuran'} con dos partos</a></li>`:''}
     <li>${al?`<a href="#/partos/alertas"><b>${nf(al)}</b> partos con el padre dudoso o sin planilla de servicio</a>`:'No hay partos con el padre dudoso'}</li>
     <li>${App.demo?'Estás viendo datos inventados':estadoCopia().html}</li></ul></section>
   <section><h2>Padres y equipos</h2><table class="mini"><tbody>${reg.map(r=>`<tr><td>${REGLA[r.r]||'Sin asignar'}</td><td class="n">${nf(r.n)}</td></tr>`).join('')}</tbody></table><table class="mini"><tbody>${eq.map(r=>`<tr><td>${esc(r.e)}</td><td class="n">${nf(r.n)}</td></tr>`).join('')}</tbody></table></section></div>
   <section><h2>Últimas cargas</h2>${tablaCargas(6)}</section>`;
};

/* ---- Partos ---- */
P.partos = sub => {
  S.partos = S.partos || {anio:anios()[0]||'', regla:'', equipo:'', txt:''}; if(sub==='alertas'){ S.partos.regla = 'ALERTA'; history.replaceState(history.state,'','#/partos'); }
  const f = S.partos, filas = q(`SELECT p.id pid,a.id,a.idv,a.ide,a.sexo,a.peso_nac,a.baja_fecha,a.baja_motivo,a.madre_id,a.padre_id,m.idv madre,coalesce(s.nombre,s.idv,CASE WHEN a.padre_sn=1 THEN 'Servicio natural' END) padre,p.fecha,p.equipo,p.rodeo,p.dificultad,p.obs,p.padre_regla,p.dias_gestacion,p.alerta,p.es_embrion,p.receptora_id,p.color,a.padre_sn,rc.idv receptora
    FROM parto p JOIN animal a ON a.id=p.cria_id LEFT JOIN animal m ON m.id=a.madre_id LEFT JOIN animal s ON s.id=a.padre_id LEFT JOIN animal rc ON rc.id=p.receptora_id ${f.anio?`WHERE substr(p.fecha,1,4)='${+f.anio}'`:''} ORDER BY p.fecha DESC, p.id DESC`)
    .filter(r => (!f.regla || (f.regla==='ALERTA'?r.alerta:r.padre_regla===f.regla)) && (!f.equipo || r.equipo===f.equipo) && coincide(r,f.txt,['idv','madre','padre','rodeo','obs','receptora']));
  const pn = prom(filas.map(r=>r.peso_nac).filter(x=>x!=null));
  return cab('Partos','Cada parto crea la ficha del ternero y la vincula con su madre y su padre.', btn('Agregar un parto','nuevoParto')+btn('Cargar planilla de partos','cargarTipo',{d:'data-t="partos"',c:'pri'})) +
   `<div class="filtros">${selAnio('partos')}${selF('partos','equipo','Equipo',[['','Todos'],'Flores Chicas','Santa Clara'])}${selF('partos','regla','Padre asignado por',[['','Todos'],['ALERTA','Con alerta'],...Object.entries(REGLA)])}${buscF('partos')}</div>
   <p class="resumen">${nf(filas.length)} partos, ${nf(filas.filter(r=>r.sexo==='M').length)} machos y ${nf(filas.filter(r=>r.sexo==='H').length)} hembras. Peso al nacer promedio ${pn==null?'sin dato':nf(pn)+' kg'}. Muertos: ${nf(filas.filter(r=>r.baja_motivo==='Muerte').length)}.</p>` +
   lista('partos',[{...FI.idv('Ternero'),f:r=>tag(r.idv,r.id,'sin caravana')},FI.fecha('Fecha','fecha'),{k:'sexo',t:'Sexo',f:r=>r.sexo==='M'?'Macho':r.sexo==='H'?'Hembra':''},{k:'peso_nac',t:'Peso',num:1},{...FI.madre,f:r=>tag(r.madre,r.madre_id)+(r.es_embrion?` <span class="chapa emb" title="La gestó ${esc(r.receptora)}">embrión</span>`:'')},FI.padre,
    {k:'padre_regla',t:'Cómo se asignó',f:r=>(r.alerta?`<span class="alerta" title="${esc(r.alerta)}">${esc(reglaTxt(r))}</span>`:esc(reglaTxt(r))),x:reglaTxt},{k:'dias_gestacion',t:'Días',num:1,dec:0},{k:'receptora',t:'Receptora',f:r=>tag(r.receptora,r.receptora_id)},{k:'equipo',t:'Equipo'},{k:'rodeo',t:'Rodeo'},{k:'dificultad',t:'Dificultad'},{k:'obs',t:'Observaciones',c:'txt'},{k:'baja_fecha',t:'Muerte',f:r=>r.baja_motivo==='Muerte'?verFecha(r.baja_fecha):'',x:r=>r.baja_motivo==='Muerte'?verFecha(r.baja_fecha):null},{k:'alerta',t:'Alerta',c:'txt'}], filas, {excel:'Partos'+(f.anio?' '+f.anio:''), vacio:'No hay partos con esos filtros.'});
};

/* ---- Vacas ---- */
/* Resumen de crías de todas las vacas. Las sumas las hace la base, en una sola consulta: da lo mismo que calcCrias y tarda mucho menos en un teléfono. */
function tablaVacas(){ return memo('vacas', () => {
  const filas = (sql, p) => { const r = App.db.exec(sql, p); return r.length ? r[0].values : []; };
  const g = new Map(filas(`SELECT a.madre_id, sum(coalesce(p.es_embrion,0)=0), sum(coalesce(p.es_embrion,0)<>0), avg(CASE WHEN coalesce(p.es_embrion,0)=0 THEN a.peso_nac END), sum(CASE WHEN coalesce(p.es_embrion,0)=0 THEN a.peso_nac*a.peso_nac END), sum(coalesce(p.es_embrion,0)=0 AND a.peso_nac IS NOT NULL), sum(coalesce(p.es_embrion,0)=0 AND a.peso_nac>?1),
      min(CASE WHEN coalesce(p.es_embrion,0)=0 THEN a.peso_nac END), max(CASE WHEN coalesce(p.es_embrion,0)=0 THEN a.peso_nac END), sum(a.sexo='M' AND coalesce(e.resultado,'')<>''), sum(a.sexo='M' AND e.resultado='ELEGIDO'), sum(EXISTS(SELECT 1 FROM parto x WHERE x.parida_id=a.id)), sum(a.sexo='H'), sum(a.sexo='M')
    FROM animal a JOIN parto p ON p.cria_id=a.id LEFT JOIN evaluacion e ON e.animal_id=a.id AND e.etapa='EVALUACION' WHERE a.madre_id IS NOT NULL GROUP BY a.madre_id`, [+cfg('pn_alto')]).map(r => { const [id,n,nEmb,pn,s2,np,altos,min,max,evaluados,elegidos,hijasMadre,hembras,machos] = r;
      return [id, {n, nEmb, pn, pct36:np?100*altos/np:null, min, max, cv:np>1?100*Math.sqrt(Math.max(0,(s2-np*pn*pn)/(np-1)))/pn:null, evaluados:evaluados||0, elegidos:elegidos||0, hijasMadre, hembras:hembras||0, machos:machos||0}]; }));
  const SIN = {n:0,nEmb:0,pn:null,pct36:null,min:null,max:null,cv:null,evaluados:0,elegidos:0,hijasMadre:0,hembras:0,machos:0};
  const ult = new Map(filas('SELECT parida_id, max(fecha) FROM parto WHERE parida_id IS NOT NULL GROUP BY 1')), serv = new Map(filas('SELECT vaca_id, max(fecha) FROM servicio GROUP BY 1')), lim = sumarDias(hoy(),-400);
  return filas(`SELECT a.id,a.idv,a.ide,a.fecha_nac,a.peso_nac,a.padre_id,a.baja_fecha,a.baja_motivo,coalesce(s.nombre,s.idv,CASE WHEN a.padre_sn=1 AND a.fecha_nac IS NOT NULL THEN 'Servicio natural' END) FROM animal a LEFT JOIN animal s ON s.id=a.padre_id WHERE a.sexo='H' AND a.idv IS NOT NULL`)
   .map(([id,idv,ide,fecha_nac,peso_nac,padre_id,baja_fecha,baja_motivo,padre]) => { const k = g.get(id)||SIN, u = ult.get(id)||null, sv = serv.get(id)||null;
     return {id,idv,ide,fecha_nac,peso_nac,padre_id,baja_fecha,baja_motivo,padre, ...k, pario:!!u||k!==SIN, ultimo:u, activa:!baja_fecha && (!!ide || (u||'')>=lim || (sv||'')>=lim), servicio:sv, get rango(){ return k.min!=null?`${nf(k.min)} a ${nf(k.max)} (${nf(k.max-k.min)})`:''; }, eleg:k.evaluados?`${k.elegidos} de ${k.evaluados}`:'', pctE:k.evaluados?k.elegidos/k.evaluados:null}; }); }); }
P.vacas = sub => { S.sub = sub = sub||'rodeo'; const cb = cab('Vacas','', btn('Cargar inseminaciones','cargarTipo',{d:'data-t="servicios"'})+btn('Cargar embriones','cargarTipo',{d:'data-t="embriones"'})+btn('Cargar ecografía','cargarTipo',{d:'data-t="ecografia"'})) + pestanas('vacas',[['rodeo','Rodeo'],['servicios','Servicios'],['ecografias','Ecografías y tactos']]);
  if(sub==='servicios') return cb + paginaServicios(); if(sub==='ecografias') return cb + paginaEcos();
  S.vacas = S.vacas || {ver:'activas', txt:''}; const f = S.vacas, h1 = sumarDias(hoy(),-300);
  const filas = tablaVacas().filter(v => (f.ver==='activas'?v.pario&&v.activa:f.ver==='vaquillonas'?!v.pario&&v.activa&&v.fecha_nac&&v.fecha_nac<h1:f.ver==='todas'?v.pario:v.pario&&!v.activa) && coincide(v,f.txt,['idv','ide','padre']));
  return cb + `<div class="filtros">${selF('vacas','ver','Mostrar',[['activas','Vacas activas'],['vaquillonas','Vaquillonas sin parto'],['salidas','Vacas que salieron'],['todas','Todas las que parieron']])}${buscF('vacas')}</div><p class="resumen">${nf(filas.length)} ${filas.length===1?'vaca':'vacas'}.<span class="expl"> Se toma como activa a la que no tiene baja y tiene caravana electrónica, o parió o se inseminó en los últimos 13 meses.</span></p>` +
   lista('vacas',[FI.idv(),FI.ide,FI.fecha('Nacimiento','fecha_nac'),FI.padre,{k:'peso_nac',t:'Peso al nacer',num:1},{k:'n',t:'Crías',num:1,g:'Sus crías'},{k:'nEmb',t:'Por embrión',num:1,g:'Sus crías',f:r=>r.nEmb||''},{k:'pn',t:'Peso promedio',num:1,g:'Sus crías'},{k:'pct36',t:`Más de ${cfg('pn_alto')} kg`,num:1,g:'Sus crías',f:r=>pct(r.pct36)},{k:'rango',t:'Rango',g:'Sus crías'},{k:'cv',t:'CV',num:1,g:'Sus crías',f:r=>r.cv==null?'':nf(r.cv)+'%'},{k:'eleg',t:'Elegidos toro',g:'Sus crías',o:r=>r.pctE,x:r=>r.eleg},{k:'hijasMadre',t:'Hijas de reposición',num:1,g:'Sus crías'},FI.fecha('Último parto','ultimo'),FI.fecha('Último servicio','servicio')], filas, {excel:'Vacas', ord:'idv', vacio:'No hay vacas con esos filtros.'});
};
function paginaServicios(){
  const f = q(`SELECT s.fecha,${PARICION} paren,s.tipo,coalesce(s.lote,'Sin lote') lote,count(*) n,group_concat(DISTINCT coalesce(t.nombre,t.idv)) toros,
    sum(${esHijoDe()}) hijos, sum(EXISTS(SELECT 1 FROM parto p WHERE p.parida_id=s.vaca_id AND p.fecha>s.fecha AND julianday(p.fecha)-julianday(s.fecha)<400)) partos
    FROM servicio s LEFT JOIN animal t ON t.id=s.padre_id GROUP BY 1,3,4 ORDER BY 1 DESC`);
  return `<p class="resumen">Cada renglón es una planilla: un lote en una fecha. Los partos se completan solos cuando los cargás.</p>` + lista('serv',[FI.fecha('Fecha','fecha'),{k:'paren',t:'Paren en'},{k:'tipo',t:'Tipo',f:r=>({IA:'Inseminación',NATURAL:'Servicio natural',EMBRION:'Embriones'})[r.tipo],x:r=>r.tipo},{k:'lote',t:'Lote'},{k:'n',t:'Vacas',num:1},{k:'toros',t:'Padres usados',c:'txt',f:r=>esc((r.toros||'').replace(/,/g,', '))},{k:'partos',t:'Ya parieron',num:1},{k:'hijos',t:'Hijos del servicio',num:1,f:r=>r.tipo==='NATURAL'?'':nf(r.hijos)},{k:'pc',t:'% del servicio',num:1,o:r=>r.partos?100*r.hijos/r.partos:null,f:r=>r.tipo==='NATURAL'||!r.partos?'':pct(100*r.hijos/r.partos),ay:'Hijos de la inseminación o del embrión sobre las vacas que ya parieron'}], f, {excel:'Servicios', vacio:'Todavía no hay planillas de servicio. Cargá una por lote, con la fecha y el toro usado.'});
}
function paginaEcos(){
  const e = q(`SELECT e.*, s.fecha fs, s.tipo ts, coalesce(t.nombre,t.idv) toro FROM ecografia e LEFT JOIN servicio s ON s.id=(SELECT id FROM servicio x WHERE x.vaca_id=e.vaca_id AND x.fecha<=e.fecha AND x.fecha>=date(e.fecha,'-300 days') ORDER BY x.tipo='NATURAL', x.fecha DESC LIMIT 1) LEFT JOIN animal t ON t.id=s.padre_id`);
  const g = {}; for(const x of e){ const k = [(x.fs?sumarDias(x.fs,280):x.fecha).slice(0,4), x.toro||(x.ts==='NATURAL'?'Servicio natural':'Sin planilla de servicio')].join('|'); const r = g[k] = g[k]||{anio:k.split('|')[0],toro:k.split('|')[1],n:0,p:0,cd:0,ia:0,re:0}; r.n++; if(x.prenada){ r.p++; const t = tipoEco({...x, fs:x.ts==='NATURAL'?null:x.fs, dias:x.dias!=null&&x.ts==='EMBRION'?x.dias-cfg('dias_embrion'):x.dias}); if(t){ r.cd++; if(t==='IA') r.ia++; else r.re++; } } }
  return `<p class="resumen">Resultado por toro usado. Este dato no aparece en la ficha de la vaca. Si la planilla dice IA, 1er o 2º retorno, o trae los días de gestación, se separa cuánto fue de la inseminación y cuánto de los retornos.</p>` + lista('eco',[{k:'anio',t:'Paren en'},{k:'toro',t:'Toro usado'},{k:'n',t:'Vacas revisadas',num:1},{k:'p',t:'Preñadas',num:1},{k:'pc',t:'% de preñez',num:1,o:r=>100*r.p/r.n,f:r=>pct(100*r.p/r.n)},{k:'ia',t:'Preñadas del servicio',num:1,f:r=>r.cd?nf(r.ia):''},{k:'pia',t:'% del servicio',num:1,o:r=>r.cd?100*r.ia/r.n:null,f:r=>r.cd?pct(100*r.ia/r.n):''},{k:'re',t:'En retornos',num:1,f:r=>r.cd?nf(r.re):''}], Object.values(g), {excel:'Ecografias', ord:'anio', desc:true, vacio:'Todavía no hay ecografías ni tactos cargados.'});
}

/* ---- Toros ---- */
P.toros = sub => { S.sub = sub = sub||'toritos'; const cb = cab('Toros','', btn('Cargar elegidos','cargarTipo',{d:'data-t="elegidos"'})+btn('Cargar descartes','cargarTipo',{d:'data-t="descartes"'})+btn('Cargar medición','cargarTipo',{d:'data-t="medicion"'})+btn('Cargar calidad seminal','cargarTipo',{d:'data-t="seminal"'})) + pestanas('toros',[['toritos','Toritos'],['padres','Padres'],['venta','Planilla de venta']]);
  const conM = q("SELECT DISTINCT substr(a.fecha_nac,1,4) a FROM evaluacion e JOIN animal a ON a.id=e.animal_id ORDER BY 1 DESC")[0];
  S.toros = S.toros || {anio:conM?conM.a:anios()[0]||'', estado:'', txt:''}; const f = S.toros;
  if(sub==='padres') return cb + paginaPadres(); if(sub==='venta') return cb + paginaVenta();
  const todos = toritos(f.anio), cuenta = {}; for(const t of todos) cuenta[t.estado] = (cuenta[t.estado]||0)+1;
  const filas = todos.filter(t => (!f.estado||t.estado===f.estado) && coincide(t,f.txt,['idv','madre','padre','motivo']));
  return cb + `<div class="filtros">${selAnio('toros')}${selF('toros','estado','Estado',[['','Todos'],...Object.keys(cuenta).map(k=>[k,`${k} (${cuenta[k]})`])])}${buscF('toros')}</div>` +
   lista('toritos',[FI.idv(),{k:'estado',t:'Estado',f:r=>`<span class="est e-${norm(r.estado).replace(/ /g,'-')}">${esc(r.estado)}</span>`},{k:'motivo',t:'Motivo',f:r=>esc(r.desc_post||r.motivo),x:r=>r.desc_post||r.motivo},FI.padre,FI.madre,FI.fecha('Nacimiento','fecha_nac'),{k:'peso_nac',t:'Peso al nacer',num:1},
    {k:'peso1',t:'Peso',num:1,g:'1ª medición'},{k:'ce1',t:'CE',num:1,g:'1ª medición'},{k:'alt1',t:'Altura',num:1,g:'1ª medición'},{k:'doc',t:'Docilidad',num:1,g:'1ª medición'},{k:'peso2',t:'Peso',num:1,g:'2ª medición'},{k:'ce2',t:'CE',num:1,g:'2ª medición'},{k:'alt2',t:'Altura',num:1,g:'2ª medición'},
    {k:'conc',t:'Conc.',num:1,g:'Calidad seminal'},{k:'mov',t:'Movilidad',num:1,g:'Calidad seminal'},{k:'mot',t:'Motilidad',num:1,g:'Calidad seminal'},{k:'esem',t:'Edad',g:'Calidad seminal',o:r=>r.fsem&&r.fecha_nac?dias(r.fecha_nac,r.fsem):null,f:r=>r.fsem?edad(r.fecha_nac,r.fsem):'',x:r=>r.fsem?edad(r.fecha_nac,r.fsem):null}], filas, {excel:'Toritos'+(f.anio?' '+f.anio:''), vacio:'No hay machos con esos filtros.'});
};
const otrosMot = (r, mot) => Object.entries(r.motivos).reduce((a,[m,n])=>a+(mot.includes(m)?0:n),0);
function colsPadres(){ const mot = cfg('motivos').split('|');
  return [{k:'padre',t:'Padre',f:r=>`<a href="#/${r.id?'ficha/'+r.id:'natural'}">${esc(r.padre)}</a>`},{k:'origen',t:'Origen'},{k:'crias',t:'Crías',num:1},{k:'pn',t:'Peso al nacer',num:1},{k:'evaluados',t:'Evaluados',num:1,g:'Evaluación de los hijos machos'},{k:'pctEleg',t:'Elegidos',num:1,g:'Evaluación de los hijos machos',f:r=>pct(r.pctEleg)},{k:'pctDesc',t:'Descartes',num:1,g:'Evaluación de los hijos machos',f:r=>pct(r.pctDesc)},
   ...mot.map((m,i)=>({k:'mo'+i,t:m,num:1,g:'Motivos (% de los evaluados)',o:r=>r.evaluados?100*(r.motivos[m]||0)/r.evaluados:null,f:r=>r.evaluados&&r.motivos[m]?pct(100*r.motivos[m]/r.evaluados):''})),{k:'otros',t:'Otros',num:1,g:'Motivos (% de los evaluados)',o:r=>r.evaluados?100*otrosMot(r,mot)/r.evaluados:null,f:r=>r.evaluados&&otrosMot(r,mot)?pct(100*otrosMot(r,mot)/r.evaluados):''},{k:'posteriores',t:'Posteriores',num:1,g:'Descartes después',ay:'Descartados en las mediciones, después de haber sido elegidos',f:r=>r.posteriores||''},
   {k:'doc',t:'Docilidad',num:1,g:'1ª medición'},{k:'peso1',t:'Peso',num:1,g:'1ª medición'},{k:'ce1',t:'CE',num:1,g:'1ª medición'},{k:'alt1',t:'Altura',num:1,g:'1ª medición'},{k:'peso2',t:'Peso',num:1,g:'2ª medición'},{k:'ce2',t:'CE',num:1,g:'2ª medición'},{k:'alt2',t:'Altura',num:1,g:'2ª medición'},{k:'nSem',t:'Toros',num:1,g:'Calidad seminal',f:r=>r.nSem||''},{k:'conc',t:'Conc.',num:1,dec:0,g:'Calidad seminal'},{k:'mov',t:'Movilidad',num:1,g:'Calidad seminal'},{k:'mot',t:'Motilidad',num:1,g:'Calidad seminal',f:r=>pct(r.mot)}]; }
function paginaPadres(){ const f = S.toros; return `<div class="filtros">${selAnio('toros')}</div><p class="resumen">Promedios de los hijos, sin ajustar por edad ni por campo: sirven para mirar, no para comparar padres de distintas camadas.<span class="expl"> El tipo de venta se suma cuando armemos las ventas.</span></p>` + (f.anio&&!conEvaluacion().includes(f.anio)?`<p class="aviso-caja">La camada ${f.anio} no tiene cargados los elegidos ni los descartes, por eso no hay porcentajes.</p>`:'') + lista('padres', colsPadres(), resumenPadres(f.anio), {excel:'Padres'+(f.anio?' '+f.anio:''), ord:'crias', desc:true, vacio:'Todavía no hay crías con padre asignado.'}); }
const COL_VENTA = () => [{k:'idv',t:'IDV',f:r=>tag(r.idv,r.id)},FI.fecha('Nacimiento','fecha_nac'),{k:'peso_nac',t:'Peso al nacer',num:1},FI.madre,FI.padre,{k:'doc',t:'Docilidad',num:1},{k:'aj1',t:'Peso',num:1,g:'Ajustados',f:()=>'',x:()=>null},{k:'aj2',t:'Altura',num:1,g:'Ajustados',f:()=>'',x:()=>null},{k:'aj3',t:'CE',num:1,g:'Ajustados',f:()=>'',x:()=>null},
   {k:'conc',t:'Concentración',num:1,g:'Calidad seminal'},{k:'mov',t:'Movilidad',num:1,g:'Calidad seminal'},{k:'mot',t:'Motilidad',num:1,g:'Calidad seminal'},{k:'ce_ult',t:'Última CE',num:1},{k:'recomendacion',t:'Recomendación'},
   {k:'m_pn',t:'Peso al nacer propio',num:1,g:'Datos de la madre'},{k:'m_padre',t:'Padre',g:'Datos de la madre'},{k:'m_n',t:'Crías',num:1,g:'Datos de la madre'},{k:'m_prom',t:'Peso promedio',num:1,g:'Datos de la madre'},{k:'m_36',t:`% más de ${cfg('pn_alto')} kg`,num:1,g:'Datos de la madre',f:r=>pct(r.m_36)},{k:'m_rango',t:'Rango de pesos',g:'Datos de la madre'},{k:'m_cv',t:'CV %',num:1,g:'Datos de la madre'}];
function paginaVenta(){ const f = S.toros, t = planillaVenta(toritos(f.anio).filter(x=>sigue(x) && x.estado!=='Sin evaluar'));
  return `<div class="filtros">${selAnio('toros')}</div><p class="aviso-caja">Las columnas de peso, altura y CE ajustados están vacías: falta la fórmula del ajuste. La recomendación se puede escribir en la ficha de cada toro hasta que armemos el árbol de decisión.</p><p class="resumen">Toros elegidos que siguen en carrera. Los datos de la madre se recalculan solos con cada carga.</p>` + lista('venta', COL_VENTA(), t, {excel:'Planilla de venta'+(f.anio?' '+f.anio:''), ord:'idv', vacio:'No hay toros elegidos en esta camada.'}) + `<p>${btn('Preparar esta planilla para el monitor','manga',{d:'data-t="venta"'})}</p>`; }

/* ---- Ficha ---- */
const caravanaGrande = a => `<svg class="gran-carav" viewBox="0 0 200 236" role="img" aria-label="Caravana ${esc(a.idv||a.nombre)}"><path d="M78 6h44a10 10 0 0 1 10 10v34c0 8 6 12 14 15l28 10c10 4 16 12 16 22v115a18 18 0 0 1-18 18H28a18 18 0 0 1-18-18V97c0-10 6-18 16-22l28-10c8-3 14-7 14-15V16A10 10 0 0 1 78 6z"/><circle cx="100" cy="30" r="11"/><text x="100" y="${a.ide?150:162}" style="font-size:${(a.idv||a.nombre||'?').length>8?24:38}px">${esc(a.idv||a.nombre||'Sin IDV')}</text>${a.ide?`<text x="100" y="184" class="ch">${verIDE(a.ide)}</text>`:''}</svg>`;
const datosFicha = id => q1(`SELECT a.*,p.id pid,p.fecha fparto,p.equipo,p.rodeo,p.dificultad,p.obs obs_parto,p.padre_regla,p.dias_gestacion,p.alerta,p.es_embrion,p.receptora_id,p.parida_id,p.color,rc.idv receptora,m.idv madre,coalesce(s.nombre,s.idv) padre FROM animal a LEFT JOIN parto p ON p.cria_id=a.id LEFT JOIN animal m ON m.id=a.madre_id LEFT JOIN animal s ON s.id=a.padre_id LEFT JOIN animal rc ON rc.id=p.receptora_id WHERE a.id=?`,[+id]);
P.ficha = (id) => {
  const a = datosFicha(id);
  if(!a) return cab('No encontré esa ficha');
  const titulo = a.nombre ? `${esc(a.nombre)}${a.idv?` <small>${esc(a.idv)}</small>`:''}` : esc(a.idv||'Ternero sin caravana');
  const est = a.baja_fecha||a.baja_motivo ? `<span class="chapa baja">${esc(a.baja_motivo||'Baja')} ${verFecha(a.baja_fecha)}</span>` : a.tipo==='EXTERNO' ? '<span class="chapa">Toro externo</span>' : a.ide ? '<span class="chapa ok">Con caravana activa</span>' : '';
  let h = `<div class="ficha"><aside>${caravanaGrande(a)}<div class="acc col">${btn('Corregir datos','editar',{d:`data-id="${a.id}"`})}${a.baja_motivo?btn('Anular la baja','anularBaja',{d:`data-id="${a.id}"`}):btn('Registrar baja','baja',{d:`data-id="${a.id}"`})}</div></aside><div>
   <h1>${titulo} ${est}</h1><dl class="datos">${dato('Sexo',a.sexo==='M'?'Macho':a.sexo==='H'?'Hembra':'')}${dato('Nacimiento',a.fecha_nac?`${verFecha(a.fecha_nac)} <small>${a.baja_fecha?'':edad(a.fecha_nac)}</small>`:'')}${dato('Peso al nacer',a.peso_nac!=null?nf(a.peso_nac)+' kg':'')}${dato('Madre',tag(a.madre,a.madre_id))}${dato('Padre',a.padre_id?`<a href="#/ficha/${a.padre_id}">${esc(a.padre)}</a>`:a.padre_sn&&a.pid?'Servicio natural':'')}${a.origen?dato('Origen',esc(a.origen)):''}${a.recomendacion?dato('Recomendación',esc(a.recomendacion)):''}</dl>`;
  if(a.es_embrion) h += `<p class="aviso-caja emb">Hijo de trasplante embrionario. Lo gestó la receptora ${tag(a.receptora,a.receptora_id)}. La madre y el padre que figuran arriba son los donantes.</p>`;
  if(a.alerta) h += `<p class="aviso-caja">${esc(a.alerta)}.</p>`;
  const nac = a.pid ? `<h2>Su nacimiento</h2><dl class="datos">${dato('Fecha',verFecha(a.fparto))}${dato('Equipo',esc(a.equipo))}${dato('Rodeo',esc(a.rodeo))}${dato('Dificultad',esc(a.dificultad)||'ninguna')}${dato('Padre asignado por',esc(reglaTxt(a)))}${a.color?dato('Color',a.color==='C'?'Colorado':a.color==='N'?'Negro':esc(a.color)):''}${a.dias_gestacion?dato('Gestación',a.dias_gestacion+' días'):''}${a.obs_parto?dato('Observaciones',esc(a.obs_parto)):''}</dl>` : '', vaca = a.sexo==='H' && !llevaMadre(a);
  if(!vaca) h += nac;
  if(a.obs) h += `<p>${esc(a.obs)}</p>`;
  h += seccionToro(a) + seccionMadre(a) + seccionReceptora(a) + seccionPadre(a) + (vaca?nac:'') + seccionDatosMadre(a) + seccionHistorial(a);
  return h + '</div></div>';
};
function seccionToro(a){ if(a.sexo!=='M') return '';
  const ev = q('SELECT * FROM evaluacion WHERE animal_id=? ORDER BY fecha,id',[a.id]), md = q('SELECT * FROM medicion WHERE animal_id=? ORDER BY fecha',[a.id]), sm = q('SELECT * FROM seminal WHERE animal_id=? ORDER BY fecha',[a.id]), sv = q('SELECT * FROM servicio_toro WHERE animal_id=? ORDER BY fecha',[a.id]); let h = '';
  if(ev.length) h += `<h2>Evaluación</h2><ul class="linea">${ev.map(e=>`<li><b>${e.resultado==='ELEGIDO'?'Elegido para toro':'Descarte'}</b>${e.etapa==='EVALUACION'?'':` en la ${esc(e.etapa)}`}${e.motivo?` por ${esc(e.motivo.toLowerCase())}`:''}${e.fecha?`, ${verFecha(e.fecha)}`:''}${e.obs?`. ${esc(e.obs)}`:''}</li>`).join('')}</ul>`;
  if(md.length) h += `<h2>Mediciones</h2><table class="mini ancha"><thead><tr><th>Medición</th><th>Fecha</th><th>Edad</th><th class="n">Peso</th><th class="n">CE</th><th class="n">Altura</th><th class="n">Docilidad</th><th>Observaciones</th></tr></thead><tbody>${md.map(m=>`<tr><td>${NUM_ORD(m.numero)}</td><td>${verFecha(m.fecha)}</td><td>${edad(a.fecha_nac,m.fecha)}</td><td class="n">${nf(m.peso)}</td><td class="n">${nf(m.ce)}</td><td class="n">${nf(m.altura)}</td><td class="n">${nf(m.docilidad)}</td><td>${esc(m.obs)}</td></tr>`).join('')}</tbody></table>`;
  if(sm.length) h += `<h2>Calidad seminal</h2><table class="mini ancha"><thead><tr><th>Extracción</th><th>Edad</th><th class="n">Concentración</th><th class="n">Movilidad</th><th class="n">Motilidad</th><th class="n">CE</th><th>Observaciones</th></tr></thead><tbody>${sm.map(m=>`<tr><td>${verFecha(m.fecha)}</td><td>${edad(a.fecha_nac,m.fecha)}</td><td class="n">${nf(m.concentracion)}</td><td class="n">${nf(m.movilidad)}</td><td class="n">${m.motilidad==null?'':nf(m.motilidad)+'%'}</td><td class="n">${nf(m.ce)}</td><td>${esc(m.obs)}</td></tr>`).join('')}</tbody></table>`;
  if(sv.length) h += `<h2>Servicio</h2><ul class="linea">${sv.map(s=>`<li>${verFecha(s.fecha)}${s.lote?`, ${esc(s.lote)}`:''}${s.obs?`. ${esc(s.obs)}`:''}</li>`).join('')}</ul>`;
  return h; }
/* todo lo que dice la producción de una vaca: los pesos al nacer de sus crías y qué fue de ellas */
function bloqueCrias(k, vaca){ const p = vaca ? partosDe(vaca.id) : null, ed = p&&p.primero&&vaca.fecha_nac ? edad(vaca.fecha_nac, p.primero) : '';
  return `${k.nPeso?`<h3>Peso al nacer de sus crías</h3><dl class="datos">${dato('Promedio',nf(k.pn)+' kg')}${dato('Desvío',k.de!=null?nf(k.de)+' kg':'')}${dato(`Más de ${cfg('pn_alto')} kg`,`${pct(k.pct36)} <small>${k.nAlto} de ${k.nPeso}</small>`)}${dato('Variación (CV)',k.cv!=null?nf(k.cv)+'%':'')}${dato('Más liviana y más pesada',`${nf(k.min)} y ${nf(k.max)} kg`)}${k.pnM!=null&&k.pnH!=null?dato('Promedio machos',nf(k.pnM)+' kg')+dato('Promedio hembras',nf(k.pnH)+' kg'):''}</dl>`:''}
   <h3>Producción</h3><dl class="datos">${dato('Crías',nf(k.n)+` <small>${k.machos} ${k.machos===1?'macho':'machos'} y ${k.hembras} ${k.hembras===1?'hembra':'hembras'}${k.nEmb?`, más ${k.nEmb} por embrión`:''}</small>`)}${dato('Machos elegidos para toro',k.evaluados?`${k.elegidos} <small>de ${k.evaluados} ${k.evaluados===1?'evaluado':'evaluados'}</small>`:'')}${dato('Hijas de reposición',k.hembras?`${k.hijasMadre} <small>de ${k.hembras}</small>`:'')}${dato('Crías muertas',nf(k.muertas))}${p&&p.n?dato('Primer parto',`${verFecha(p.primero)}${ed?` <small>a los ${ed}</small>`:''}`)+dato('Último parto',verFecha(p.ultimo))+dato('Intervalo entre partos',p.intervalo?nf(p.intervalo,0)+' días':''):''}</dl>${k.nEmb?'<p class="resumen">Los pesos no incluyen las crías por embrión, porque las gestó otra vaca.</p>':''}`; }
function tablaCrias(id, c, actual){ return lista(id,[FI.fecha('Nacimiento','fecha_nac'),{...FI.idv('Cría'),f:r=>tag(r.idv,r.id,'sin caravana')+(r.id===actual?' <small>este</small>':'')},{k:'sexo',t:'Sexo',f:r=>r.sexo==='M'?'Macho':r.sexo==='H'?'Hembra':''},{k:'peso_nac',t:'Peso',num:1},{k:'padre',t:'Padre',f:r=>r.padre_id?`<a href="#/ficha/${r.padre_id}">${esc(r.padre)}</a>`:'Servicio natural'},{k:'destino',t:'Qué pasó',o:destinoCria,f:r=>esc(destinoCria(r))},{k:'es_embrion',t:'',f:r=>r.es_embrion?'<span class="chapa emb">embrión</span>':''}], c, {vacio:'Sin crías cargadas.'}); }
const destinoCria = r => r.baja_motivo ? `${r.baja_motivo} ${verFecha(r.baja_fecha)}` : r.resultado==='ELEGIDO' ? 'Elegido para toro' : r.resultado==='DESCARTE' ? `Descarte: ${r.motivo||'sin motivo'}` : r.fue_madre ? 'Reposición' : '';
const serviciosDe = id => q(`SELECT s.*,coalesce(t.nombre,t.idv) toro,d.idv donante,${PARICION} paren,v.baja_fecha,(SELECT min(x.fecha) FROM servicio x WHERE x.vaca_id=s.vaca_id AND x.fecha>s.fecha) otro,p.fecha fp,c.idv cria,coalesce(u.nombre,u.idv) cpadre,c.padre_sn csn
  FROM servicio s JOIN animal v ON v.id=s.vaca_id LEFT JOIN animal t ON t.id=s.padre_id LEFT JOIN animal d ON d.id=s.donante_id LEFT JOIN parto p ON p.id=(SELECT id FROM parto y WHERE y.parida_id=s.vaca_id AND y.fecha>s.fecha AND y.fecha<=date(s.fecha,'+400 days') ORDER BY y.fecha,y.id LIMIT 1) LEFT JOIN animal c ON c.id=p.cria_id LEFT JOIN animal u ON u.id=c.padre_id WHERE s.vaca_id=? ORDER BY s.fecha DESC`,[id]);
/* qué pasó con cada servicio, para que se lea junto con el parto que le corresponde */
const resultadoServicio = s => s.otro && dias(s.fecha,s.otro)<100 ? `Tuvo otro servicio el ${verFecha(s.otro)}` : s.fp ? `Parió el ${verFecha(s.fp)}: ${esc(s.cria||'sin caravana')}${s.cpadre?`, hijo de ${esc(s.cpadre)}`:s.csn?', de servicio natural':''}` : s.baja_fecha && s.baja_fecha<=sumarDias(s.fecha,330) ? 'Salió antes de parir' : sumarDias(s.fecha,330)>hoy() ? `Pariría en ${s.paren}` : `No parió en ${s.paren}`;
function seccionMadre(a){ if(a.sexo!=='H') return ''; const k = resumenCrias(a.id), sv = serviciosDe(a.id);
  return (k.crias.length?`<h2>Sus crías</h2>${bloqueCrias(k,a)}<h3>Una por una</h3>${tablaCrias('crias',k.crias)}`:'<h2>Sus crías</h2><p class="vacio">Todavía no tiene crías cargadas.</p>') +
   (sv.length?`<h2>Servicios</h2><table class="mini ancha serv"><thead><tr><th>Fecha</th><th>Servicio</th><th>Resultado</th><th>Lote</th></tr></thead><tbody>${sv.map(s=>`<tr><td>${verFecha(s.fecha)}</td><td>${{IA:'Inseminación',NATURAL:'Servicio natural',EMBRION:'Embrión'}[s.tipo]}${s.toro?', '+esc(s.toro):''}${s.donante?`<br>Donante ${tag(s.donante,s.donante_id)}`:''}</td><td>${resultadoServicio(s)}</td><td>${[s.lote,s.obs].filter(Boolean).map(esc).join('. ')}</td></tr>`).join('')}</tbody></table>`:''); }
function seccionReceptora(a){ const r = q(`SELECT a.*,p.es_embrion,m.idv madre FROM parto p JOIN animal a ON a.id=p.cria_id LEFT JOIN animal m ON m.id=a.madre_id WHERE p.receptora_id=? ORDER BY p.fecha`,[a.id]); return r.length?`<h2>Gestó como receptora</h2><ul class="linea">${r.map(x=>`<li>${tag(x.idv,x.id,'sin caravana')} ${verFecha(x.fecha_nac)}, donante ${tag(x.madre,x.madre_id)}</li>`).join('')}</ul>`:''; }
/* de qué camadas salen los porcentajes, o por qué no hay */
function notaEvaluacion(p){ const f = q(`SELECT substr(c.fecha_nac,1,4) a, count(*) n, sum(e.resultado IS NOT NULL) ev, sum(EXISTS(SELECT 1 FROM medicion m WHERE m.animal_id=c.id)) md FROM animal c JOIN parto pp ON pp.cria_id=c.id LEFT JOIN evaluacion e ON e.animal_id=c.id AND e.etapa='EVALUACION' WHERE c.sexo='M' AND c.fecha_nac IS NOT NULL AND ${p.id?`c.padre_id=${+p.id}`:'c.padre_id IS NULL AND c.padre_sn=1'} GROUP BY 1 ORDER BY 1`); if(!f.length) return '';
  const con = f.filter(x=>x.ev).map(x=>x.a), n = f.reduce((a,x)=>a+x.n,0), md = f.reduce((a,x)=>a+x.md,0); if(con.length) return `<p class="resumen">Elegidos y descartes sobre los hijos evaluados, que son de ${rangoCam(con)}.</p>`;
  return `<p class="aviso-caja">No hay porcentaje de elegidos porque sus hijos machos son de ${rangoCam(f.map(x=>x.a))}, y ahí no están cargados ni los elegidos ni los descartes.${md?` Como referencia, ${nf(md)} de sus ${nf(n)} machos llegaron a medirse (${pct(100*md/n)}), y a eso llegan casi solamente los elegidos.`:''}</p>`; }
function detallePadre(p){ const mot = Object.entries(p.motivos).sort((a,b)=>b[1]-a[1]);
  return `<dl class="datos">${dato('Crías',nf(p.crias))}${dato('Peso al nacer promedio',p.pn!=null?nf(p.pn)+' kg':'')}${dato('Hijos evaluados',nf(p.evaluados))}${dato('Elegidos para toro',p.evaluados?`${pct(p.pctEleg)} <small>${p.elegidos}</small>`:'')}${dato('Descartes',p.evaluados?`${pct(p.pctDesc)} <small>${p.descartes}</small>`:'')}${dato('Descartes posteriores',nf(p.posteriores))}</dl>${notaEvaluacion(p)}
   ${mot.length?`<h3>Motivos de descarte</h3><div class="barras">${mot.map(([m,n])=>`<div><span>${esc(m)}</span><i style="width:${Math.max(2,100*n/mot[0][1])*0.55}%"></i><b>${pct(100*n/p.evaluados)}</b> <small>${n}</small></div>`).join('')}</div><p class="resumen">Porcentaje sobre los hijos evaluados.</p>`:''}
   ${p.n1||p.n2||p.nSem?`<h3>Promedios de los hijos</h3>${esApp()?comparar(['1ª medición','2ª medición'],[['Toros medidos',[nf(p.n1),nf(p.n2)]],['Peso',[nf(p.peso1),nf(p.peso2)]],['CE',[nf(p.ce1),nf(p.ce2)]],['Altura',[nf(p.alt1),nf(p.alt2)]],['Docilidad',[nf(p.doc),'']]]):`<table class="mini ancha"><thead><tr><th></th><th class="n">Toros</th><th class="n">Peso</th><th class="n">CE</th><th class="n">Altura</th><th class="n">Docilidad</th></tr></thead><tbody><tr><td>1ª medición</td><td class="n">${nf(p.n1)}</td><td class="n">${nf(p.peso1)}</td><td class="n">${nf(p.ce1)}</td><td class="n">${nf(p.alt1)}</td><td class="n">${nf(p.doc)}</td></tr><tr><td>2ª medición</td><td class="n">${nf(p.n2)}</td><td class="n">${nf(p.peso2)}</td><td class="n">${nf(p.ce2)}</td><td class="n">${nf(p.alt2)}</td><td></td></tr></tbody></table>`}${p.nSem?`<p>Calidad seminal de ${p.nSem} hijos: concentración ${nf(p.conc,0)}, movilidad ${nf(p.mov)}, motilidad ${pct(p.mot)}.</p>`:''}`:''}`; }
function seccionPadre(a){ if(a.sexo==='H') return ''; const p = resumenPadres('', a.id)[0]; return p ? `<h2>Como padre</h2>${detallePadre(p)}` : a.tipo==='EXTERNO' ? '<h2>Como padre</h2><p class="vacio">Todavía no tiene hijos cargados.</p>' : ''; }
P.natural = () => { const p = resumenPadres('', 0)[0]; return cab('Servicio natural','Crías del repaso, de vaquillonas a toro o sin planilla de servicio.') + (p?detallePadre(p):'<p class="vacio">No hay crías de servicio natural.</p>'); };
/* Cuenta todas las crías de la madre, también el animal de la ficha: son los mismos números que se ven en la ficha de ella. */
function datosMadre(a){ if(!a.madre_id) return null; const m = datosFicha(a.madre_id), k = resumenCrias(a.madre_id); return {m, h:`<dl class="datos">${dato('Madre',tag(m.idv,m.id,'sin caravana'))}${dato('Peso al nacer de ella',m.peso_nac!=null?nf(m.peso_nac)+' kg':'')}${dato('Padre de ella',m.padre_id?`<a href="#/ficha/${m.padre_id}">${esc(m.padre)}</a>`:m.padre_sn&&m.pid?'Servicio natural':'')}</dl>${bloqueCrias(k,m)}<h3>Sus crías</h3>${tablaCrias('deLaMadre',k.crias,a.id)}`}; }
/* En la ficha de una vaca que ya parió no va: ahí la que importa es ella. A la madre se llega tocando su caravana. */
const llevaMadre = a => a.madre_id && !(a.sexo==='H' && val('SELECT 1 FROM animal WHERE madre_id=? LIMIT 1',[a.id]));
function seccionDatosMadre(a){ if(!llevaMadre(a)) return ''; const x = datosMadre(a); return `<h2>Datos de ${a.sexo==='H'?'su':'la'} madre${x.m.idv?', '+esc(x.m.idv):''}</h2>${x.h}`; }
function seccionHistorial(a){ const ids = q('SELECT * FROM ide_historial WHERE animal_id=? ORDER BY id DESC',[a.id]), ch = q(`SELECT * FROM auditoria WHERE accion='CAMBIO' AND ((tabla='animal' AND registro_id=?1) OR (tabla='parto' AND registro_id=?2)) ORDER BY id DESC LIMIT 60`,[a.id,a.pid||-1]);
  if(!ids.length && !ch.length) return ''; return `<details><summary>Historial de cambios</summary>${ids.length?`<ul class="linea">${ids.map(i=>`<li>${verFecha(i.fecha)}: la caravana ${verIDE(i.ide_anterior)} pasó a ${verIDE(i.ide_nueva)}. ${esc(i.motivo)}</li>`).join('')}</ul>`:''}${tablaCambios(ch)}</details>`; }
const NOMCAMPO = {idv:'IDV',ide:'IDE',peso_nac:'Peso al nacer',fecha_nac:'Nacimiento',madre_id:'Madre',padre_id:'Padre',padre_sn:'Servicio natural',baja_fecha:'Fecha de baja',baja_motivo:'Motivo de baja',baja_detalle:'Detalle de baja',padre_regla:'Padre asignado por',dias_gestacion:'Días de gestación',alerta:'Alerta',recomendacion:'Recomendación',obs:'Observaciones',nombre:'Nombre',sexo:'Sexo',origen:'Origen',receptora_id:'Receptora',es_embrion:'Embrión',ce:'CE'};
function valorCampo(k, v){ if(v==null) return 'vacío'; if(['madre_id','padre_id','receptora_id'].includes(k)){ const x = q1('SELECT coalesce(nombre,idv) n FROM animal WHERE id=?',[v]); return x?esc(x.n):v; } if(k==='ide') return verIDE(v); if(k==='padre_regla') return REGLA[v]||v; if(/fecha/.test(k)) return verFecha(v); if(k==='padre_sn'||k==='es_embrion') return v?'sí':'no'; return esc(nf(v)); }
function tablaCambios(ch){ const f = ch.map(c=>{ const x = JSON.parse(c.antes||'{}'), y = JSON.parse(c.despues||'{}'); return {...c, det:Object.keys(y).filter(k=>k!=='servicio_id').map(k=>`${NOMCAMPO[k]||k}: ${valorCampo(k,x[k])} pasó a ${valorCampo(k,y[k])}`).join('<br>')}; }).filter(c=>c.det); return f.length?`<table class="mini ancha"><tbody>${f.map(c=>`<tr><td>${verFecha(c.ts)} ${c.ts.slice(11,16)}</td><td>${esc(c.usuario)}</td><td>${c.det}</td><td>${c.importacion_id?`Carga ${Math.abs(c.importacion_id)}`:'A mano'}</td></tr>`).join('')}</tbody></table>`:''; }

/* ---- Datos inventados para recorrer el programa ---- */
function armarDemo(){
  let s = 7; const rnd = () => (s = (s*16807)%2147483647)/2147483647, en = (a,b)=>a+rnd()*(b-a), ent=(a,b)=>Math.floor(en(a,b+1)), el = x=>x[Math.floor(rnd()*x.length)], gau=(m,d)=>m+d*(rnd()+rnd()+rnd()+rnd()-2)*1.7, r1=x=>Math.round(x*10)/10;
  const A0 = new Date().getFullYear(), mot = CONFIG_BASE.motivos.split('|'); let bl = 2900; const ideDe = n => '03201'+String(bl).padStart(6,'0')+String(n).padStart(4,'0');
  transaccion(() => {
    const T = [['Ceibo','Propio',31.0,.68],['Tala','Propio',29.2,.60],['Coronillo','Propio',30.4,.64],['Aurora','Externo',33.4,.52],['Kilbride','Externo',30.8,.61]].map(([nombre,origen,pn,pe])=>({id:altaAnimal({nombre,origen,tipo:origen==='Externo'?'EXTERNO':'CABANA',sexo:'M',idv:origen==='Propio'?`${(A0-6)%100}-${ent(1000,9999)}`:null}), pn, pe}));
    const vacas = []; for(let i=0;i<140;i++){ const a = A0-ent(4,10), n = 1000+i*37%9000; vacas.push({id:altaAnimal({idv:`${String(a%100).padStart(2,'0')}-${String(n).padStart(4,'0')}`, ide:ideDe(n), sexo:'H', fecha_nac:`${a}-09-${p2(ent(1,28))}`, peso_nac:Math.round(gau(29,3))}), b:gau(0,1.5)}); }
    for(let a=A0-3;a<=A0-1;a++){ const fs = `${a-1}-11-${p2(ent(3,8))}`; let k = ent(1000,3000); bl++;
      vacas.forEach((v,i)=>{ if(a===A0-1 && i>=136) return; const t = T[i%5], emb = a===A0-1 && i<4; const don = vacas[60+i%2];
        ins('servicio',{vaca_id:v.id,fecha:fs,tipo:emb?'EMBRION':'IA',padre_id:emb?T[3].id:t.id,donante_id:emb?don.id:null,lote:i%2?'Cabeza':'Intermedio'});
        if(rnd()>.93) return; const ia = emb || rnd()<.62, f = sumarDias(fs, ia?Math.round(gau(emb?275:281,3)):ent(294,340)), sexo = rnd()<.5?'M':'H', pn = Math.round(gau((ia?t.pn:30)+(emb?0:v.b)+(sexo==='M'?1.8:0),2.6)), n = k++, ide = ideDe(n);
        const mu = rnd()<.04, c = altaAnimal({idv:`${String(a%100).padStart(2,'0')}-${String(n).padStart(4,'0')}`,ide,sexo,fecha_nac:f,peso_nac:pn,baja_fecha:mu?sumarDias(f,ent(0,20)):null,baja_motivo:mu?'Muerte':null});
        const p = ins('parto',{cria_id:c,parida_id:v.id,fecha:f,equipo:i%3?'Flores Chicas':'Santa Clara',rodeo:i%2?'Cabeza':'Intermedio',dificultad:pn>38?'Ayuda leve':null,obs:rnd()<.03?'Blanco':null}); asignarPadre(p); if(sexo==='H'||mu) return;
        const si = rnd()<(ia?t.pe:.58), doc = Math.max(1,Math.min(5,Math.round(gau(2,.8)))); ins('evaluacion',{animal_id:c,etapa:'EVALUACION',resultado:si?'ELEGIDO':'DESCARTE',motivo:si?null:el(mot),fecha:`${a+1}-04-10`}); if(!si) return;
        const p1 = gau(330,25), ce = gau(31,1.8), al = gau(112,3); ins('medicion',{animal_id:c,numero:1,fecha:`${a+1}-08-12`,peso:Math.round(p1),ce:r1(ce),altura:Math.round(al),docilidad:doc,obs:rnd()<.06?'Mirar aplomos':null});
        if(rnd()<.08){ ins('evaluacion',{animal_id:c,etapa:'1ª medición',resultado:'DESCARTE',motivo:el(mot),fecha:`${a+1}-08-12`}); return; }
        if(rnd()<.6) ins('seminal',{animal_id:c,fecha:`${a+1}-09-15`,concentracion:Math.round(gau(850,220)/10)*10,movilidad:Math.max(1,Math.min(5,Math.round(gau(3.4,.8)))),motilidad:Math.max(10,Math.min(90,Math.round(gau(66,12)/5)*5))});
        if(rnd()<.8) ins('medicion',{animal_id:c,numero:2,fecha:`${a+1}-10-20`,peso:Math.round(p1+gau(75,12)),ce:r1(ce+gau(2.2,.6)),altura:Math.round(al+4)});
        if(rnd()<.2) ins('servicio_toro',{animal_id:c,fecha:`${a+1}-11-20`,lote:'Repaso'}); }); }
  }); App.ix = null;
}

/* ---- Cargar planillas ---- */
const MODS = ['Partos','Vacas','Toros','Base'];
P.cargar = sub => { if(soloMira()) return cab('Cargar planillas','Este equipo está solo para mirar. Las planillas se cargan desde la computadora.'); const c = S.carga;
  if(!c || !c.paso) return cab('Cargar una planilla','Elegí qué trabajo es. Podés usar la descarga del bastón o del XR5000, Excel o CSV, con los encabezados que tenga.') + `<div class="tipos">${MODS.map(m=>`<section><h2>${m==='Base'?'Fichas':m}</h2>${Object.entries(TIPOS).filter(([,t])=>t.modulo===m).map(([k,t])=>`<button type="button" class="tipo" data-a="cargarTipo" data-t="${k}"><b>${t.nombre}</b><span>${t.desc}</span></button>`).join('')}</section>`).join('')}</div>`;
  const T = TIPOS[c.tipo], volver = btn('Cancelar','cancelarCarga');
  if(c.paso==='archivo') return cab(T.nombre, T.desc, volver) + `<label class="soltar" id="soltar"><input type="file" id="archivo" accept=".csv,.txt,.tsv,.xlsx,.xls,.xlsm,.ods"><b>Elegí el archivo o arrastralo acá</b><span>Excel o CSV</span></label>${c.error?`<p class="aviso-caja mal">${esc(c.error)}</p>`:''}
    <p class="nota">Columnas que reconoce: ${T.campos.map(x=>x.label+(x.req?' (obligatoria)':'')).join(', ')}. ${btn('Bajar una planilla modelo','modelo',{d:`data-t="${c.tipo}"`,c:'chico'})}</p>`;
  if(c.paso==='columnas'){ const h = c.hojas[c.hoja], enc = h.filas[c.enc]||[], ej = h.filas.slice(c.enc+1).filter(f=>f.some(x=>!esVacio(x))).slice(0,3);
    return cab(T.nombre, `${esc(c.archivo)}. Revisá que cada columna esté bien reconocida. Lo que elijas queda aprendido para la próxima.`, volver) + `<div class="filtros">${c.hojas.length>1?`<label class="filtro">Hoja <select data-c="hoja">${c.hojas.map((x,i)=>`<option value="${i}" ${i===c.hoja?'selected':''}>${esc(x.nombre)}</option>`).join('')}</select></label>`:''}<label class="filtro">Los encabezados están en la fila <input type="number" min="1" max="40" data-c="enc" value="${c.enc+1}"></label></div>
     <div class="opciones">${T.opciones.map(o=>campoOpcion(o,c.op)).join('')}</div>
     <div class="desliza"><table class="mapa"><thead><tr><th>Columna de tu archivo</th><th>Se carga como</th><th>Ejemplos</th></tr></thead><tbody>${enc.map((e,i)=>esVacio(e)&&!ej.some(f=>!esVacio(f[i]))?'':`<tr class="${c.mapa[i]?'':'gris'}"><td>${esc(e??`Columna ${i+1} (sin título)`)}</td><td><select data-m="${i}"><option value="">No cargar</option>${T.campos.map(x=>`<option value="${x.k}" ${c.mapa[i]===x.k?'selected':''}>${esc(x.label)}</option>`).join('')}</select></td><td class="txt">${ej.map(f=>esc(f[i]??'')).filter(Boolean).join(' / ')}</td></tr>`).join('')}</tbody></table></div>
     ${c.error?`<p class="aviso-caja mal">${esc(c.error)}</p>`:''}<p class="fin">${btn('Revisar los datos','analizar',{c:'pri'})}</p>`; }
  if(c.paso==='revisar') return paginaRevisar(c, T, volver);
  if(c.paso==='listo'){ const r = c.res; return cab('Carga terminada', esc(c.archivo)) + `<dl class="datos grandes">${dato('Cargadas',nf(r.cargadas))}${dato('Ya estaban',nf(r.repetidas))}${dato('Quedaron pendientes',nf(r.pendientes))}</dl>${r.pendientes?`<p>Las pendientes no se perdieron: quedan guardadas para corregirlas cuando puedas. <a href="#/pendientes">Ver pendientes</a></p>`:''}${r.dobles&&(r.dobles.resueltos||r.dobles.revisar)?`<p class="aviso-caja">Vacas con dos partos: ${r.dobles.resueltos?`<b>${nf(r.dobles.resueltos)}</b> ${r.dobles.resueltos===1?'se resolvió':'se resolvieron'} con la ecografía`:''}${r.dobles.resueltos&&r.dobles.revisar?' y ':''}${r.dobles.revisar?`<b>${nf(r.dobles.revisar)}</b> ${r.dobles.revisar===1?'queda':'quedan'} para revisar`:''}. <a href="#/dobles">Ver</a></p>`:''}<p class="fin">${btn('Cargar otra planilla','cancelarCarga',{c:'pri'})} ${btn('Deshacer esta carga','deshacer',{d:`data-id="${r.id}"`})}</p>`; }
};
function campoOpcion(o, op){ const v = op[o.k] ?? ''; if(o.type==='check') return `<label class="check"><input type="checkbox" data-o="${o.k}" ${v?'checked':''}> ${o.label}</label>`;
  if(o.type==='select') return `<label class="filtro">${o.label} <select data-o="${o.k}">${o.vals.map(x=>Array.isArray(x)?x:[x,x||'La planilla lo trae']).map(([a,b])=>`<option value="${esc(a)}" ${String(v)===a?'selected':''}>${esc(b)}</option>`).join('')}</select></label>`;
  return `<label class="filtro">${o.label} <input type="${o.type}" data-o="${o.k}" value="${esc(v)}"></label>`; }
function paginaRevisar(c, T, volver){
  const x = c.ctx, n = {ok:0,aviso:0,error:0,repetida:0}; for(const r of x.filas) n[r.nivel]++; const tags = x.filas.filter(r=>r.nivel!=='error' && r.nivel!=='repetida' && [r.tag,r.tagMadre].some(t=>t && x.ix.a.get(t.id).ide));
  const ver = c.ver || (n.error?'error':n.aviso?'aviso':'ok'), vis = x.filas.filter(r=>r.nivel===ver), por = 60, pag = Math.min(c.pag||0, Math.max(0,Math.ceil(vis.length/por)-1)); c.verReal = ver;
  const pn = [...x.padresNuevos.entries()], cargar = n.ok+n.aviso;
  return cab('Revisá antes de cargar', `${esc(T.nombre)}, ${esc(c.archivo)}. Todavía no se guardó nada.`, volver) +
   `<div class="niveles">${[['error','Para corregir'],['aviso','Con avisos'],['ok','Sin problemas'],['repetida','Ya estaban cargadas']].map(([k,t])=>`<button type="button" data-a="verNivel" data-k="${k}" class="nv ${k} ${ver===k?'on':''}" ${n[k]?'':'disabled'}><b>${nf(n[k])}</b> ${t}</button>`).join('')}</div>` +
   (pn.length?`<section class="padres-nuevos"><h2>Padres que no están en la base</h2><table class="mini ancha"><tbody>${pn.map(([k,p])=>{ const dec = c.padres[k]; return `<tr><td><b>${esc(p.nombre||p.idv)}</b>${p.idv&&p.nombre?` ${esc(p.idv)}`:''}</td><td class="n">${nf(p.filas)} filas</td><td><select data-pn="${esc(k)}"><option value="externo" ${dec.accion==='externo'?'selected':''}>Crear como toro externo</option><option value="propio" ${dec.accion==='propio'?'selected':''}>Crear como toro propio</option>${p.parecido?`<option value="mismo:${p.parecido}" ${dec.accion==='mismo'?'selected':''}>Es ${esc(x.ix.a.get(p.parecido).nombre)}, está mal escrito</option>`:''}</select></td></tr>`; }).join('')}</tbody></table></section>`:'') +
   (x.madresNuevas.size?`<p class="resumen">Se van a crear ${nf(x.madresNuevas.size)} fichas de madres que no estaban.</p>`:'') +
   (tags.length?`<details class="tags" ${tags.length<=12?'open':''}><summary>${nf(tags.length)} ${tags.length===1?'animal cambió':'animales cambiaron'} de caravana electrónica</summary><ul class="linea">${tags.slice(0,200).flatMap(r=>[r.tag,r.tagMadre].filter(t=>t&&x.ix.a.get(t.id).ide).map(t=>`<li>${esc(x.ix.a.get(t.id).idv)}: ${verIDE(x.ix.a.get(t.id).ide)} pasa a <b>${verIDE(t.ide)}</b></li>`)).join('')}</ul></details>`:'') +
   `<div class="revision">${vis.length?vis.slice(pag*por,(pag+1)*por).map(r=>filaRevision(r,c,T)).join(''):'<p class="vacio">No hay filas en este grupo.</p>'}</div>${vis.length>por?`<div class="pie-lista"><span>${nf(vis.length)} filas</span><span>${btn('Anterior','pagRev',{d:'data-p="-1"',off:!pag,c:'chico'})} Página ${pag+1} de ${Math.ceil(vis.length/por)} ${btn('Siguiente','pagRev',{d:'data-p="1"',off:(pag+1)*por>=vis.length,c:'chico'})}</span></div>`:''}
   <p class="fin">${btn(cargar?`Cargar ${nf(cargar)} ${cargar===1?'fila':'filas'}`:'Nada para cargar','confirmar',{c:'pri',off:!cargar&&!n.error})}${n.error?` <span>Las ${nf(n.error)} filas para corregir quedan guardadas como pendientes.</span>`:''}</p>`;
}
function filaRevision(r, c, T){ const ed = c.abierta===r.n, d = r.d;
  const res = T.campos.filter(x=>r.crudo[x.k]!=null && !esVacio(r.crudo[x.k])).slice(0,9).map(x=>{ const v = x.tipo==='fecha'&&d[x.k]?verFecha(d[x.k]):x.tipo==='ide'&&d[x.k]?verIDE(d[x.k]):x.tipo==='sexo'&&d[x.k]?(d[x.k]==='M'?'Macho':'Hembra'):d[x.k]??r.crudo[x.k]; return `<span><small>${esc(x.label.replace(/ \(.*\)/,''))}</small> ${esc(nf(v))}</span>`; }).join('');
  return `<article class="fr ${r.nivel}"><div class="fr-n">Fila ${r.n}</div><div class="fr-c"><div class="fr-d">${res}</div><ul>${r.msgs.map(m=>`<li class="${m.n}">${esc(m.t)}</li>`).join('')}</ul>
   ${ed?`<div class="fr-ed">${T.campos.map(x=>`<label>${esc(x.label)}<input data-ed="${x.k}" value="${esc(x.tipo==='fecha'&&d[x.k]?verFecha(d[x.k]):r.crudo[x.k]??'')}"></label>`).join('')}<div>${btn('Guardar corrección','guardarFila',{d:`data-n="${r.n}"`,c:'pri'})}${btn('Cerrar','abrirFila',{d:`data-n="${r.n}"`})}</div></div>`:`<div class="fr-a">${r.sug.map(s=>btn(esc(s.texto),'sugerencia',{d:`data-n="${r.n}" data-k="${s.campo}" data-v="${esc(s.valor??'')}"`,c:'chico sug'})).join('')}${r.nivel!=='repetida'?btn('Corregir a mano','abrirFila',{d:`data-n="${r.n}"`,c:'chico'}):''}${r.nivel==='error'||r.nivel==='aviso'?btn(r.omitir?'No se carga. Volver a incluir':'No cargar esta fila','omitirFila',{d:`data-n="${r.n}"`,c:'chico'}):''}</div>`}</div></article>`; }

function crudasDe(c){ const h = c.hojas[c.hoja], out = []; h.filas.slice(c.enc+1).forEach((f,i)=>{ const datos = {}; let hay = false; c.mapa.forEach((k,j)=>{ if(k && !esVacio(f[j])){ datos[k] = f[j]; hay = true; } }); if(hay) out.push({fila:c.enc+2+i, datos}); }); return out; }
function reanalizar(){ const c = S.carga, om = new Set((c.ctx?c.ctx.filas:[]).filter(r=>r.omitir).map(r=>r.n)); App.ix = null; c.ctx = analizar(c.tipo, c.crudas.filter(r=>!c.sacadas.has(r.fila)), c.op); for(const r of c.ctx.filas) if(om.has(r.n)) r.omitir = true;
  for(const [k,p] of c.ctx.padresNuevos) if(!c.padres[k]) c.padres[k] = p.parecido ? {accion:'mismo', id:p.parecido} : {accion:p.idv?'propio':'externo'}; }
function elegirHoja(c){ const h = c.hojas[c.hoja]; c.enc = buscarEncabezado(h.filas, TIPOS[c.tipo].campos); c.mapa = mapear(h.filas[c.enc]||[], c.tipo, TIPOS[c.tipo].campos); }
async function recibirArchivo(file){ const c = S.carga; c.error = null; c.archivo = file.name;
  try { c.hojas = await leerArchivo(file); if(!c.hojas.length) throw new Error('El archivo está vacío.'); let best = 0, bp = -1; c.hojas.forEach((h,i)=>{ c.hoja = i; elegirHoja(c); const p = c.mapa.filter(Boolean).length*1000+Math.min(h.filas.length,900); if(p>bp){ bp=p; best=i; } }); c.hoja = best; elegirHoja(c); c.paso = 'columnas'; }
  catch(e){ c.error = 'No pude leer el archivo: '+e.message; } pintar(); }

/* ---- Pendientes ---- */
/* ---- Vacas con dos partos ---- */
const doblesTodas = () => memo('dobles', () => dobles()), doblesHoy = an => an ? memo('dobles'+an, () => dobles(null, an).length) : 0;
const madreSacada = pid => { const r = q("SELECT antes FROM auditoria WHERE tabla='parto' AND registro_id=? AND accion='CAMBIO' ORDER BY id DESC",[pid]).map(x=>JSON.parse(x.antes)).find(x=>x.parida_id); return r ? q1('SELECT id,idv FROM animal WHERE id=?',[r.parida_id]) : null; };
function porQueNo(d){ if(!d.serv) return 'No tiene inseminación cargada para esta parición, así que no se puede contar los días.'; if(!d.eco) return 'Falta cargar su ecografía.'; if(d.tipo==='VACIA') return 'La ecografía la dio vacía: puede que ninguno de los dos sea de ella.'; if(!d.tipo) return `La ecografía dice "${esc(d.eco.detalle)}" y no aclara si es de IA o de retorno.`; const lim = cfg('limite_ia'); return d.cumplen===0 ? `Ninguno de los dos partos coincide con la ecografía, que la dio ${ECO[d.tipo]}.` : d.cumplen>1 ? `La ecografía la dio ${ECO[d.tipo]}, pero los dos partos son ${d.tipo==='IA'?`de antes de los ${lim} días`:`de ${lim} días o más`}: no alcanza para decidir.` : 'Hay uno o dos días de diferencia: pueden ser mellizos anotados en días distintos.'; }
P.dobles = () => { const t = doblesTodas(), an = [...new Set(t.map(d=>d.anio))], f = S.dobles = S.dobles||{anio:an[0]||''}, ve = t.filter(d=>!f.anio||d.anio===f.anio), sm = q(`SELECT p.id pid,a.id,a.idv,a.sexo,p.fecha,p.rodeo,p.alerta FROM parto p JOIN animal a ON a.id=p.cria_id WHERE p.padre_regla='SIN_MADRE' ORDER BY p.fecha DESC`), ed = !soloMira();
  return cab('Vacas con dos partos','Vacas que figuran pariendo dos veces en la misma parición, en días distintos.') + `<p class="nota">Si la ecografía dice IA, el parto bueno es el de antes de los ${cfg('limite_ia')} días. Si dice 1er o 2º retorno, es el de ${cfg('limite_ia')} o más. Cuando uno solo cumple, se resuelve al cargar la planilla: el otro ternero queda sin madre. Los de abajo no se pudieron decidir así.</p>
   <div class="filtros">${selF('dobles','anio','Parición',[['','Todas'],...an])}</div>` + (ve.length?ve.map(d=>`<article class="pend doble"><div><p>${tag(d.idv,d.v)} ${d.serv?`Inseminada el ${verFecha(d.serv.fecha)}${d.serv.toro?` con ${esc(d.serv.toro)}`:''}${d.serv.lote?`, lote ${esc(d.serv.lote)}`:''}.`:''} ${d.eco?`Ecografía del ${verFecha(d.eco.fecha)}: ${ECO[d.tipo]||esc(d.eco.detalle)}.`:''}</p>
     ${esApp()?d.partos.map(p=>`<div class="d-parto"><div>${tag(p.cria,p.cria_id,'sin caravana')} <b>${verFecha(p.fecha)}</b><small>${[p.sexo==='M'?'Macho':p.sexo==='H'?'Hembra':'', p.peso_nac!=null?nf(p.peso_nac)+' kg':'', p.rodeo?'rodeo '+esc(p.rodeo):'', p.dias!=null?p.dias+' días':'', p.padre?'padre '+esc(p.padre):p.padre_sn?'servicio natural':''].filter(Boolean).join(', ')}</small></div>${ed&&!p.es_embrion?btn('No es de esta vaca','noEsDeElla',{d:`data-p="${p.id}" data-v="${d.v}"`,c:'chico'}):''}</div>`).join(''):`<table class="mini ancha"><thead><tr><th>Parto</th><th>Ternero</th><th>Sexo</th><th class="n">Peso</th><th>Rodeo</th><th class="n">Días</th><th>Padre</th><th></th></tr></thead><tbody>${d.partos.map(p=>`<tr><td>${verFecha(p.fecha)}</td><td>${tag(p.cria,p.cria_id,'sin caravana')}</td><td>${p.sexo==='M'?'Macho':p.sexo==='H'?'Hembra':''}</td><td class="n">${nf(p.peso_nac)}</td><td>${esc(p.rodeo||'')}</td><td class="n">${p.dias??''}</td><td>${esc(p.padre||(p.padre_sn?'Servicio natural':''))}</td><td>${ed&&!p.es_embrion?btn('No es de esta vaca','noEsDeElla',{d:`data-p="${p.id}" data-v="${d.v}"`,c:'chico'}):''}</td></tr>`).join('')}</tbody></table>`}<p>${porQueNo(d)}</p></div>${ed?`<div class="acc">${btn('Están bien, son mellizos','sonMellizos',{d:`data-k="${d.k}"`})}</div>`:''}</article>`).join(''):`<p class="vacio">${t.length?'No hay casos en esa parición.':'No hay vacas con dos partos.'}</p>`) +
   (sm.length?`<section><h2>Terneros sin madre</h2><p>Se les sacó la madre porque figuraban con una vaca que parió otro día.</p>${sm.map(x=>{ const m = madreSacada(x.pid); return `<article class="pend"><div><p>${tag(x.idv,x.id,'sin caravana')} ${x.sexo==='M'?'Macho':'Hembra'}, nacido el ${verFecha(x.fecha)}${x.rodeo?`, rodeo ${esc(x.rodeo)}`:''}.</p><p>${esc(x.alerta)}.</p></div>${ed?`<div class="acc">${btn('Poner la madre','editar',{d:`data-id="${x.id}"`,c:'pri'})}${m?btn(`Volver a ${esc(m.idv)}`,'devolverMadre',{d:`data-p="${x.pid}"`}):''}</div>`:''}</article>`; }).join('')}</section>`:''); };

P.pendientes = () => { const g = q(`SELECT p.tipo,p.opciones,count(*) n,min(i.ts) ts,group_concat(DISTINCT i.archivo) archivo FROM pendiente p LEFT JOIN importacion i ON i.id=p.importacion_id WHERE p.estado='ABIERTO' GROUP BY 1,2 ORDER BY 4`);
  return cab('Pendientes','Filas que no se pudieron cargar. Quedan guardadas hasta que las corrijas o las descartes.') + (doblesTodas().length||val("SELECT count(*) FROM parto WHERE padre_regla='SIN_MADRE'")?`<p><a href="#/dobles">Ver las vacas con dos partos</a></p>`:'') + (g.length?g.map((x,i)=>`<article class="pend"><div><b>${TIPOS[x.tipo].nombre}</b>, ${nf(x.n)} ${x.n===1?'fila':'filas'} de ${esc(x.archivo)} (${verFecha(x.ts)})<ul class="linea">${q("SELECT problema,count(*) n FROM pendiente WHERE estado='ABIERTO' AND tipo=? AND opciones=? GROUP BY 1 ORDER BY 2 DESC LIMIT 5",[x.tipo,x.opciones]).map(p=>`<li>${esc(p.problema)}${p.n>1?` (${p.n})`:''}</li>`).join('')}</ul></div><div class="acc">${btn('Revisar','revisarPend',{d:`data-i="${i}"`,c:'pri'})}${btn('Descartar','descartarPend',{d:`data-i="${i}"`})}</div></article>`).join(''):'<p class="vacio">No hay nada pendiente.</p>'); };
const gruposPend = () => q(`SELECT p.tipo,p.opciones FROM pendiente p LEFT JOIN importacion i ON i.id=p.importacion_id WHERE p.estado='ABIERTO' GROUP BY 1,2 ORDER BY min(i.ts)`);

/* ---- Llevar a la manga ---- */
const CAMPOS_MANGA = {PN:['Peso al nacer',t=>t.peso_nac],NACIM:['Fecha de nacimiento',t=>verFecha(t.fecha_nac)],MADRE:['Madre',t=>t.madre],PADRE:['Padre',t=>t.padre],DOC:['Docilidad',t=>t.doc],ANT_PESO:['Peso de la medición anterior',t=>t.peso2??t.peso1],ANT_CE:['CE anterior',t=>t.ce_ult],ANT_ALT:['Altura anterior',t=>t.alt2??t.alt1],ANT_OBS:['Observaciones anteriores',t=>[t.obs1,t.obs2].filter(Boolean).join(' / ')],CONC:['Concentración',t=>t.conc],MOV:['Movilidad',t=>t.mov],MOT:['Motilidad',t=>t.mot],RECOM:['Recomendación',t=>t.recomendacion],
  M_PN:['Madre: peso al nacer propio',t=>t.m_pn],M_PADRE:['Madre: padre',t=>t.m_padre],M_CRIAS:['Madre: cantidad de crías',t=>t.m_n],M_PNPROM:['Madre: peso promedio de las crías',t=>t.m_prom],M_PCT36:['Madre: % de crías pesadas',t=>t.m_36],M_RANGO:['Madre: rango de pesos',t=>t.m_rango],M_CV:['Madre: CV de pesos',t=>t.m_cv]};
const TRABAJOS = { med1:['1ª medición de toros','Elegidos que todavía no se midieron',t=>t.resultado==='ELEGIDO'&&!t.f1,['PN','MADRE','PADRE']], med2:['2ª medición de toros','Con 1ª medición y sin la 2ª',t=>t.f1&&!t.f2,['ANT_PESO','ANT_CE','ANT_ALT','DOC','ANT_OBS','CONC','MOT']], seminal:['Calidad seminal','Toros que siguen en carrera',t=>t.resultado==='ELEGIDO'||t.f1,['ANT_CE','ANT_PESO','CONC','MOV','MOT']], venta:['Venta','Toros elegidos que siguen en carrera',t=>t.resultado==='ELEGIDO'||t.f1,['PN','NACIM','MADRE','PADRE','DOC','CONC','MOV','MOT','ANT_CE','RECOM','M_PN','M_PADRE','M_CRIAS','M_PNPROM','M_PCT36','M_RANGO','M_CV']] };
P.manga = () => { if(sinBajar()) return cab('Llevar a la manga','Tu perfil es solo para mirar: no descarga datos.'); const conM = q("SELECT max(substr(a.fecha_nac,1,4)) a FROM evaluacion e JOIN animal a ON a.id=e.animal_id")[0]; S.manga = S.manga || {anio:conM&&conM.a||anios()[0]||'', t:'med2'}; const f = S.manga, tr = TRABAJOS[f.t]; if(!f.campos || f.de!==f.t){ f.campos = [...tr[3]]; f.de = f.t; }
  f.filas = planillaVenta(toritos(f.anio).filter(t=>sigue(t)&&tr[2](t)));
  return cab('Llevar a la manga','Arma el archivo con los datos previos para cargarlo en el XR5000 con Data Link.') + `<div class="filtros">${selF('manga','t','Trabajo',Object.entries(TRABAJOS).map(([k,v])=>[k,v[0]]))}${selAnio('manga')}</div><p class="resumen">${tr[1]}: <b>${nf(f.filas.length)}</b> animales.</p>
   <fieldset><legend>Datos que querés ver en la pantalla</legend><div class="checks">${Object.entries(CAMPOS_MANGA).map(([k,[t]])=>`<label class="check"><input type="checkbox" data-mg="${k}" ${f.campos.includes(k)?'checked':''}> ${t}</label>`).join('')}</div></fieldset>
   ${lista('manga',[{k:'ide',t:'EID',f:r=>`<span class="ide">${verIDE(r.ide)}</span>`},FI.idv('VID'),...f.campos.map(k=>({k:'c_'+k,t:k,f:r=>esc(nf(CAMPOS_MANGA[k][1](r))),o:CAMPOS_MANGA[k][1]}))], f.filas, {vacio:'No hay animales para este trabajo en esta camada.'})}
   <p class="fin">${btn('Bajar archivo para el monitor','bajarManga',{c:'pri',off:!f.filas.length})} ${f.filas.some(r=>!r.ide)?`<span>${nf(f.filas.filter(r=>!r.ide).length)} no tienen caravana electrónica.</span>`:''}</p><p class="nota">En Data Link: poner información en el equipo, datos de vida del animal. Después del trabajo, bajá la sesión y cargala en <a href="#/cargar">Cargar planillas</a>.</p>`; };
function csvManga(){ const f = S.manga, L = [['EID','VID',...f.campos], ...f.filas.map(r=>[verIDE(r.ide), r.idv, ...f.campos.map(k=>{ const v = CAMPOS_MANGA[k][1](r); return typeof v==='number' ? String(Math.round(v*10)/10) : sinAcento(v??''); })])]; return L.map(x=>x.map(v=>/[",\n]/.test(v)?`"${String(v).replace(/"/g,'""')}"`:v).join(',')).join('\r\n'); }

/* ---- Copias y ajustes ---- */
function estadoCopia(){ if(App.demo) return {c:'demo', t:'Datos inventados', html:'Estás viendo datos inventados'}; if(Nube.on) return {c:Nube.est.c, t:Nube.est.t||'Abriendo', html:Nube.sucio?'<a href="#/copias"><b>Hay cambios de este equipo que todavía no subieron.</b></a>':`Datos de la versión del ${Nube.fechaDatos()}`}; if(!App.carpeta) return {c:'mal', t:'Sin carpeta de copias', html:'<a href="#/copias"><b>Falta elegir la carpeta de copias.</b></a> Hoy los datos están solo en este navegador.'}; if(App.carpetaEstado==='permiso') return {c:'mal', t:'Copia en pausa', html:'<a href="#/copias"><b>La copia en la carpeta está en pausa.</b></a> El navegador pide permiso otra vez.'}; if((App.carpetaEstado||'').startsWith('error')) return {c:'mal', t:'Falló la copia', html:`<a href="#/copias"><b>La última copia falló.</b></a> ${esc(App.carpetaEstado)}`}; return {c:'ok', t:'Copia al día', html:`Última copia en la carpeta: ${App.ultimaCopia?`${verFecha(App.ultimaCopia)} a las ${App.ultimaCopia.slice(11,16)}`:'todavía ninguna'}`}; }
function pintarEstado(){ const e = estadoCopia(), n = val("SELECT count(*) FROM pendiente WHERE estado='ABIERTO'"); $('#estado').innerHTML = esApp() ? estadoApp(e) : `<a href="#/copias" class="ec ${e.c}">${e.t}</a>`; $$('.npend').forEach(x=>x.textContent = n||''); document.body.classList.toggle('demo', App.demo); document.body.classList.toggle('lectura', soloMira()); document.body.classList.toggle('admin', Nube.on && !App.demo && Nube.rol==='admin'); document.body.classList.toggle('sinajustes', Nube.on && !App.demo && Nube.rol!=='admin'); document.body.classList.toggle('sinbajar', sinBajar()); }
P.copias = () => { if(Nube.on && !App.demo) return paginaNube(); const e = estadoCopia(), puede = 'showDirectoryPicker' in window; return cab('Copias y seguridad','') + `<div class="dos"><section><h2>Copia automática en una carpeta</h2><p>${e.html}</p><p>Cada vez que cargás o corregís algo se guarda una copia completa, un archivo por día, y se relee para comprobar que quedó bien. Si elegís una carpeta de Google Drive, OneDrive o un pendrive, tenés una segunda copia fuera de esta computadora.</p>
    <p>${App.demo?'':puede?(App.carpeta?`Carpeta: <b>${esc(App.carpeta.name)}</b>. ${App.carpetaEstado==='permiso'?btn('Reactivar la copia','permisoCarpeta',{c:'pri'}):''} ${btn('Cambiar de carpeta','elegirCarpeta')}`:btn('Elegir la carpeta de copias','elegirCarpeta',{c:'pri'})):'Este navegador no permite la copia automática. Abrí el programa con Chrome o Edge.'}</p></section>
   <section><h2>Copia a mano</h2><p>${btn('Bajar una copia de la base','bajarBase')} ${btn('Bajar todo a Excel','todoExcel')}</p><p>El archivo <b>.db</b> es SQLite: lo pueden abrir tu programador, R, Python o cualquier programa de bases de datos.</p><p><label class="btn">Restaurar desde una copia<input type="file" id="restaurar" accept=".db,.sqlite" hidden></label></p></section></div>
   <section><h2>Cargas</h2>${tablaCargas(40)}</section>
   <section><h2>Copias internas</h2><p>Antes de cada carga se guarda cómo estaba la base. ${btn('Ver copias internas','verCopias',{c:'chico'})} ${hayIncluida()&&!App.demo?btn('Volver a la base inicial','volverInicial',{c:'chico'}):''}</p><div id="copiasInt"></div></section>
   <section><h2>Últimos cambios</h2>${tablaCambios(q("SELECT * FROM auditoria WHERE accion='CAMBIO' AND importacion_id IS NULL ORDER BY id DESC LIMIT 30"))||'<p class="vacio">Todavía no hay correcciones a mano.</p>'}</section>`; };
function tablaCargas(n){ const u = ultimaCarga(), f = q('SELECT * FROM importacion ORDER BY id DESC LIMIT ?',[n]); return f.length?`<div class="desliza"><table class="mini ancha"><thead><tr><th>Fecha</th><th>Planilla</th><th>Archivo</th><th class="n">Cargadas</th><th class="n">Ya estaban</th><th class="n">Pendientes</th><th></th></tr></thead><tbody>${f.map(i=>`<tr class="${i.estado==='DESHECHA'?'gris':''}"><td>${verFecha(i.ts)} ${i.ts.slice(11,16)}</td><td>${TIPOS[i.tipo]?TIPOS[i.tipo].nombre:esc(i.tipo)}</td><td>${esc(i.archivo)}</td><td class="n">${nf(i.cargadas)}</td><td class="n">${nf(i.repetidas)}</td><td class="n">${nf(i.pendientes)}</td><td>${i.estado==='DESHECHA'?'Deshecha':u&&u.id===i.id?btn('Deshacer','deshacer',{d:`data-id="${i.id}"`,c:'chico'}):''}</td></tr>`).join('')}</tbody></table></div>`:'<p class="vacio">Todavía no se cargó nada.</p>'; }
P.ajustes = () => Nube.on && !App.demo && Nube.rol!=='admin' ? cab('Ajustes','Las reglas del programa las cambia el administrador.') : cab('Ajustes','Las reglas que usa el programa. Si cambiás un límite, se vuelven a calcular los padres asignados por el programa.') + `<form id="fAjustes" class="form"><label>Tu nombre (queda en el historial de cambios)<input name="usuario" value="${esc(cfg('usuario'))}"></label>
   <label>Días desde la inseminación a partir de los cuales es servicio natural<input type="number" name="limite_ia" min="250" max="320" value="${cfg('limite_ia')}"></label><label>Edad del embrión al implantarlo, en días<input type="number" name="dias_embrion" min="0" max="15" value="${cfg('dias_embrion')}"><small>Con ${cfg('dias_embrion')} días, un parto a menos de ${cfg('limite_ia')-cfg('dias_embrion')} días del implante se toma como hijo del embrión.</small></label>
   <label>Peso al nacer que se considera alto, en kg<input type="number" name="pn_alto" min="20" max="60" value="${cfg('pn_alto')}"></label><label>Motivos de descarte, uno por renglón<textarea name="motivos" rows="8">${esc(cfg('motivos').split('|').join('\n'))}</textarea></label><p>${btn('Guardar ajustes','guardarAjustes',{c:'pri'})}</p></form><p class="nota">Programa versión ${VERSION}. ${Nube.on?'Los datos se guardan en tu nube y solo los ven las personas autorizadas.':'No se conecta a internet ni envía datos a ningún lado.'}</p>`;

/* ---- Ventanas ---- */
function ventana(t, cuerpo, pie){ const d = $('#ventana'); d.innerHTML = `<form method="dialog"><h2>${t}</h2><div class="form">${cuerpo}</div><div class="vmsg"></div><footer>${btn('Cancelar','cerrarV')}${pie}</footer></form>`; if(esApp()) tecladosDe(d); if(!d.open){ d.showModal(); if(esApp()){ const h = $('h2',d); h.tabIndex = -1; h.focus(); } } }
const inp = (n,t,v,o='') => `<label>${t}<input name="${n}" value="${esc(v??'')}" ${o}></label>`;
const datosV = () => Object.fromEntries(new FormData($('#ventana form')));
function confirmar(t, texto, si){ return new Promise(ok => { ventana(t, `<p>${texto}</p>`, btn(si,'siV',{c:'pri'})); App.resp = ok; }); }
function errV(t){ $('#ventana .vmsg').innerHTML = `<p class="aviso-caja mal">${t}</p>`; }
function toast(t){ const e = $('#toast'); e.textContent = t; e.classList.add('on'); clearTimeout(App.tt); App.tt = setTimeout(()=>e.classList.remove('on'), 3500); }

/* ---- Acciones ---- */
const A = {
  ir:(e)=>{ location.hash = e.dataset.h; }, ordenar:e=>{ const s = Listas[e.dataset.l]; if(s.ord===e.dataset.k) s.desc=!s.desc; else { s.ord=e.dataset.k; s.desc=false; } $('#L-'+e.dataset.l).innerHTML = pintarLista(e.dataset.l); },
  pagina:e=>{ Listas[e.dataset.l].pag += +e.dataset.p; const x = $('#L-'+e.dataset.l); x.innerHTML = pintarLista(e.dataset.l); x.scrollIntoView({block:'nearest'}); },
  excel:e=>{ const s = Listas[e.dataset.l]; bajarExcel('Flores Chicas '+s.o.excel, [[s.o.excel, hojaExcel(s.columnas.filter(c=>c.t), s.filas)]]); },
  cargarTipo:e=>{ const t = e.dataset.t, op = {}; for(const o of TIPOS[t].opciones) if(o.def) op[o.k]=true; if(e.dataset.hist) op.crearMadres = true; S.carga = {tipo:t, paso:'archivo', op, padres:{}, sacadas:new Set()}; if(location.hash!=='#/cargar') location.hash = '#/cargar'; else pintar(); },
  cancelarCarga:()=>{ S.carga = null; location.hash==='#/cargar' ? pintar() : location.hash='#/cargar'; },
  modelo:e=>{ const T = TIPOS[e.dataset.t]; bajarExcel('Modelo '+T.nombre.replace(/[()]/g,''), [['Datos', XLSX.utils.aoa_to_sheet([T.campos.filter(c=>!/viejas/.test(c.label)).map(c=>c.label.replace(/ \(si.*\)/,''))])]]); },
  analizar:()=>{ const c = S.carga, T = TIPOS[c.tipo]; c.error = null; const falta = T.campos.filter(x=>x.req && !c.mapa.includes(x.k) && !(x.k==='fecha' && c.op.fecha)); if(falta.length) c.error = `Falta decir qué columna es: ${falta.map(f=>f.label).join(', ')}${falta.some(f=>f.k==='fecha')&&T.opciones.some(o=>o.k==='fecha')?', o poner la fecha del trabajo arriba':''}.`;
    else if(T.opciones.some(o=>o.req && !c.op[o.k])) c.error = 'Elegí qué medición es.'; else if(!c.mapa.some(m=>['ide','idv','nombre'].includes(m))) c.error = 'Falta decir qué columna tiene la caravana (IDE o IDV).';
    if(!c.error){ c.crudas = crudasDe(c); if(!c.crudas.length) c.error = 'No hay filas con datos debajo de los encabezados.'; } if(c.error) return pintar();
    const enc = c.hojas[c.hoja].filas[c.enc]; c.op.d1904 = c.hojas[c.hoja].d1904||undefined; enc.forEach((h,i)=>{ if(norm(h)) App.db.run('INSERT INTO alias_columna VALUES(?,?,?) ON CONFLICT DO UPDATE SET campo=excluded.campo',[c.tipo, norm(h), c.mapa[i]||'']); }); reanalizar(); c.paso = 'revisar'; c.ver = null; pintar(); },
  verNivel:e=>{ S.carga.ver = e.dataset.k; S.carga.pag = 0; pintar(); }, pagRev:e=>{ S.carga.pag = (S.carga.pag||0)+ +e.dataset.p; pintar(); },
  abrirFila:e=>{ const n = +e.dataset.n; S.carga.abierta = S.carga.abierta===n?null:n; pintar(true); },
  guardarFila:e=>{ const c = S.carga, n = +e.dataset.n, r = c.crudas.find(x=>x.fila===n); r.datos = {...r.datos}; for(const i of $$('[data-ed]', e.closest('.fr-ed'))) r.datos[i.dataset.ed] = i.value.trim()||null; c.abierta = null; reanalizar(); pintar(true); },
  sugerencia:e=>{ const c = S.carga, r = c.crudas.find(x=>x.fila===+e.dataset.n); r.datos = {...r.datos, [e.dataset.k]:e.dataset.v||null}; reanalizar(); pintar(true); },
  omitirFila:e=>{ const c = S.carga, r = c.ctx.filas.find(x=>x.n===+e.dataset.n); if(r.nivel==='aviso'){ c.sacadas.add(r.n); reanalizar(); toast(`La fila ${r.n} no se va a cargar`); } else r.omitir = !r.omitir; pintar(true); },
  confirmar:async e=>{ const c = S.carga; e.disabled = true; e.textContent = 'Cargando…'; await new Promise(r=>setTimeout(r,30)); try { if(!App.demo) await Disco.copiar('antes de cargar '+c.archivo); c.res = aplicarCarga(c.ctx, {archivo:c.archivo, hoja:c.hojas?c.hojas[c.hoja].nombre:null, padres:c.padres, pendientesPrevios:c.pendIds}); await cambio(); c.paso = 'listo'; c.ctx = null; pintar(); } catch(err){ console.error(err); toast('No se cargó nada: '+err.message); pintar(); } },
  deshacer:async e=>{ const id = +e.dataset.id, i = q1('SELECT * FROM importacion WHERE id=?',[id]), post = cambiosPosteriores(id); if(!await confirmar('Deshacer la carga', `Se saca todo lo que entró con <b>${esc(i.archivo)}</b> (${nf(i.cargadas)} filas) y la base vuelve a como estaba antes.${post?` Ojo: después corregiste a mano ${nf(post)} datos de esos animales y también se pierden.`:''}`, 'Deshacer la carga')) return; try { if(!App.demo) await Disco.copiar('antes de deshacer '+i.archivo); deshacerCarga(id); await cambio(); if(S.carga) S.carga = null; toast('Carga deshecha'); } catch(err){ toast(err.message); } pintar(); },
  revisarPend:e=>{ const g = gruposPend()[+e.dataset.i], f = q("SELECT * FROM pendiente WHERE estado='ABIERTO' AND tipo=? AND opciones=? ORDER BY id",[g.tipo,g.opciones]); S.carga = {tipo:g.tipo, op:JSON.parse(g.opciones), padres:{}, sacadas:new Set(), archivo:'Filas pendientes', crudas:f.map((x,i)=>({fila:i+1, datos:JSON.parse(x.datos)})), pendIds:f.map(x=>x.id), paso:'revisar'}; reanalizar(); location.hash = '#/cargar'; },
  descartarPend:async e=>{ const g = gruposPend()[+e.dataset.i]; if(!await confirmar('Descartar pendientes','Estas filas no se van a cargar. Quedan guardadas en la base como descartadas.','Descartar')) return; for(const x of q("SELECT id FROM pendiente WHERE estado='ABIERTO' AND tipo=? AND opciones=?",[g.tipo,g.opciones])) upd('pendiente',x.id,{estado:'DESCARTADO'}); await cambio(); pintar(); },
  manga:e=>{ S.manga = {anio:S.toros.anio, t:e.dataset.t}; location.hash = '#/manga'; }, bajarManga:()=>descargar(`Manga ${S.manga.t} ${hoy()}.csv`, csvManga(), 'text/csv'),
  vistoCorte:()=>{ Marca.olvidar(); pintar(); },
  vistoCorr:()=>{ App.corregido = App.avisoT = null; pintar(true); },
  cerrarV:()=>{ $('#ventana').close(); if(App.resp){ App.resp(false); App.resp = null; } }, siV:()=>{ $('#ventana').close(); if(App.resp){ App.resp(true); App.resp = null; } },
  editar:e=>{ const a = q1('SELECT a.*,m.idv madre,coalesce(s.nombre,s.idv) padre,p.id pid,p.es_embrion FROM animal a LEFT JOIN animal m ON m.id=a.madre_id LEFT JOIN animal s ON s.id=a.padre_id LEFT JOIN parto p ON p.cria_id=a.id WHERE a.id=?',[+e.dataset.id]);
    ventana('Corregir datos de '+esc(a.nombre||a.idv||'este ternero'), inp('idv','IDV',a.idv)+inp('ide','IDE (caravana electrónica)',verIDE(a.ide))+inp('nombre','Nombre (toros padres)',a.nombre)+`<label>Sexo<select name="sexo"><option value=""></option><option value="M" ${a.sexo==='M'?'selected':''}>Macho</option><option value="H" ${a.sexo==='H'?'selected':''}>Hembra</option></select></label>`+inp('fecha_nac','Nacimiento (día/mes/año)',verFecha(a.fecha_nac))+inp('peso_nac','Peso al nacer',nf(a.peso_nac,2))+inp('madre','Madre (IDV)',a.madre)+inp('padre','Padre (nombre, IDV o "servicio natural")',a.padre||(a.padre_sn&&a.pid?'servicio natural':''),'list="dlPadres"')+`<datalist id="dlPadres">${q("SELECT nombre FROM animal WHERE nombre IS NOT NULL AND sexo='M'").map(x=>`<option value="${esc(x.nombre)}">`).join('')}</datalist>`+(a.sexo==='M'?inp('origen','Origen (Propio, Externo o Intermedio)',a.origen)+inp('recomendacion','Recomendación',a.recomendacion):'')+`<label>Observaciones<textarea name="obs" rows="2">${esc(a.obs)}</textarea></label>`, btn('Guardar corrección','guardarEd',{c:'pri',d:`data-id="${a.id}"`})); },
  guardarEd:async e=>{ const id = +e.dataset.id, d = datosV(), a = q1('SELECT * FROM animal WHERE id=?',[id]), ix = indice(), f = leerFecha(d.fecha_nac), i = leerIDE(d.ide), v = leerIDV(d.idv), p = leerNum(d.peso_nac), c = {};
    if(f.err||i.err) return errV(f.err||i.err); if(p.txt) return errV('El peso no es un número'); if(v.v && ix.idv.has(v.v) && porIDV(ix,v.v,d.sexo)!==id && ix.a.get(porIDV(ix,v.v,d.sexo)).sexo===(d.sexo||null)) return errV(`El IDV ${v.v} ya es de otro animal`); if(i.v && ix.ide.has(i.v) && ix.ide.get(i.v)!==id) return errV(`Esa caravana ya es de ${ix.a.get(ix.ide.get(i.v)).idv}`); if(!v.v && a.idv) return errV('El IDV no puede quedar vacío'); if(f.v && f.v>hoy()) return errV('La fecha de nacimiento todavía no llegó');
    Object.assign(c, {idv:v.v, nombre:d.nombre.trim()||null, sexo:d.sexo||null, fecha_nac:f.v, peso_nac:p.v, obs:d.obs.trim()||null}); if('recomendacion' in d){ c.recomendacion = d.recomendacion.trim()||null; c.origen = d.origen.trim()||null; }
    let manual = false, recalc = false; const madre = leerIDV(d.madre).v; if(madre){ const m = porIDV(ix, madre, 'H'); if(!m) return errV(`No encuentro a la madre ${madre}${parecidos(madre,ix).length?'. ¿Será '+parecidos(madre,ix).join(' o ')+'?':''}`); if(ix.a.get(m).sexo==='M') return errV(`${madre} es macho`); if(m===id) return errV('No puede ser su propia madre'); c.madre_id = m; } else c.madre_id = null;
    const pt = d.padre.trim(); if(!pt){ c.padre_id = null; c.padre_sn = 0; } else { const r = buscarPadre(pt, pt, ix); if(r.nuevo) return errV(`No encuentro al padre "${esc(pt)}". Cargalo primero en Fichas sueltas y toros padres.`); c.padre_id = r.sn?null:r.id; c.padre_sn = r.sn?1:0; } manual = c.padre_id!==a.padre_id || c.madre_id!==a.madre_id || (c.padre_sn!==a.padre_sn && !!pt);
    const pid = val('SELECT id FROM parto WHERE cria_id=?',[id]); transaccion(()=>{ upd('animal',id,c); if(i.v!==a.ide){ if(i.v) cambiarIDE(id,i.v,'Corregido a mano'); else { upd('animal',id,{ide:null}); ins('ide_historial',{animal_id:id,ide_anterior:a.ide,ide_nueva:null,fecha:hoy(),motivo:'Se quitó a mano'}); } } if(pid){ const pc = {}; if(f.v) pc.fecha = f.v; if(manual){ pc.padre_regla = 'MANUAL'; pc.alerta = null; const pa = q1('SELECT * FROM parto WHERE id=?',[pid]); /* le pusieron la madre que faltaba: el padre sale de la inseminación de ella */ if(pa.padre_regla==='SIN_MADRE' && c.madre_id && !pt){ pc.padre_regla = null; recalc = true; } if(!pa.es_embrion && c.madre_id!==a.madre_id) pc.parida_id = c.madre_id; } upd('parto',pid,pc); if(recalc) asignarPadre(pid); if(!manual && f.v && f.v!==a.fecha_nac) asignarPadre(pid); } });
    $('#ventana').close(); await cambio(); toast('Corrección guardada'); pintar(true); },
  noEsDeElla:async e=>{ const p = q1('SELECT p.*,a.idv cria,m.idv vaca FROM parto p JOIN animal a ON a.id=p.cria_id JOIN animal m ON m.id=p.parida_id WHERE p.id=?',[+e.dataset.p]); if(!p || !await confirmar(`${esc(p.cria||'El ternero')} no es de ${esc(p.vaca)}`, 'El ternero queda sin madre y sin padre hasta que le cargues la madre verdadera. Se puede volver atrás.','Sacarle la madre')) return; $('#ventana').close(); transaccion(()=>sacarMadre(p, `La planilla decía madre ${p.vaca}, pero se corrigió a mano. Falta cargarle la madre verdadera`)); await cambio(); toast('Listo, quedó sin madre'); pintar(true); },
  sonMellizos:async e=>{ transaccion(()=>{ const o = doblesOk(); o.add(e.dataset.k); setCfg('dobles_ok',[...o].join(',')); }); await cambio(); toast('Listo, quedan los dos'); pintar(true); },
  devolverMadre:async e=>{ const pid = +e.dataset.p, m = madreSacada(pid), p = q1('SELECT * FROM parto WHERE id=?',[pid]); transaccion(()=>{ const o = doblesOk(); o.add(m.id+':'+p.fecha.slice(0,4)); setCfg('dobles_ok',[...o].join(','));
      const vuelve = (t,id,cs) => { const o = {}; for(const x of q("SELECT antes FROM auditoria WHERE tabla=? AND registro_id=? AND accion='CAMBIO' ORDER BY id DESC",[t,id]).map(x=>JSON.parse(x.antes))){ if((t==='parto'?x.parida_id:x.madre_id)){ for(const c of cs) if(c in x) o[c] = x[c]; break; } } upd(t,id,o); }; vuelve('parto',pid,['parida_id','servicio_id','dias_gestacion','padre_regla','alerta']); vuelve('animal',p.cria_id,['madre_id','padre_id','padre_sn']); }); await cambio(); toast(`Volvió a figurar con ${m.idv}`); pintar(true); },
  baja:e=>ventana('Registrar baja','<label>Motivo<select name="motivo"><option>Muerte</option><option>Venta</option><option>Descarte</option></select></label>'+inp('fecha','Fecha (día/mes/año)',verFecha(hoy()))+inp('detalle','Detalle')+'<p>El animal no se borra: queda en el historial con su motivo.</p>', btn('Registrar baja','guardarBaja',{c:'pri',d:`data-id="${e.dataset.id}"`})),
  guardarBaja:async e=>{ const d = datosV(), f = leerFecha(d.fecha); if(f.err||!f.v) return errV(f.err||'Falta la fecha'); if(f.v>hoy()) return errV('Esa fecha todavía no llegó'); upd('animal',+e.dataset.id,{baja_fecha:f.v,baja_motivo:d.motivo,baja_detalle:d.detalle.trim()||null}); $('#ventana').close(); await cambio(); toast('Baja registrada'); pintar(true); },
  anularBaja:async e=>{ upd('animal',+e.dataset.id,{baja_fecha:null,baja_motivo:null,baja_detalle:null}); await cambio(); toast('Baja anulada'); pintar(true); },
  nuevoParto:()=>ventana('Agregar un parto', inp('fecha','Fecha (día/mes/año)',verFecha(hoy()))+inp('ide','IDE del ternero')+inp('idv','IDV (si lo dejás vacío se arma solo)')+'<label>Sexo<select name="sexo"><option value=""></option><option value="M">Macho</option><option value="H">Hembra</option></select></label>'+inp('peso','Peso al nacer')+inp('madre','Madre (IDV)')+inp('rodeo','Rodeo')+'<label>Equipo<select name="equipo"><option></option><option>Flores Chicas</option><option>Santa Clara</option></select></label>'+inp('dificultad','Dificultad de parto')+inp('obs','Observaciones')+inp('muerte','Fecha de muerte (si murió)'), btn('Guardar parto','guardarParto',{c:'pri'})),
  guardarParto:async e=>{ const ctx = analizar('partos',[{fila:1,datos:datosV()}],{}), r = ctx.filas[0]; if(r.nivel==='error') return errV(r.msgs.filter(m=>m.n==='error').map(m=>esc(m.t)).join('<br>')+(r.sug.length?'<br>'+r.sug.map(s=>esc(s.texto)).join(' '):'')); if(r.repetida) return errV('Ese parto ya está cargado'); const av = r.msgs.filter(m=>m.n==='aviso'); if(av.length && !e.dataset.ok){ errV('Revisá esto y guardá de nuevo si está bien:<br>'+av.map(m=>esc(m.t)).join('<br>')); e.dataset.ok = 1; return; } aplicarCarga(ctx,{archivo:'Parto cargado a mano'}); $('#ventana').close(); await cambio(); toast('Parto guardado'); pintar(); },
  guardarAjustes:async()=>{ const d = Object.fromEntries(new FormData($('#fAjustes'))), l0 = cfg('limite_ia')+cfg('dias_embrion'); if(!(+d.limite_ia>=250 && +d.limite_ia<=320) || !(+d.dias_embrion>=0 && +d.dias_embrion<=15) || !(+d.pn_alto>0)) return toast('Revisá los números'); d.motivos = d.motivos.split('\n').map(x=>x.trim()).filter(Boolean).join('|'); transaccion(()=>{ for(const k in d) setCfg(k, d[k].trim()); App.usuario = cfg('usuario'); if(l0!==cfg('limite_ia')+cfg('dias_embrion')) for(const p of q("SELECT id FROM parto WHERE coalesce(padre_regla,'') NOT IN('ARCHIVO','MANUAL')")) asignarPadre(p.id); }); await cambio(); toast('Ajustes guardados'); pintar(); },
  elegirCarpeta:async()=>{ try { const h = await showDirectoryPicker({id:'copias', mode:'readwrite'}); App.carpeta = h; await Disco.poner('carpeta', h); App.carpetaEstado = null; await guardar(); toast(App.carpetaEstado==='ok'?'Copia guardada y comprobada':'No se pudo guardar la copia'); } catch(e){ if(e.name!=='AbortError') toast(e.message); } pintarEstado(); pintar(); },
  permisoCarpeta:async()=>{ if(await App.carpeta.requestPermission({mode:'readwrite'})==='granted'){ App.carpetaEstado = null; await guardar(); } pintarEstado(); pintar(); },
  bajarBase:()=>descargar(`FloresChicas_${hoy()}.db`, exportar()), todoExcel:()=>{ const h = []; for(const [n,s] of [['Animales',"SELECT a.idv IDV,a.ide IDE,a.nombre Nombre,a.tipo Tipo,a.origen Origen,a.sexo Sexo,a.fecha_nac Nacimiento,a.peso_nac 'Peso al nacer',m.idv Madre,coalesce(s.nombre,s.idv,CASE WHEN a.padre_sn=1 THEN 'Servicio natural' END) Padre,a.baja_fecha Baja,a.baja_motivo 'Motivo de baja',a.recomendacion 'Recomendación',a.obs Observaciones FROM animal a LEFT JOIN animal m ON m.id=a.madre_id LEFT JOIN animal s ON s.id=a.padre_id"],['Partos',"SELECT a.idv 'Ternero',p.fecha Fecha,x.idv 'Vaca que parió',p.equipo Equipo,p.rodeo Rodeo,p.dificultad Dificultad,p.obs Observaciones,p.es_embrion 'Embrión',p.dias_gestacion 'Días de gestación',p.padre_regla 'Padre asignado por',p.alerta Alerta FROM parto p JOIN animal a ON a.id=p.cria_id LEFT JOIN animal x ON x.id=p.parida_id"],['Servicios',"SELECT a.idv Vaca,s.fecha Fecha,s.tipo Tipo,coalesce(t.nombre,t.idv) Padre,d.idv Donante,s.lote Lote,s.inseminador Inseminador,s.cc 'Condición corporal',s.obs Observaciones FROM servicio s JOIN animal a ON a.id=s.vaca_id LEFT JOIN animal t ON t.id=s.padre_id LEFT JOIN animal d ON d.id=s.donante_id"],['Evaluaciones','SELECT a.idv IDV,e.etapa Etapa,e.resultado Resultado,e.motivo Motivo,e.fecha Fecha,e.obs Observaciones FROM evaluacion e JOIN animal a ON a.id=e.animal_id'],['Mediciones','SELECT a.idv IDV,m.numero "Medición",m.fecha Fecha,m.peso Peso,m.ce CE,m.altura Altura,m.docilidad Docilidad,m.obs Observaciones FROM medicion m JOIN animal a ON a.id=m.animal_id'],['Calidad seminal','SELECT a.idv IDV,s.fecha Fecha,s.concentracion "Concentración",s.movilidad Movilidad,s.motilidad Motilidad,s.ce CE,s.obs Observaciones FROM seminal s JOIN animal a ON a.id=s.animal_id'],['Servicio de toros','SELECT a.idv IDV,s.fecha Fecha,s.lote Lote,s.obs Observaciones FROM servicio_toro s JOIN animal a ON a.id=s.animal_id'],['Ecografías','SELECT a.idv Vaca,e.fecha Fecha,e.prenada "Preñada",e.dias "Días",e.detalle Detalle,e.lote Lote,e.obs Observaciones FROM ecografia e JOIN animal a ON a.id=e.vaca_id'],['Cambios de caravana','SELECT a.idv IDV,h.ide_anterior "IDE anterior",h.ide_nueva "IDE nueva",h.fecha Fecha,h.motivo Motivo FROM ide_historial h JOIN animal a ON a.id=h.animal_id']]){ const r = App.db.exec(s)[0]; h.push([n, XLSX.utils.aoa_to_sheet(r?[r.columns,...r.values]:[['Sin datos']])]); } bajarExcel('Flores Chicas base completa '+hoy(), h); },
  volverInicial:async()=>{ if(!await confirmar('Volver a la base inicial','La base queda como vino con el programa y se pierde lo que hayas cargado o corregido después. Antes se guarda una copia interna de la actual.','Volver a la base inicial')) return; await reemplazar(await baseIncluida()); },
  verCopias:async()=>{ const k = (await Disco.copias()).sort().reverse(); $('#copiasInt').innerHTML = k.length?`<ul class="linea">${k.map(x=>`<li>${esc(verFecha(x)+' '+x.slice(11,16)+', '+x.split(' · ')[1])} ${btn('Volver a esta','volverCopia',{d:`data-k="${esc(x)}"`,c:'chico'})}</li>`).join('')}</ul>`:'<p class="vacio">Todavía no hay copias internas.</p>'; },
  volverCopia:async e=>{ const k = e.dataset.k; if(!await confirmar('Volver a una copia anterior','La base queda como estaba en ese momento. La versión actual se guarda antes como copia interna.','Volver a esa copia')) return; await reemplazar(await Disco.leerCopia(k)); },
  demo:()=>{ App.demoAntes = App.db; App.demo = true; App.db = abrirBase(); App.ix = null; revCache = {}; for(const k in S) delete S[k]; App.usuario = 'Ejemplo'; armarDemo(); location.hash = '#/inicio'; pintar(); },
  salirDemo:()=>{ App.db.close(); App.db = App.demoAntes; App.demo = false; App.ix = null; revCache = {}; for(const k in S) delete S[k]; App.usuario = Nube.correo || cfg('usuario'); location.hash = '#/inicio'; pintar(); }
};
/* La base de la cabaña viaja comprimida dentro del programa. Se carga sola únicamente si todavía no hay ningún animal. */
async function baseIncluida(){ const t = $('#base').textContent.trim(); if(!t) return null; const z = Uint8Array.from(atob(t), c=>c.charCodeAt(0)); return new Uint8Array(await new Response(new Blob([z]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()); }
const hayIncluida = () => !!$('#base') && !!$('#base').textContent.trim();
async function reemplazar(bytes){ try { const n = abrirBase(bytes); if(Nube.on && n.exec("SELECT count(*) FROM importacion WHERE estado='INICIAL'")[0].values[0][0] && !n.exec("SELECT count(*) FROM config WHERE clave='correcciones'")[0].values[0][0]) throw new Error('esa copia es anterior a las correcciones del 25/12. Abrí el programa de la PC y bajá una copia nueva.'); await Disco.copiar('antes de restaurar'); App.db.close(); App.db = n; App.ix = null; App.usuario = cfg('usuario'); App.corregido = typeof corregirBase==='function' ? corregirBase() : null; for(const k in S) delete S[k]; await cambio(); toast('Base restaurada'); location.hash = '#/inicio'; pintar(); if(Nube.on){ Nube.espera = undefined; clearTimeout(Nube.reloj); Nube.sincronizar(); } } catch(e){ toast('No se restauró: '+(/not a database|malformed/.test(e.message)?'ese archivo no es una base de este programa.':e.message)); } }

/* ---- Arranque ---- */
function pintar(quieto){ document.body.classList.remove('abriendo'); const [ , pag='inicio', sub, x] = (location.hash||'#/inicio').split('/'); const y = scrollY, f = P[pag] ? pag : 'inicio'; if(!document.body.classList.contains('cerrado')) $('#pagina').innerHTML = (esApp()&&T[f]||P[f])(sub ? decodeURIComponent(sub) : undefined, x); if(document.body.classList.contains('cerrado')) return; $$('#menu a').forEach(a => a.classList.toggle('on', a.getAttribute('href')==='#/'+f)); pintarEstado(); barraApp(f, sub); if(quieto) scrollTo(0,y); else scrollTo(0,0); }
document.addEventListener('click', e => { const b = e.target.closest('[data-a]'); if(b && !b.disabled){ e.preventDefault(); if(ESCRIBE.has(b.dataset.a) && soloMira()) return toast('Este equipo está solo para mirar'); Promise.resolve(A[b.dataset.a](b)).catch(err=>{ console.error(err); toast('Algo falló: '+err.message); }); } });
document.addEventListener('change', e => { const t = e.target, d = t.dataset;
  if(d.f && t.type!=='search'){ const [p,k] = d.f.split('.'); S[p][k] = t.value; pintar(true); }
  else if(d.c){ const c = S.carga; if(d.c==='hoja'){ c.hoja = +t.value; elegirHoja(c); } else { c.enc = Math.max(0, t.value-1); c.mapa = mapear(c.hojas[c.hoja].filas[c.enc]||[], c.tipo, TIPOS[c.tipo].campos); } pintar(true); }
  else if(d.m!==undefined){ const m = S.carga.mapa; if(t.value){ const j = m.indexOf(t.value); if(j>=0) m[j]=''; } m[+d.m] = t.value; pintar(true); }
  else if(d.o){ S.carga.op[d.o] = t.type==='checkbox'?t.checked:t.value; }
  else if(d.pn){ const [a,i] = t.value.split(':'); S.carga.padres[d.pn] = {accion:a, id:i?+i:undefined}; }
  else if(d.mg){ const c = S.manga.campos; t.checked ? c.push(d.mg) : c.splice(c.indexOf(d.mg),1); const o = Object.keys(CAMPOS_MANGA); c.sort((a,b)=>o.indexOf(a)-o.indexOf(b)); pintar(true); }
  else if(t.id==='archivo' && t.files[0]) recibirArchivo(t.files[0]);
  else if(t.id==='restaurar' && t.files[0]){ const f = t.files[0]; confirmar('Restaurar una copia',`La base actual se reemplaza por <b>${esc(f.name)}</b>. Antes se guarda una copia interna de la actual.`,'Restaurar').then(async ok => { if(ok) reemplazar(new Uint8Array(await f.arrayBuffer())); t.value=''; }); } });
let tEsc; document.addEventListener('input', e => { const d = e.target.dataset; if(d.f && e.target.type==='search'){ clearTimeout(tEsc); tEsc = setTimeout(()=>{ const [p,k] = d.f.split('.'); S[p][k] = e.target.value; const pos = e.target.selectionStart; if(esApp() && e.target.isConnected) return pintarMenosFiltros(); pintar(true); const n = $(`[data-f="${d.f}"]`); if(n){ n.focus(); n.setSelectionRange(pos,pos); } }, 250); }
  if(e.target.id==='buscar') buscar(e.target.value); });
const COL_HALLAR = "SELECT a.id,a.idv,a.ide,a.nombre,a.sexo,a.fecha_nac,a.baja_motivo,a.tipo,(a.ide IS NOT NULL AND a.baja_motivo IS NULL AND a.baja_fecha IS NULL) activo,coalesce(s.nombre,s.idv) padre FROM animal a LEFT JOIN animal s ON s.id=a.padre_id";
const unAnimal = id => q1(COL_HALLAR+' WHERE a.id=?',[+id]);
/* Encuentra por IDV con o sin guion, por caravana (también las anteriores) o por nombre.
   Con números solos alcanza, aunque el IDV tenga letras (se ignoran). Primero salen los animales con caravana activa. */
function hallar(t, max=12){ t = t.trim(); const jun = t.toUpperCase().replace(/[^0-9A-ZÑ]/g,''), num = /^[\d\s-]+$/.test(t) ? jun : '', y = num.slice(0,2), r = num.slice(2), con = fin => ['','[A-ZÑ]','[A-ZÑ][A-ZÑ]'].map(l=>`a.idv GLOB '${y}-${l}${r}${fin}'`).join(' OR ');
  return q(`${COL_HALLAR} WHERE a.idv LIKE ?1 OR upper(a.nombre) LIKE ?1 ${r?'OR '+con('*'):''} ${!num&&jun.length>=5?`OR replace(a.idv,'-','') LIKE '${jun}%'`:''} ${num.length>=4?`OR a.ide LIKE '%${num}%' OR a.id IN(SELECT animal_id FROM ide_historial WHERE ide_anterior LIKE '%${num}%')`:''}
    ORDER BY replace(coalesce(a.idv,''),'-','')='${jun}' DESC, ${num?`activo DESC, a.idv LIKE '%-${num}' DESC, ${r?`(${con('')}) DESC,`:''}`:''} a.nombre IS NULL, length(a.idv), a.fecha_nac DESC LIMIT ${max}`,[`%${t.toUpperCase()}%`]); }
function buscar(t){ const r = $('#resultados'); if(t.trim().length<2){ r.hidden = true; return; } const f = hallar(t);
  r.innerHTML = f.length?f.map(a=>`<a href="#/ficha/${a.id}"><b>${esc(a.nombre||a.idv||'sin IDV')}</b> ${a.nombre?esc(a.idv||''):''} <span>${a.sexo==='M'?'macho':a.sexo==='H'?'hembra':''}${a.fecha_nac?', '+a.fecha_nac.slice(0,4):''}${a.baja_motivo?', '+a.baja_motivo.toLowerCase():''}</span></a>`).join(''):'<p>No encontré ningún animal.</p>'; r.hidden = false; }
document.addEventListener('keydown', e => { if(e.target.id==='buscar'){ if(e.key==='Enter'){ const a = $('#resultados a'); if(a){ e.preventDefault(); e.target.blur(); location.hash = a.getAttribute('href'); } } if(e.key==='Escape') $('#resultados').hidden = true; } if(e.key==='Enter' && e.target.closest('#ventana') && e.target.tagName==='INPUT') e.preventDefault(); });
document.addEventListener('focusin', e => { if(!e.target.closest('.busca')) $('#resultados').hidden = true; });
$('#ventana').addEventListener('cancel', () => { if(App.resp){ App.resp(false); App.resp = null; } });
addEventListener('hashchange', () => { $('#resultados').hidden = true; $('#buscar').value = ''; if($('#ventana').open) $('#ventana').close(); alNavegar(); });
for(const ev of ['dragover','drop']) document.addEventListener(ev, e => { e.preventDefault(); if(ev==='drop' && e.target.closest('#soltar') && e.dataTransfer.files[0]) recibirArchivo(e.dataTransfer.files[0]); });

async function arrancar(){
  try {
    const libre = await new Promise(ok => { if(!navigator.locks) return ok(true); navigator.locks.request('flores-chicas-abierto', {ifAvailable:true}, l => { ok(!!l); return l ? new Promise(()=>{}) : null; }); });
    if(!libre){ document.body.classList.remove('abriendo'); $('#pagina').innerHTML = cab('El programa ya está abierto','Está abierto en otra pestaña o ventana. Usá esa, para que no se pisen los datos.'); return; }
    App.SQL = await initSqlJs({wasmBinary:Uint8Array.from(atob($('#wasm').textContent.trim()), c=>c.charCodeAt(0))});
    await Disco.abrir(); if(navigator.storage && navigator.storage.persist) navigator.storage.persist(); App.cortado = Marca.leer();
    const b = await Disco.leer('actual'); App.db = abrirBase(b);
    if(!val('SELECT count(*) FROM animal') && hayIncluida()){ $('#pagina').innerHTML = '<p class="vacio">Cargando los datos de la cabaña…</p>'; App.db.close(); App.db = abrirBase(await baseIncluida()); await guardar();
      App.avisoT = 'Los datos de la cabaña ya están cargados'; App.corregido = [`${nf(val('SELECT count(*) FROM parto'))} partos, ${nf(val('SELECT count(*) FROM servicio'))} inseminaciones, ${nf(val('SELECT count(*) FROM medicion'))} mediciones y ${nf(val('SELECT count(*) FROM seminal'))} análisis de semen.`, 'Falta un paso tuyo: elegir la carpeta de copias, en Copias y seguridad.']; } App.usuario = cfg('usuario');
    App.carpeta = await Disco.leer('carpeta') || null; App.ultimaCopia = await Disco.leer('ultimaCopia') || null;
    if(App.carpeta) App.carpetaEstado = (await App.carpeta.queryPermission({mode:'readwrite'}))==='granted' ? 'ok' : 'permiso';
    if(b && val('SELECT count(*) FROM animal') && !(cfg('correcciones')||'').includes(CORRECCIONES[CORRECCIONES.length-1].id)){ await Disco.copiar('antes de las correcciones de la versión '+VERSION); App.corregido = corregirBase(); await guardar(); }
    pintar();
  } catch(e){ console.error(e); document.body.classList.remove('abriendo'); $('#pagina').innerHTML = cab('No pude abrir la base', esc(e.message)) + '<p>Tus copias siguen guardadas. No borres los datos del navegador y avisame qué dice este mensaje.</p>'; }
}

/* ================= Nube: ingreso, bajada y subida de versiones =================
   Cada equipo tiene la base completa. Con internet baja la última versión; si acá hubo cambios, los sube como versión nueva. */
Nube = { on:!!(window.CONFIG && CONFIG.SUPABASE_URL && window.supabase), sb:null, clave:null, rol:null, correo:null, meta:null, sucio:null, est:{c:'',t:''}, ocupado:false, conflicto:null, aviso:null,
  crear(){ const u = new URL(String(CONFIG.SUPABASE_URL).trim()).origin; this.url = u; this.clave = 'sb-'+new URL(u).hostname.split('.')[0]+'-auth-token'; this.sb = supabase.createClient(u, String(CONFIG.SUPABASE_ANON_KEY).trim(), {auth:{storageKey:this.clave}}); },
  hayIngreso(){ try { return !!localStorage.getItem(this.clave); } catch(e){ return false; } },
  estado(c, t){ this.est = {c, t}; pintarEstado(); const z = $('#nube-est'); if(z) z.innerHTML = detalleNube(); },
  fechaDatos(){ const f = this.meta && this.meta.creado; if(!f) return ''; const d = new Date(f), p = n=>String(n).padStart(2,'0'); return `${p(d.getDate())}/${p(d.getMonth()+1)} ${p(d.getHours())}:${p(d.getMinutes())}`; },
  quieto(){ if(this.conflicto) this.estado('mal','Hay dos versiones'); else if(!this.hayIngreso()) this.estado('mal','Ingresar'); else if(this.sucio) this.estado('mal', navigator.onLine?'Falta subir cambios':'Sin internet, falta subir'); else if(!navigator.onLine) this.estado('sin', 'Sin internet. Datos del '+this.fechaDatos()); else this.estado('ok','Al día'); },
  /* Guarda en el disco el cambio y la marca de "falta subir" juntos: si se corta la luz en el medio, no queda uno sin el otro. */
  async anotar(b){ this.sucio = {n:(this.sucio?this.sucio.n:0)+1, aud:this.sucio?this.sucio.aud:(this.meta&&this.meta.aud)||0, marca:Math.random()}; const w = Disco.varios({actual:b, sucio:this.sucio}); this.quieto(); await w; this.programar(this.espera ?? 12000); },
  programar(ms){ clearTimeout(this.reloj); this.reloj = setTimeout(()=>this.sincronizar(), ms); },
  /* no se cambian los datos mientras hay una ventana abierta o una planilla a medio cargar */
  enUso(){ return $('#ventana').open || !!($('#fPersonas') && $('#fPersonas').correos.value.trim()) || !!(S.carga && S.carga.paso && S.carga.paso!=='listo'); },
  async sincronizar(){
    if(!this.on || App.demo) return; if(this.ocupado){ this.otra = true; return; } if(!this.hayIngreso() || !navigator.onLine) return this.quieto();
    this.ocupado = true; let error = null;
    try {
      const {data:s} = await this.sb.auth.getSession(); if(!s.session){ if(!this.hayIngreso()) return pantallaIngreso('Tu sesión venció. Ingresá de nuevo.'); throw new Error('red'); }
      this.correo = s.session.user.email; const r = await this.sb.rpc('cabana_rol');
      if(r.error){ if(/PGRST202|Could not find/i.test((r.error.code||'')+r.error.message)) throw new Error('Falta correr la migración 06 en Supabase'); throw r.error; }
      if(!r.data){ const n = await this.sb.auth.mfa.getAuthenticatorAssuranceLevel().catch(()=>({})); /* ante la duda, afuera */ if(n.data && n.data.nextLevel==='aal2' && n.data.currentLevel!=='aal2') return pantallaCodigo(); return await this.sinPermiso(); }
      if(this.rol!==r.data){ this.rol = r.data; await Disco.poner('rol', this.rol); refrescar(); }
      const q1v = await this.sb.from('cabana_versiones').select('version,ruta,sha256,bytes,resumen,autor_correo,creado').order('version',{ascending:false}).limit(1); if(q1v.error) throw q1v.error;
      const v = q1v.data[0], mia = this.meta ? this.meta.version : 0;
      if(v && v.version>mia){ if(this.sucio){ this.conflicto = v; refrescar(); } else if(this.enUso()) this.programar(15000); else await this.bajar(v); }
      else if(this.sucio && puedeCargar() && val('SELECT count(*) FROM animal')) await this.subir(mia);
      else if(!v && !val('SELECT count(*) FROM animal')) refrescar();
    } catch(e){ error = e; }
    finally { this.ocupado = false; this.intento = true; if(error){ const red = /red|fetch|network|load failed|timeout/i.test(error.message||''); console.warn('nube', error); red ? this.estado('sin','Sin conexión. Datos del '+this.fechaDatos()) : this.estado('mal','No se pudo actualizar'); this.error = red?null:error.message; } else { this.error = null; this.revisado = new Date(); this.quieto(); } if(!this.meta && !this.sucio) refrescar(); if(this.otra){ this.otra = false; setTimeout(()=>this.sincronizar(), 300); } }
  },
  async traer(v, avance){ const {data:s} = await this.sb.auth.getSession(); const r = await fetch(`${this.url}/storage/v1/object/authenticated/cabana/${v.ruta}`, {headers:{Authorization:'Bearer '+s.session.access_token, apikey:String(CONFIG.SUPABASE_ANON_KEY).trim()}, cache:'no-store'}); if(!r.ok) throw new Error('No se pudo bajar la versión '+v.version+' ('+r.status+')');
    const partes = []; let n = 0; const l = r.body.getReader(); for(;;){ const {done, value} = await l.read(); if(done) break; partes.push(value); n += value.length; if(avance) avance(Math.min(99, Math.round(100*n/(v.bytes||n)))); }
    const b = await descomprimir(new Blob(partes)); if(await huella(b)!==v.sha256) throw new Error('La bajada llegó incompleta. Se vuelve a intentar.'); return b; },
  async bajar(v){ this.bajando = true; try { this.estado('baja','Bajando la última versión'); const b = await this.traer(v, p=>this.estado('baja',`Bajando ${p}%`)), n = abrirBase(b);
      /* Si durante la bajada se modificó algo acá, no se pisa. Desde este control hasta el guardado no hay ninguna espera en el medio. */
      if(this.sucio){ n.close(); this.conflicto = v; return refrescar(); } if(this.enUso()){ n.close(); return this.programar(15000); }
      if(App.db) App.db.close(); App.db = n; App.ix = null; revCache = {}; App.usuario = this.correo || cfg('usuario'); this.meta = {version:v.version, creado:v.creado, sha:v.sha256, autor:v.autor_correo, aud:maxAud()};
      const w = Disco.varios({actual:b, nube:this.meta, sucio:null}); for(const k in S) if(k!=='carga') delete S[k]; refrescar(); await w; toast('Datos actualizados'); } finally { this.bajando = false; } },
  async subir(base, resumen){ const marca = this.sucio && this.sucio.marca, aud = maxAud(), res = resumen||resumenCambios(this.sucio); this.estado('baja','Subiendo cambios'); const b = exportar(), sha = await huella(b), z = await comprimir(b);
      if(this.meta && this.meta.sha===sha){ if(this.sucio && this.sucio.marca===marca){ this.sucio = null; await Disco.poner('sucio', null); } return; }
      const ruta = `${hoy()}/${crypto.randomUUID()}.db.gz`, u = await this.sb.storage.from('cabana').upload(ruta, z, {contentType:'application/gzip', upsert:false}); if(u.error) throw u.error;
      const r = await this.sb.rpc('cabana_publicar', {p_base:base, p_ruta:ruta, p_sha256:sha, p_bytes:z.size, p_resumen:res});
      if(r.error){ if(/version_vieja/.test(r.error.message)){ this.otra = true; return; } throw r.error; }
      this.meta = {version:r.data, creado:new Date().toISOString(), sha, autor:this.correo, aud};
      if(!this.sucio || this.sucio.marca===marca){ this.sucio = null; await Disco.varios({nube:this.meta, sucio:null}); } else { this.sucio = {...this.sucio, aud}; this.otra = true; await Disco.varios({nube:this.meta, sucio:this.sucio}); }
      if(r.data%10===0 && this.rol==='admin') this.sb.rpc('cabana_limpiar').then(l => { if(l.data && l.data.length) return this.sb.storage.from('cabana').remove(l.data.slice(0,100)); }).catch(()=>{}); },
  async sinPermiso(){ if(!this.sucio) await this.borrarLocal(); this.rol = null; await Disco.poner('rol', null); $('#pagina').innerHTML = cab('Tu usuario no tiene acceso a la cabaña', `Ingresaste como ${esc(this.correo)}. Pedile a Alberto que te autorice.`)+`<p>${btn('Ingresar con otro usuario','salirNube')}</p>`; document.body.classList.add('cerrado'); },
  async borrarLocal(){ Vistas.borrar(); for(const k of ['actual','nube','sucio','rol']) await Disco.poner(k, null); for(const k of await Disco.copias()) await Disco.op('copias','readwrite', s=>s.delete(k)); this.meta = this.sucio = null; if(App.db) App.db.close(); App.db = abrirBase(); App.ix = null; revCache = {}; }
};
const pasar = async (blob, T) => new Uint8Array(await new Response(blob.stream().pipeThrough(T)).arrayBuffer());
const comprimir = async b => new Blob([await pasar(new Blob([b]), new CompressionStream('gzip'))], {type:'application/gzip'}), descomprimir = blob => pasar(blob, new DecompressionStream('gzip'));
const huella = async b => [...new Uint8Array(await crypto.subtle.digest('SHA-256', b))].map(x=>x.toString(16).padStart(2,'0')).join('');
const maxAud = () => val('SELECT coalesce(max(id),0) FROM auditoria');
function resumenCambios(s){ if(!s || !Nube.meta) return 'Base inicial'; const i = q("SELECT tipo,archivo,cargadas FROM importacion WHERE estado='CARGADA' AND id IN(SELECT registro_id FROM auditoria WHERE id>? AND tabla='importacion' AND accion='ALTA') ORDER BY id",[s.aud||0]), m = val("SELECT count(DISTINCT tabla||registro_id) FROM auditoria WHERE id>? AND importacion_id IS NULL AND accion='CAMBIO'",[s.aud||0]); return [...i.map(x=>`${TIPOS[x.tipo]?TIPOS[x.tipo].nombre:x.tipo}: ${x.cargadas} filas de ${x.archivo}`), m?`${m} ${m===1?'corrección':'correcciones'} a mano`:null].filter(Boolean).join('; ') || 'Cambios'; }
/* vuelve a dibujar sin interrumpir una carga ni una ventana abierta */
function refrescar(){ if(document.body.classList.contains('cerrado')) return; if($('#ventana').open || (S.carga && S.carga.paso && location.hash==='#/cargar')) return pintarEstado(); pintar(true); }

/* ---- quién puede modificar ---- */
const esTelefono = () => matchMedia('(pointer:coarse) and (max-width:900px)').matches;
const editaEnTelefono = () => { try { return localStorage.getItem('cabana-editar')==='1'; } catch(e){ return false; } };
sinBajar = () => Nube.on && !App.demo && !puedeCargar();
const puedeCargar = () => Nube.rol==='admin' || Nube.rol==='carga', esAdmin = () => Nube.on && !App.demo && Nube.rol==='admin';
soloMira = () => Nube.on && !App.demo && (!puedeCargar() || (esTelefono() && !editaEnTelefono()) || !!Nube.conflicto);

/* ---- pantallas ---- */
function pantallaIngreso(msg){ document.body.classList.remove('abriendo'); document.body.classList.add('cerrado'); $('#pagina').innerHTML = `<div class="ingreso"><h1>Ingresá a la cabaña</h1>${msg?`<p class="aviso-caja mal">${esc(msg)}</p>`:''}${navigator.onLine?'':'<p class="aviso-caja">No hay internet. Para ingresar por primera vez hace falta conexión.</p>'}
  <form id="fIngreso" class="form"><label>Correo<input type="email" name="correo" autocomplete="username" required></label><label>Contraseña<input type="password" name="clave" autocomplete="current-password" required></label><p><button class="btn pri" type="submit">Ingresar</button></p></form><div id="msgIngreso"></div>
  <p class="aparte">${btnLibre('Tengo una invitación','irRegistro')}</p><p class="nota">Si te olvidaste la contraseña, pedile a Alberto una invitación nueva y con esa ponés otra.</p></div>`; pintarEstado(); }
/* Registro: el correo tiene que estar autorizado y el código sale de la invitación. El link la trae después del #, que no viaja a ningún servidor. */
const leerInvitacion = () => { const m = /^#invitacion=([0-9A-Za-z-]{10,14})$/.exec(location.hash); if(!m) return null; history.replaceState(null, '', location.pathname+location.search+'#/inicio'); return m[1].replace(/-/g,'').toUpperCase(); };
const verCodigo = c => c ? c.slice(0,5)+'-'+c.slice(5) : '';
function pantallaRegistro(codigo=''){ document.body.classList.remove('abriendo'); document.body.classList.add('cerrado'); $('#pagina').innerHTML = `<div class="ingreso"><h1>Creá tu usuario</h1><p>Usá el correo que le pasaste a quien te invitó. Si ya tenías usuario y te olvidaste la contraseña, acá ponés una nueva.</p>${navigator.onLine?'':'<p class="aviso-caja">No hay internet. Para registrarte hace falta conexión.</p>'}
  <form id="fRegistro" class="form"><label>Nombre y apellido<input name="nombre" autocomplete="name" maxlength="80" required></label><label>Correo<input type="email" name="correo" autocomplete="username" required></label>
  <label>Código de la invitación<input name="codigo" value="${esc(verCodigo(codigo))}" autocomplete="off" autocapitalize="characters" autocorrect="off" spellcheck="false" maxlength="14" required></label>
  <label>Contraseña nueva<input type="password" name="clave" autocomplete="new-password" minlength="8" maxlength="72" required><small>8 caracteres o más, con letras y números.</small></label><label>Repetí la contraseña<input type="password" name="clave2" autocomplete="new-password" maxlength="72" required></label>
  <p><button class="btn pri" type="submit">Crear usuario y entrar</button></p></form><div id="msgIngreso"></div><p class="aparte">${btnLibre('Ya tengo usuario','irIngreso')}</p></div>`; pintarEstado(); }
async function registrar(d){ if(d.clave!==d.clave2) return 'Las dos contraseñas no son iguales.';
  let r; try { r = await fetch(Nube.url+'/functions/v1/cabana-registro', {method:'POST', headers:{'Content-Type':'application/json', apikey:String(CONFIG.SUPABASE_ANON_KEY).trim(), Authorization:'Bearer '+String(CONFIG.SUPABASE_ANON_KEY).trim()}, body:JSON.stringify({correo:d.correo.trim(), codigo:d.codigo, clave:d.clave, nombre:d.nombre.trim()})}); } catch(e){ return 'No hay conexión con el servidor.'; }
  const o = await r.json().catch(()=>({})); return r.ok && o.ok ? '' : o.error || 'No se pudo completar el registro. Probá de nuevo en un rato.'; }
function pantallaCodigo(){ document.body.classList.add('cerrado'); $('#pagina').innerHTML = `<div class="ingreso"><h1>Código de seguridad</h1><p>Abrí tu app de autenticación y poné los 6 números.</p><form id="fCodigo" class="form"><label>Código<input name="codigo" inputmode="numeric" autocomplete="one-time-code" maxlength="6" required></label><p><button class="btn pri" type="submit">Continuar</button></p></form><div id="msgIngreso"></div></div>`; }
document.addEventListener('submit', async e => { const f = e.target; if(!['fIngreso','fCodigo','fRegistro'].includes(f.id)) return; e.preventDefault(); const d = Object.fromEntries(new FormData(f)), b = f.querySelector('button'), malo = t => { $('#msgIngreso').innerHTML = `<p class="aviso-caja mal">${esc(t)}</p>`; b.disabled = false; }; b.disabled = true;
  try { if(f.id==='fRegistro'){ const mal = await registrar(d); if(mal) return malo(mal); }
    if(f.id!=='fCodigo'){ const {error} = await Nube.sb.auth.signInWithPassword({email:d.correo.trim(), password:d.clave}); if(error) return malo(/invalid login/i.test(error.message)?'Correo o contraseña incorrectos.':/fetch|network/i.test(error.message)?'No hay conexión con el servidor.':error.message); }
    else { const l = await Nube.sb.auth.mfa.listFactors(), x = l.data && l.data.totp[0]; if(!x) return malo('No encontré el segundo paso de tu cuenta.'); const {error} = await Nube.sb.auth.mfa.challengeAndVerify({factorId:x.id, code:d.codigo.trim()}); if(error) return malo('El código no es correcto o venció.'); }
    abrirPuerta(); } catch(err){ malo('No se pudo ingresar: '+err.message); } });
async function abrirPuerta(){ document.body.classList.remove('cerrado','abriendo'); if(!val('SELECT count(*) FROM animal')) $('#pagina').innerHTML = `<div class="ingreso"><h1>Bajando los datos de la cabaña</h1><p>La primera vez tarda un poco más. Después queda todo guardado en este equipo y funciona sin internet.</p><div id="nube-est"></div></div>`; else pintar(); await Nube.sincronizar(); if(!document.body.classList.contains('cerrado')) refrescar(); }
const btnSubirBase = () => `<label class="btn pri">Elegir el archivo de la base<input type="file" id="restaurar" accept=".db,.sqlite" hidden></label>`;
function cajaNube(){ let h = '';
  if(Nube.conflicto){ const v = Nube.conflicto; h += `<div class="aviso-caja mal"><b>Se cargaron datos en dos equipos a la vez.</b><p>En la nube hay una versión más nueva${v.autor_correo?`, de ${esc(v.autor_correo)}`:''}: ${esc(v.resumen||'')}. En este equipo quedaron cambios sin subir: ${esc(resumenCambios(Nube.sucio))}.</p><p>Se guarda lo tuyo en un archivo, se baja la versión nueva y después volvés a cargar lo que falte.</p>${btnLibre('Guardar lo mío y bajar la versión nueva','resolver','pri')}</div>`; }
  return h; }
const btnLibre = (t, a, c='') => `<button type="button" class="btn ${c}" data-a="${a}">${t}</button>`;
function detalleNube(){ const e = Nube.est, m = Nube.meta; return `<p><b>${esc(e.t)}</b></p>${m?`<p>Este equipo tiene la versión ${m.version}, del ${Nube.fechaDatos()}${m.autor?`, cargada por ${esc(m.autor)}`:''}.</p>`:''}${Nube.error?`<p class="aviso-caja mal">${esc(Nube.error)}</p>`:''}`; }
function paginaNube(){ const adm = Nube.rol==='admin';
  setTimeout(async()=>{ const z = $('#versiones'); if(!z) return; if(!navigator.onLine){ z.innerHTML = '<p class="vacio">Con internet se ven las versiones guardadas.</p>'; return; } const {data,error} = await Nube.sb.from('cabana_versiones').select('version,ruta,sha256,bytes,resumen,autor_correo,creado,archivo').order('version',{ascending:false}).limit(40); if(error||!$('#versiones')) return; Nube.lista = data; z.innerHTML = data.length?`<div class="desliza"><table class="mini ancha"><thead><tr><th>Versión</th><th>Fecha</th><th>Qué se cargó</th><th>Quién</th><th></th></tr></thead><tbody>${data.map(v=>{ const d = new Date(v.creado); return `<tr><td>${v.version}${Nube.meta&&Nube.meta.version===v.version?' <span class="chapa ok">este equipo</span>':''}</td><td>${d.toLocaleDateString('es-AR')} ${d.toLocaleTimeString('es-AR',{hour:'2-digit',minute:'2-digit'})}</td><td class="txt">${esc(v.resumen)}</td><td>${esc(v.autor_correo)}</td><td>${v.archivo&&adm?btn('Volver a esta','volverVersion',{d:`data-v="${v.version}"`,c:'chico'}):''}</td></tr>`; }).join('')}</tbody></table></div>`:'<p class="vacio">Todavía no hay versiones en la nube.</p>'; }, 0);
  return cab('Nube y copias','') + cajaNube() + `<div class="dos"><section><h2>Actualización</h2><div id="nube-est">${detalleNube()}</div><p>Se actualiza sola al abrirla con internet, cuando vuelve la señal y cada 5 minutos mientras está abierta. ${btnLibre('Actualizar ahora','actualizar','chico')}</p></section>
   <section><h2>En este equipo</h2><p>Están todos los datos, para usarlos sin internet.</p><p>${esTelefono()||App.instalar?(App.instalar?btnLibre('Instalar como app','instalar','pri'):matchMedia('(display-mode:standalone)').matches?'La app está instalada.':'Para instalarla: en Android, menú de Chrome y <b>Instalar app</b>. En iPhone, botón Compartir y <b>Agregar a inicio</b>.'):''}</p>
   ${puedeCargar()&&esTelefono()?`<p><label class="check"><input type="checkbox" id="editaTel" ${editaEnTelefono()?'checked':''}> Permitir modificar datos desde este teléfono</label></p>`:''}<p>Ingresaste como ${esc(Nube.correo||'')}${PERFILES[Nube.rol]?`, perfil ${PERFILES[Nube.rol][0]}`:''}. ${btnLibre('Cerrar sesión y borrar los datos de este equipo','salirNube','chico')}</p></section></div>
   <section><h2>Versiones guardadas en la nube</h2><p class="resumen">Cada cambio queda como una versión nueva. Se conservan las últimas 40, una por día de los últimos 60 días y una por mes para siempre.</p><div id="versiones"><p class="vacio">Buscando…</p></div></section>
   <section class="baja"><h2>Copia en un archivo</h2><p>${btnLibre('Bajar una copia de la base','bajarBase')} ${btnLibre('Bajar todo a Excel','todoExcel')} ${adm&&!soloMira()?`<label class="btn">Restaurar desde un archivo<input type="file" id="restaurar" accept=".db,.sqlite" hidden></label>`:''}</p></section>
   ${soloMira()?'':`<section><h2>Cargas</h2>${tablaCargas(40)}</section>`}`; }
Object.assign(A, {
  actualizar:async()=>{ await Nube.sincronizar(); },
  instalar:async()=>{ const i = App.instalar; if(!i) return; App.instalar = null; i.prompt(); await i.userChoice; pintar(true); },
  salirNube:async()=>{ if(Nube.sucio && !await confirmar('Hay cambios sin subir','Si cerrás la sesión ahora, los cambios que hiciste en este equipo se pierden. Conectate y esperá a que diga "Al día".','Cerrar igual y perderlos')) return; try { await Nube.sb.auth.signOut({scope:'local'}); } catch(e){} try { localStorage.removeItem(Nube.clave); } catch(e){} await Nube.borrarLocal(); Nube.rol = null; Nube.personas = null; Nube.conflicto = null; for(const k in S) delete S[k]; location.hash = '#/inicio'; pantallaIngreso(); },
  resolver:async()=>{ descargar(`Cambios sin subir ${hoy()}.db`, exportar(), '', true); await Disco.copiar('cambios sin subir'); const v = Nube.conflicto; Nube.conflicto = null; Nube.sucio = null; await Disco.poner('sucio', null); await Nube.bajar(v); Nube.quieto(); pintar(); },
  volverVersion:async e=>{ const v = Nube.lista.find(x=>x.version===+e.dataset.v), d = new Date(v.creado); if(!await confirmar('Volver a la versión '+v.version, `La base queda como estaba el ${d.toLocaleDateString('es-AR')} a las ${d.toLocaleTimeString('es-AR',{hour:'2-digit',minute:'2-digit'})}, en todos los equipos. La versión actual no se borra: sigue en la lista.`,'Volver a esa versión')) return; const b = await Nube.traer(v); await reemplazar(b); }
});
document.addEventListener('change', e => { if(e.target.id==='editaTel'){ try { localStorage.setItem('cabana-editar', e.target.checked?'1':'0'); } catch(x){} toast(e.target.checked?'Ya podés modificar desde este teléfono':'Este teléfono quedó solo para mirar'); pintar(true); } });

/* ---- personas autorizadas (solo administrador) ---- */
const PERFILES = {admin:['Administrador','Todo: carga, autoriza personas y puede volver a una versión anterior.'], carga:['Carga','Mira, analiza y descarga. También carga planillas y corrige datos.'], consulta:['Solo mirar','Mira y analiza. No puede cambiar ni descargar nada.']};
const fechaHora = f => { const d = new Date(f); return `${d.toLocaleDateString('es-AR',{day:'2-digit',month:'2-digit',year:'numeric'})} a las ${d.toLocaleTimeString('es-AR',{hour:'2-digit',minute:'2-digit',hourCycle:'h23'})}`; }, fechaCorta = f => new Date(f).toLocaleDateString('es-AR',{day:'2-digit',month:'2-digit'});
const linkCabana = () => location.origin+location.pathname.replace(/index\.html$/,'');
const selPerfil = (n, v, d='') => `<select ${n} ${d}>${Object.entries(PERFILES).map(([k,[t]])=>`<option value="${k}" ${k===v?'selected':''}>${t}</option>`).join('')}</select>`;
const rpcPersonas = async (f, a) => { if(!navigator.onLine) throw new Error('Hace falta internet para cambiar las personas.'); const r = await Nube.sb.rpc(f, a||{}); if(r.error){ const m = r.error.message||'', c = /correo_malo: (.*)/.exec(m); throw new Error(c?`Este correo está mal escrito: ${c[1]}`:/sin_permiso/.test(m)?'Solo el administrador puede hacer esto.':/es_tu_usuario/.test(m)?'No podés cambiar tu propio perfil.':/usuario_del_campo/.test(m)?'Esa persona ya usa la app del campo. Entra con esa contraseña, y si la olvidó la cambia desde ahí.':/fetch|network/i.test(m)?'No hay conexión con el servidor.':m); } return r.data; };
P.personas = () => { if(!esAdmin()) return cab('Personas','Solo el administrador ve las personas autorizadas.'); setTimeout(()=>pintarPersonas(), 0);
  return cab('Personas','Solo entran los correos que autorices acá.') + `<section><h2>Autorizar</h2><form id="fPersonas" class="form"><label>Correos, uno por renglón<textarea name="correos" rows="3" autocapitalize="off" autocorrect="off" spellcheck="false" required></textarea></label><label>Perfil${selPerfil('name="rol"','consulta')}</label><p><button class="btn pri" type="submit">Autorizar</button></p><div id="msgPersonas"></div></form>
   <dl class="perfiles">${Object.values(PERFILES).map(([t,x])=>`<div><dt>${t}</dt><dd>${x}</dd></div>`).join('')}</dl></section><section><h2>Autorizados</h2><div id="personas"><p class="vacio">Buscando…</p></div></section>`; };
async function pintarPersonas(){ const z = $('#personas'); if(!z) return; if(!navigator.onLine){ z.innerHTML = '<p class="vacio">Con internet se ven las personas autorizadas.</p>'; return; }
  if(Nube.personas) listaPersonas(); try { Nube.personas = await rpcPersonas('cabana_lista_personas'); } catch(e){ if($('#personas')) $('#personas').innerHTML = `<p class="aviso-caja mal">${esc(e.message)}</p>`; return; } listaPersonas(); }
function listaPersonas(){ if(!$('#personas')) return;
  $('#personas').innerHTML = Nube.personas.map((p,i)=>{ const est = p.registrado ? (p.ultimo?`Entró por última vez el ${fechaHora(p.ultimo)}`:'Registrado, todavía no entró')+(p.codigo?`. Tiene una invitación para cambiar la contraseña, vence el ${fechaCorta(p.vence)}`:'') : p.codigo?`Todavía no se registró. La invitación vence el ${fechaCorta(p.vence)}`:'La invitación venció sin usarse', d = `data-i="${i}"`;
    return `<div class="persona"><div class="p-quien"><b>${esc(p.nombre||p.correo)}</b>${p.nombre?`<span>${esc(p.correo)}</span>`:''}<small>${est}</small></div>${p.yo?'<span class="p-yo">Vos, administrador</span>':`<div class="p-acc">${selPerfil('data-perfil',p.rol,`${d} aria-label="Perfil de ${esc(p.nombre||p.correo)}"`)}${p.registrado?(p.del_campo?'':btnLibre('Olvidó la contraseña','renovar','chico').replace('data-a',d+' data-a')):btnLibre(p.codigo?'Enviar invitación':'Hacer una nueva',p.codigo?'enviarInv':'renovar','chico').replace('data-a',d+' data-a')}${btnLibre('Quitar','quitarPersona','chico').replace('data-a',d+' data-a')}</div>`}</div>`; }).join(''); }
const textoInvitacion = p => p.registrado ? `Para poner una contraseña nueva en la cabaña Flores Chicas, abrí este link y usá tu correo ${p.correo}:\n${linkCabana()}#invitacion=${verCodigo(p.codigo)}\n\nVence el ${fechaCorta(p.vence)} y sirve una sola vez.`
  : `Te invito a la app de la cabaña Flores Chicas.\n\n1. Abrí este link y registrate con tu correo ${p.correo}:\n${linkCabana()}#invitacion=${verCodigo(p.codigo)}\n\n2. Para tenerla como app: en Android, menú de Chrome e "Instalar app". En iPhone, abrila en Safari, botón Compartir y "Agregar a inicio", y volvé a entrar con tu correo y contraseña.\n\nEl link es personal, vence el ${fechaCorta(p.vence)} y sirve una sola vez.`;
function ventanaInvitacion(p){ ventana(p.registrado?'Link para cambiar la contraseña':'Invitación', `<p>Es solo para ${esc(p.nombre||p.correo)}. Mandásela por WhatsApp o por correo.</p><textarea id="textoInv" rows="11" readonly>${esc(textoInvitacion(p))}</textarea>`, (navigator.share?btnLibre('Compartir','compartirInv'):'')+btnLibre('Copiar','copiarInv','pri')); $('#ventana [data-a=cerrarV]').textContent = 'Cerrar'; $('#ventana').focus(); }
document.addEventListener('submit', async e => { const f = e.target; if(f.id!=='fPersonas') return; e.preventDefault(); const b = f.querySelector('button'), l = [...new Set(f.correos.value.split(/[\s,;]+/).map(x=>x.trim().toLowerCase()).filter(Boolean))], m = (t,c='mal') => { $('#msgPersonas').innerHTML = `<p class="aviso-caja ${c}">${esc(t)}</p>`; }; if(!l.length) return; b.disabled = true;
  try { await rpcPersonas('cabana_autorizar', {p_correos:l, p_rol:f.rol.value}); await pintarPersonas(); f.correos.value = ''; const p = l.length===1 && Nube.personas.find(x=>x.correo===l[0]); if(p && p.codigo){ $('#msgPersonas').innerHTML = ''; ventanaInvitacion(p); } else m(l.length===1?'Listo, ya puede entrar.':`Quedaron autorizados ${l.length} correos. A cada uno mandale su invitación desde la lista.`,''); }
  catch(x){ m(x.message); } b.disabled = false; });
document.addEventListener('change', async e => { const s = e.target.closest('[data-perfil]'); if(!s) return; const p = Nube.personas[+s.dataset.i]; try { await rpcPersonas('cabana_perfil', {p_correo:p.correo, p_rol:s.value}); toast(`${p.nombre||p.correo}: ${PERFILES[s.value][0]}`); } catch(x){ toast(x.message); } pintarPersonas(); });
Object.assign(A, {
  irRegistro:()=>pantallaRegistro(), irIngreso:()=>pantallaIngreso(),
  enviarInv:e=>ventanaInvitacion(Nube.personas[+e.dataset.i]),
  renovar:async e=>{ const c = Nube.personas[+e.dataset.i].correo; await rpcPersonas('cabana_invitar', {p_correo:c}); await pintarPersonas(); ventanaInvitacion(Nube.personas.find(p=>p.correo===c)); },
  quitarPersona:async e=>{ const p = Nube.personas[+e.dataset.i]; if(!await confirmar(`Quitar a ${esc(p.nombre||p.correo)}`, p.registrado?'No va a poder entrar más. Los datos se borran de su teléfono la próxima vez que abra la app con internet.':'La invitación deja de servir.','Quitar')) return; await rpcPersonas('cabana_quitar', {p_correo:p.correo}); toast('Listo, ya no tiene acceso'); pintarPersonas(); },
  copiarInv:async()=>{ const t = $('#textoInv'); try { await navigator.clipboard.writeText(t.value); } catch(x){ t.select(); document.execCommand('copy'); } toast('Copiado. Pegalo en el mensaje.'); },
  compartirInv:async()=>{ try { await navigator.share({text:$('#textoInv').value}); } catch(x){ if(x.name!=='AbortError') toast('No se pudo compartir. Usá Copiar.'); } }
});

/* ---- arranque de la versión web ---- */
async function arrancarWeb(){
  try {
    const libre = await new Promise(ok => { if(!navigator.locks) return ok(true); navigator.locks.request('flores-chicas-cabana-web', {ifAvailable:true}, l => { ok(!!l); return l ? new Promise(()=>{}) : null; }); });
    if(!libre){ document.body.classList.remove('abriendo'); document.body.classList.add('cerrado'); $('#pagina').innerHTML = cab('La cabaña ya está abierta','Está abierta en otra pestaña o ventana. Usá esa, para que no se pisen los datos.'); return; }
    Nube.crear(); App.SQL = await initSqlJs({locateFile:f=>'lib/'+f}); await Disco.abrir(); if(navigator.storage && navigator.storage.persist) navigator.storage.persist(); App.cortado = Marca.leer();
    Nube.meta = await Disco.leer('nube') || null; Nube.sucio = await Disco.leer('sucio') || null; Nube.rol = await Disco.leer('rol') || null; const b = await Disco.leer('actual'); App.db = abrirBase(b || undefined);
    try { const s = JSON.parse(localStorage.getItem(Nube.clave)||'null'); Nube.correo = s && s.user && s.user.email; } catch(e){} App.usuario = Nube.correo || cfg('usuario');
    const inv = leerInvitacion(); addEventListener('hashchange', () => { const i = leerInvitacion(); if(i && !Nube.hayIngreso()) pantallaRegistro(i); });
    if(!Nube.hayIngreso() && inv) pantallaRegistro(inv); else if(!Nube.hayIngreso()) pantallaIngreso(b?'Ingresá para ver los datos guardados en este equipo.':''); else abrirPuerta();
    addEventListener('online', ()=>Nube.sincronizar()); addEventListener('offline', ()=>Nube.quieto()); document.addEventListener('visibilitychange', ()=>{ if(document.visibilityState==='visible' && !document.body.classList.contains('cerrado')) Nube.sincronizar(); }); setInterval(()=>{ if(document.visibilityState==='visible' && !document.body.classList.contains('cerrado')) Nube.sincronizar(); }, 300000);
    addEventListener('beforeinstallprompt', e => { e.preventDefault(); App.instalar = e; if(!document.body.classList.contains('cerrado')) refrescar(); });
    addEventListener('beforeunload', e => { if(Nube.sucio && navigator.onLine && puedeCargar() && !App.demo) e.preventDefault(); });
  } catch(e){ console.error(e); document.body.classList.remove('abriendo'); $('#pagina').innerHTML = cab('No pude abrir la base', esc(e.message)) + '<p>Tus datos siguen guardados en la nube. Recargá la página; si sigue igual, avisame qué dice este mensaje.</p>'; }
}
if('serviceWorker' in navigator && Nube.on){ let habia = !!navigator.serviceWorker.controller; navigator.serviceWorker.register('sw.js').then(r => document.addEventListener('visibilitychange', ()=>{ if(document.visibilityState==='visible' && navigator.onLine) r.update().catch(()=>{}); })).catch(e=>console.warn('sw',e));
  navigator.serviceWorker.addEventListener('controllerchange', () => { if(!habia){ habia = true; return; } if($('#ventana').open || (S.carga && S.carga.paso) || Nube.ocupado) return toast('Hay una versión nueva del programa. Se usa la próxima vez que lo abras.'); location.reload(); }); }

/* ================= Analizar y descargar ================= */
/* una camada entra cuando ya terminó la parición de esa edad: las vaquillonas paren entre mayo y noviembre */
const camadaCumplio = (anio, edad) => hoy() >= `${+anio+edad}-12-01`;
/* vacas con un segundo parto: más de 200 días después del primero, para que los mellizos cuenten como un solo parto */
const conSegundo = () => memo('segundo', () => new Set(q("SELECT parida_id id FROM parto WHERE parida_id IS NOT NULL GROUP BY 1 HAVING julianday(max(fecha))-julianday(min(fecha))>200").map(r=>r.id)));
/* Segundo parto por inseminación: el ternero tiene como padre a un toro y no es embrión. insem: a las que se inseminó después del primer parto. */
const PARTOS_12 = `WITH u AS (SELECT parida_id id, min(fecha) f1 FROM parto WHERE parida_id IS NOT NULL GROUP BY 1), d AS (SELECT u.id, u.f1, (SELECT min(p.fecha) FROM parto p WHERE p.parida_id=u.id AND p.fecha>date(u.f1,'+200 days')) f2 FROM u)`;
const segundoIA = () => memo('segundoIA', () => { const ia = new Set(q(`${PARTOS_12} SELECT DISTINCT d.id FROM d JOIN parto p ON p.parida_id=d.id AND p.fecha=d.f2 JOIN animal c ON c.id=p.cria_id WHERE c.padre_id IS NOT NULL AND coalesce(p.es_embrion,0)=0`).map(r=>r.id));
  return {ia, insem:new Set([...ia, ...q(`${PARTOS_12} SELECT DISTINCT d.id FROM d JOIN servicio s ON s.vaca_id=d.id AND s.tipo='IA' AND s.fecha>d.f1 AND s.fecha<coalesce(d.f2,date(d.f1,'+400 days'))`).map(r=>r.id)])}; });
/* cuántas veces parió cada vaca; dos fechas a menos de 30 días son el mismo parto (mellizos) */
const vecesQuePario = () => memo('veces', () => { const m = new Map(), r = App.db.exec('SELECT parida_id,julianday(fecha) FROM parto WHERE parida_id IS NOT NULL ORDER BY 1,2'); let v = null, u = 0; for(const [id,f] of r.length?r[0].values:[]){ if(id!==v){ m.set(id,1); v = id; u = f; } else if(f-u>30){ m.set(id,m.get(id)+1); u = f; } } return m; });
const conPartos = (rs, n) => rs.filter(r=>(vecesQuePario().get(r.id)||0)>=n).length;
/* Cadena de inseminación, desde el segundo parto (las vaquillonas van a servicio natural). n: último parto al que llegó sin fallar, hasta 4.
   Sale cuando el parto siguiente no es de inseminación o cuando salteó un año (más de 550 días). sinIns: salió porque no se la inseminó. */
const cadenaIA = () => memo('cadenaIA', () => {
  const filas = t => { const r = App.db.exec(t); return r.length?r[0].values:[]; }, partos = new Map(), ins = new Map(), sale = new Map();
  for(const [v,f,ia] of filas(`SELECT p.parida_id,julianday(p.fecha),c.padre_id IS NOT NULL AND coalesce(p.es_embrion,0)=0 FROM parto p JOIN animal c ON c.id=p.cria_id WHERE p.parida_id IS NOT NULL ORDER BY 1,2`)){
    const L = partos.get(v) || partos.set(v,[]).get(v), u = L[L.length-1];
    if(u && f-u.f<=30) u.ia = u.ia || !!ia; else L.push({f, ia:!!ia}); }
  for(const [v,f] of filas("SELECT vaca_id,julianday(fecha) FROM servicio WHERE tipo='IA'")) (ins.get(v) || ins.set(v,[]).get(v)).push(f);
  for(const [v,L] of partos){ let n = 1, sinIns = false;
    while(n<4){ const a = L[n-1].f, sig = L[n]; if(sig && sig.ia && sig.f-a<=550){ n++; continue; }
      sinIns = !(ins.get(v)||[]).some(z=>z>a && z-a<400 && (!sig || z<sig.f)); break; }
    sale.set(v,{n, sinIns}); }
  return sale; });
const quedan = (rs, n) => rs.filter(r=>(cadenaIA().get(r.id)||{n:0}).n>=n).length;
const baseTerneros = () => memo('terneros', () => { const dos = conSegundo(); return q(`SELECT a.id,substr(p.fecha,1,4) anio,substr(p.fecha,6,2) mes,a.sexo,a.peso_nac pn,coalesce(s.nombre,s.idv,CASE WHEN a.padre_sn=1 THEN 'Servicio natural' END) padre,
   CASE WHEN a.padre_sn=1 THEN 'Servicio natural' WHEN a.padre_id IS NULL THEN NULL WHEN p.es_embrion=1 THEN 'Embrión' ELSE 'Inseminación' END via,s.origen origen,coalesce(ms.nombre,ms.idv,CASE WHEN m.padre_sn=1 AND m.fecha_nac IS NOT NULL THEN 'Servicio natural' END) abuelo,
   p.equipo,p.rodeo,p.color,p.dias_gestacion gest,(a.baja_motivo='Muerte') muerto,CAST((julianday(p.fecha)-julianday(m.fecha_nac))/365.25+0.5 AS INT) edadm,e.resultado,e.motivo,
   m1.peso p1,m1.ce ce1,m1.altura al1,m1.docilidad doc,m2.peso p2,m2.ce ce2,m2.altura al2,sm.concentracion conc,sm.movilidad mov,sm.motilidad mot,EXISTS(SELECT 1 FROM parto x WHERE x.parida_id=a.id) madre
   FROM parto p JOIN animal a ON a.id=p.cria_id LEFT JOIN animal m ON m.id=a.madre_id LEFT JOIN animal s ON s.id=a.padre_id LEFT JOIN animal ms ON ms.id=m.padre_id LEFT JOIN evaluacion e ON e.animal_id=a.id AND e.etapa='EVALUACION'
   LEFT JOIN medicion m1 ON m1.id=(SELECT id FROM medicion WHERE animal_id=a.id AND numero=1 ORDER BY fecha LIMIT 1) LEFT JOIN medicion m2 ON m2.id=(SELECT id FROM medicion WHERE animal_id=a.id AND numero=2 ORDER BY fecha LIMIT 1)
   LEFT JOIN seminal sm ON sm.id=(SELECT id FROM seminal WHERE animal_id=a.id ORDER BY fecha DESC LIMIT 1)`).map(r => ({...r, dos:dos.has(r.id), edadM:r.edadm==null||r.edadm<1?null:r.edadm>=12?'12 o más':String(r.edadm), cat:r.edadm==null||r.edadm<1?null:r.edadm<=2?'Vaquillonas (2 años)':'Vacas (3 años o más)'})); });
const baseServicios = () => memo('servicios_an', () => q(`SELECT s.id,${PARICION} anio,coalesce(t.nombre,t.idv) padre,t.origen origen,s.lote,nullif(s.inseminador,'') inseminador,CASE WHEN lower(s.obs) LIKE '%gnrh%' THEN 'Con GnRH' ELSE 'Sin GnRH anotado' END gnrh,
   CAST((julianday(s.fecha)-julianday(v.fecha_nac))/365.25+0.5 AS INT) edadm,${esHijoDe()} hijo,
   EXISTS(SELECT 1 FROM parto p WHERE p.parida_id=s.vaca_id AND p.fecha>s.fecha AND p.fecha<=date(s.fecha,'+400 days')) pario FROM servicio s JOIN animal v ON v.id=s.vaca_id LEFT JOIN animal t ON t.id=s.padre_id WHERE s.tipo='IA' AND s.fecha<=date('now','-330 days')`).map(r => ({...r, edadM:r.edadm==null||r.edadm<1?null:r.edadm>=12?'12 o más':String(r.edadm)})));
const MESES = ['','Enero','Febrero','Marzo','Abril','Mayo','Junio','Julio','Agosto','Septiembre','Octubre','Noviembre','Diciembre'];
const GRUPOS = { anio:['Camada',1], padre:['Padre'], via:['Tipo de servicio'], origen:['Origen del padre'], abuelo:['Abuelo materno'], sexo:['Sexo'], edadM:['Edad de la madre',1], mes:['Mes de parición',1], cat:['Madre vaquillona o vaca',1], equipo:['Equipo'], rodeo:['Rodeo'], color:['Color'], motivo:['Motivo de descarte'] };
const GRUPOS_S = { anio:['Año de parición',1], padre:['Toro'], origen:['Origen del toro'], lote:['Lote'], inseminador:['Inseminador'], gnrh:['GnRH'], edadM:['Edad de la vaca',1] };
/* Cada medida dice qué cuenta y sobre qué, para poder explicar la cuenta en la pantalla. num y den: lo que va arriba y abajo de la división. */
const p_ = (t,k,dec,un,que,nota) => ({t, tipo:'prom', dec, un, f:r=>r[k], que, nota}), c_ = (t,de,si,num,den,nota,o) => ({t, tipo:'pct', dec:0, un:'%', de, si, num, den, nota, ...o});
const NOTA_REPO = () => `Reposición es la hija que parió por lo menos una vez. Entran las camadas hasta ${ultCamada(3)}, que ya tuvieron la parición de los 3 años. Para ver una sola camada, elegí el mismo año en Desde y en Hasta.`;
const ultCamada = edad => anios().find(a=>camadaCumplio(a,edad))||'';
const conEvaluacion = () => memo('camadasEval', () => q("SELECT DISTINCT substr(a.fecha_nac,1,4) a FROM evaluacion e JOIN animal a ON a.id=e.animal_id WHERE e.etapa='EVALUACION' AND a.fecha_nac IS NOT NULL ORDER BY 1").map(r=>r.a));
const conMedicion = () => memo('camadasMed', () => q("SELECT DISTINCT substr(a.fecha_nac,1,4) a FROM medicion m JOIN animal a ON a.id=m.animal_id WHERE a.fecha_nac IS NOT NULL ORDER BY 1").map(r=>r.a));
const rangoCam = ys => ys.length>2 && +ys[ys.length-1]-ys[0]===ys.length-1 ? `las camadas ${ys[0]} a ${ys[ys.length-1]}` : ys.length===1 ? `la camada ${ys[0]}` : `las camadas ${enumerar(ys)}`;
const enumerar = xs => xs.length<2 ? xs.join('') : xs.slice(0,-1).join(', ')+(/^h?i(?!e)/i.test(xs[xs.length-1])?' e ':' y ')+xs[xs.length-1];
const SEMEN = 'Se usa el último análisis de semen de cada toro.', SINAJ = 'Sin ajustar por la edad que tenían al medirlos.';
const MEDIDAS = { pn:p_('Peso al nacer promedio','pn',1,' kg','peso al nacer'), pn36:c_('Terneros de peso al nacer alto',r=>r.pn!=null,r=>r.pn>+memo('alto',()=>cfg('pn_alto')),()=>`terneros de más de ${cfg('pn_alto')} kg al nacer`,'terneros con peso al nacer',()=>'El límite se cambia en Ajustes.'), n:{t:'Cantidad de terneros',tipo:'n',dec:0,un:'',que:'partos cargados'}, muerte:c_('Terneros muertos',()=>true,r=>r.muerto,'terneros con baja por muerte','terneros nacidos',()=>'Cuenta las muertes a cualquier edad que estén cargadas.'), macho:c_('Machos',r=>r.sexo,r=>r.sexo==='M','machos','terneros con el sexo cargado',null,{sexo:'-'}), gest:p_('Días de gestación','gest',1,' días','días entre la inseminación y el parto',()=>`Solo entran los hijos de inseminación, con menos de ${cfg('limite_ia')} días. Los de servicio natural no tienen fecha de servicio.`),
  madre:c_('Hijas de reposición',r=>r.sexo==='H' && camadaCumplio(r.anio,2),r=>r.madre,'hijas de reposición','hembras nacidas',()=>`Se cuentan todas las hembras nacidas, también las que murieron o se vendieron. Reposición es la que llegó a parir por lo menos una vez: la que quedó y salió vacía no se puede saber, porque no está cargado qué vaquillonas quedan. Entran las camadas hasta ${ultCamada(2)}, que ya tuvieron la parición de los 2 años. A la última todavía le puede faltar alguna que tenga su primer ternero a los 3. Ojo al comparar padres de distintas camadas: hubo años en que quedaron más vaquillonas que en otros.`,{sexo:'H'}),
  repo2:c_('Reposición que parió su segundo ternero',r=>r.sexo==='H' && r.madre && camadaCumplio(r.anio,3),r=>r.dos,'hijas con segundo parto','hijas de reposición',()=>`Reposición es la hija que parió por lo menos una vez. El segundo parto cuenta a cualquier edad, y los mellizos valen como un solo parto. Entran las camadas hasta ${ultCamada(3)}, que ya tuvieron la parición de los 3 años. Para ver una sola camada, elegí el mismo año en Desde y en Hasta.`,{sexo:'H'}),
  repo2ia:c_('Reposición con segundo ternero por inseminación',r=>r.sexo==='H' && r.madre && camadaCumplio(r.anio,3),r=>segundoIA().ia.has(r.id),'segundos partos por inseminación','hijas de reposición',()=>`Cuenta cuando el segundo ternero es hijo del toro con que se la inseminó, o sea que nació antes de los ${cfg('limite_ia')} días. Con ${cfg('limite_ia')} o más es del repaso y no cuenta. Ojo: no a todas se las insemina para el segundo ternero, y las que no se inseminaron bajan el porcentaje. Por eso la tabla trae también cuántas se inseminaron y el porcentaje sobre ellas. ${NOTA_REPO()}`,{sexo:'H', extra:[['Con segundo parto',rs=>rs.filter(r=>r.dos).length],['Inseminadas',rs=>rs.filter(r=>segundoIA().insem.has(r.id)).length],['% sobre las inseminadas',rs=>{ const n = rs.filter(r=>segundoIA().insem.has(r.id)).length; return n?100*rs.filter(r=>segundoIA().ia.has(r.id)).length/n:null; },'%']]}),
  repo2ins:c_('Segundo ternero por inseminación, sobre las inseminadas',r=>r.sexo==='H' && r.madre && camadaCumplio(r.anio,3) && segundoIA().insem.has(r.id),r=>segundoIA().ia.has(r.id),'segundos partos por inseminación','hijas de reposición inseminadas después del primer parto',()=>`Mide qué tan bien se preñan de inseminación para su segundo ternero, sin contar a las que no se inseminaron. El parto cuenta si fue antes de los ${cfg('limite_ia')} días. ${NOTA_REPO()}`,{sexo:'H'}),
  repo4:c_('Reposición que llegó a 4 partos',r=>r.sexo==='H' && r.madre && camadaCumplio(r.anio,5),r=>vecesQuePario().get(r.id)>=4,'hijas con 4 partos o más','hijas de reposición',()=>`Reposición es la hija que parió por lo menos una vez. Se cuentan los partos a cualquier edad, y los mellizos valen como un solo parto. La mayoría llega al cuarto a los 5 años, pero algunas recién a los 6. Por eso abre con las camadas hasta ${ultCamada(6)}, que ya tuvieron ese tiempo. La ${ultCamada(5)} se puede sumar en Hasta, pero todavía va a subir. La tabla muestra también cuántas llegaron a 2 y a 3 partos, para ver en qué momento se van.`,{sexo:'H', extra:[['Llegaron a 2 partos',rs=>100*conPartos(rs,2)/rs.length,'%'],['Llegaron a 3 partos',rs=>100*conPartos(rs,3)/rs.length,'%']]}),
  repo4ia:c_('Reposición preñada siempre de inseminación, hasta el 4º parto',r=>r.sexo==='H' && r.madre && camadaCumplio(r.anio,5),r=>(cadenaIA().get(r.id)||{n:0}).n>=4,'hijas que quedan en el 4º parto','hijas de reposición',()=>`Arranca con todas las hijas de reposición, las que parieron por lo menos una vez. El primer parto no se mira, porque las vaquillonas van a servicio natural. Después va sacando: queda en el 2º parto la que lo tuvo de inseminación, en el 3º la que además tuvo ese de inseminación, y en el 4º igual. La que falla una vez sale y no vuelve a entrar. Falla si el ternero es del repaso (${cfg('limite_ia')} días o más) o si pasó un año sin parir. También sale la que no se inseminó ese año, porque se fue o porque quedó con toro. Esas están en la columna Sin inseminar. Como no tuvieron la oportunidad, la última columna las deja afuera de la cuenta, y es la que conviene para comparar padres. Abre con las camadas hasta ${ultCamada(6)}, las mismas del análisis de 4 partos.`,{sexo:'H', extra:[['Quedan en el 2º parto',rs=>quedan(rs,2)],['Quedan en el 3º parto',rs=>quedan(rs,3)],['Salieron sin inseminarse',rs=>rs.filter(r=>(cadenaIA().get(r.id)||{}).sinIns).length],['% sobre las inseminadas',rs=>{ const n = rs.length-rs.filter(r=>(cadenaIA().get(r.id)||{}).sinIns).length; return n?100*quedan(rs,4)/n:null; },'%']], cab:[['n','Reposición'],['x0','Quedan al 2º'],['x1','Quedan al 3º'],['si','Quedan al 4º'],['x2','Sin inseminar'],['x3','% sobre las inseminadas']]}),
  eleg:c_('Elegidos para toro',r=>r.resultado,r=>r.resultado==='ELEGIDO','elegidos para toro','machos evaluados',()=>`Evaluados son los elegidos más los descartes de la primera evaluación. Solo están cargadas las camadas ${enumerar(conEvaluacion())}.`,{sexo:'M'}), med:c_('Machos que llegaron a la 1ª medición',r=>r.sexo==='M' && conMedicion().includes(r.anio),r=>r.p1!=null||r.ce1!=null||r.al1!=null,'machos medidos','machos nacidos',()=>`Sirve para comparar padres de camadas sin evaluación cargada, porque a la medición llegan casi solamente los elegidos. Da más bajo que el porcentaje de elegidos: divide por todos los machos nacidos, no por los evaluados. Hay mediciones de las camadas ${conMedicion()[0]} a ${conMedicion().slice(-1)[0]}.`,{sexo:'M'}),
  nd:{t:'Cantidad de descartes',tipo:'n',dec:0,un:'',de:r=>r.resultado==='DESCARTE',que:'descartes de la primera evaluación',nota:()=>`No incluye los descartes posteriores, en las mediciones. Solo están cargadas las camadas ${enumerar(conEvaluacion())}.`,sexo:'M'}, doc:p_('Docilidad (1ª medición)','doc',2,'','nota de docilidad',()=>'La nota va de 1 a 5.'), p1:p_('Peso, 1ª medición','p1',0,' kg','peso en la 1ª medición',()=>SINAJ), ce1:p_('CE, 1ª medición','ce1',1,' cm','circunferencia escrotal en la 1ª medición',()=>SINAJ), al1:p_('Altura, 1ª medición','al1',1,' cm','altura en la 1ª medición',()=>SINAJ), p2:p_('Peso, 2ª medición','p2',0,' kg','peso en la 2ª medición',()=>SINAJ), ce2:p_('CE, 2ª medición','ce2',1,' cm','circunferencia escrotal en la 2ª medición',()=>SINAJ), al2:p_('Altura, 2ª medición','al2',1,' cm','altura en la 2ª medición',()=>SINAJ),
  conc:p_('Concentración de semen','conc',0,'','concentración',()=>SEMEN), mov:p_('Movilidad en masa','mov',1,'','movilidad en masa',()=>SEMEN), mot:p_('Motilidad','mot',0,'%','motilidad',()=>SEMEN) };
const ESPERA = () => { const a = +anios()[0]; return `El año es siempre el de la parición: las inseminadas en la primavera de ${a-1} van con los partos de ${a}. Entran las inseminaciones de hace más de 330 días, para que ya hayan tenido tiempo de parir.`; };
const MEDIDAS_S = { ia:c_('Parieron de la inseminación',()=>true,r=>r.hijo,'partos de la inseminación','inseminaciones',()=>`Un parto es de la inseminación si fue antes de los ${cfg('limite_ia')} días. ${ESPERA()} Se cuentan los partos, no la preñez al tacto.`), pario:c_('Parieron (inseminación o repaso)',()=>true,r=>r.pario,'partos dentro de los 400 días','inseminaciones',()=>`Cuenta el parto sea de la inseminación o del repaso. ${ESPERA()} Se cuentan los partos, no la preñez al tacto.`), n:{t:'Vacas inseminadas',tipo:'n',dec:0,un:'',que:'inseminaciones',nota:()=>'Si una vaca se inseminó dos veces, cuenta dos. '+ESPERA()} };
const LISTOS = [['Peso al nacer por padre',{b:'t',m:'pn',g:'padre',s:'sexo',ult:5}],['Peso al nacer por camada',{b:'t',m:'pn',g:'anio',s:'sexo'}],['Elegidos para toro por padre',{b:'t',m:'eleg',g:'padre',min:20,ev:1}],['Hijas de reposición por padre',{b:'t',m:'madre',g:'padre',min:30}],['Reposición con segundo ternero, por padre',{b:'t',m:'repo2',g:'padre',min:5,cam:3}],['Segundo ternero por inseminación, por padre',{b:'t',m:'repo2ia',g:'padre',min:5,cam:3}],['Reposición que llegó a 4 partos, por padre',{b:'t',m:'repo4',g:'padre',min:20,tope:6}],['Siempre preñadas de inseminación, por padre',{b:'t',m:'repo4ia',g:'padre',min:20,tope:6}],['Machos medidos por padre',{b:'t',m:'med',g:'padre',ult:5,min:20}],['Motivos de descarte',{b:'t',m:'nd',g:'motivo'}],['Eficacia de la inseminación por toro',{b:'s',m:'ia',g:'padre',ult:5,min:30}],['Eficacia de la inseminación por año de parición',{b:'s',m:'ia',g:'anio'}],['Días de gestación por padre',{b:'t',m:'gest',g:'padre',ult:8,min:20}],['Docilidad por padre',{b:'t',m:'doc',g:'padre'}],['Motilidad del semen por padre',{b:'t',m:'mot',g:'padre'}],['Peso al nacer por edad de la madre',{b:'t',m:'pn',g:'edadM',s:'sexo',min:20}],['Peso al nacer por mes de parición',{b:'t',m:'pn',g:'mes',s:'cat',min:100}],['Mortandad según la edad de la madre',{b:'t',m:'muerte',g:'edadM'}]];
/* La cuenta, en palabras y con un ejemplo de los datos que se están viendo */
const mayus = s => s.charAt(0).toUpperCase()+s.slice(1);
const txt = v => typeof v==='function' ? v() : v||'';
function explicar(r, f){ const M = r.M, un = M.un&&M.un!=='%'?M.un:'', num = txt(M.num), den = txt(M.den), gr = (f.b==='s'?GRUPOS_S:GRUPOS)[f.g][0].toLowerCase(), i = r.series ? r.series.findIndex((_,k)=>r.filas.some(x=>x['n'+k]>1)) : -1, cs = x=>i<0?x.n:x['n'+i], x = [...r.filas].filter(x=>cs(x)>1).sort((a,b)=>(a.grupo==='Servicio natural')-(b.grupo==='Servicio natural') || cs(b)-cs(a))[0], quien = x ? (r.ord?mayus(gr)+' ':'')+esc(x.grupo)+(i<0?'':`, ${r.series[i].toLowerCase()}`) : '', n = x&&(i<0?x.n:x['n'+i]), v = x&&(i<0?x.v:x['v'+i]);
  const cuenta = M.tipo==='pct' ? `Para cada ${gr}: <b>${num}</b> dividido <b>${den}</b>, por 100.` : M.tipo==='prom' ? `Para cada ${gr}: se suma el <b>${txt(M.que)}</b> de todos los animales que tienen ese dato y se divide por <b>cuántos son</b>. Los que no lo tienen no cuentan.`.replace('se suma el <b>días','se suman los <b>días').replace(/se suma el <b>(nota|circunferencia|altura|concentración|movilidad|motilidad)/,'se suma la <b>$1') : `Para cada ${gr} se cuentan los <b>${txt(M.que)}</b>.`.replace('los <b>inseminaciones','las <b>inseminaciones');
  const ej = !x ? '' : M.tipo==='pct' ? `${quien}: ${nf(Math.round(v*n/100))} ${num} de ${nf(n)} ${den}. ${nf(Math.round(v*n/100))} ÷ ${nf(n)} = ${nf(v)}%.` : M.tipo==='prom' ? `${quien}: ${nf(n)} animales que suman ${nf(v*n,0)}${un||M.un}. ${nf(v*n,0)} ÷ ${nf(n)} = ${nf(v,Math.max(1,M.dec))}${un||M.un}.` : '';
  const solo = [f.desde||f.hasta ? (f.desde===f.hasta?`la camada ${f.desde}`:f.desde&&f.hasta?`las camadas ${f.desde} a ${f.hasta}`:f.desde?`las camadas desde ${f.desde}`:`las camadas hasta ${f.hasta}`).replace(/camadas?/,m=>f.b==='s'?(m==='camada'?'parición':'pariciones'):m) : '', f.sexo?(f.sexo==='M'?'machos':'hembras'):'', f.via?'hijos de '+f.via.toLowerCase():''].filter(Boolean);
  const nota = [txt(M.nota), f.g==='edadM' ? 'La edad es la que tenía la madre el día del parto, redondeada al año más cercano.' : '', f.g==='cat'||f.s==='cat' ? 'Vaquillona es la madre que tenía hasta 2 años el día del parto; vaca, la de 3 o más.' : '', f.g==='mes'&&/^pn/.test(f.m) ? 'En junio y julio paren sobre todo las vaquillonas, que tienen terneros más livianos. '+(f.s==='cat'?'Por eso van separadas de las vacas: así se ve el efecto del mes sin mezclarlo con el de la edad.':'Para no mezclar el mes con la edad, elegí Separar por: Madre vaquillona o vaca.') : '', M.tipo==='prom'||f.m==='pn36' ? (f.g==='padre'?'No está ajustado por campo ni por camada.':'No está ajustado por padre, campo ni camada.') : ''].filter(Boolean).join(' ');
  return `<section class="explica"><h2>Cómo se calcula</h2><p>${cuenta}</p>${ej?`<p><b>Ejemplo.</b> ${ej}</p>`:''}${nota?`<p>${nota}</p>`:''}<p>Estás viendo ${solo.length?solo.join(', '):'todos los datos'}: ${nf(r.total)} ${M.tipo==='pct'?den:M.tipo==='n'?txt(M.que):'animales con el dato'}.${r.sinGrupo?` Otros ${nf(r.sinGrupo)} quedan afuera porque les falta un dato: ${enumerar(r.falta)}.`:''}${r.fuera?` No se ${r.fuera===1?'muestra':'muestran'} ${nf(r.fuera)} ${r.fuera===1?'grupo':'grupos'} con menos de ${f.min} casos.`:''}${sinEvaluar(f)}</p></section>`; }
function sinEvaluar(f){ if(f.m!=='eleg' || f.g!=='padre') return ''; const ev = conEvaluacion(), g = {}; for(const x of baseTerneros()) if(x.sexo==='M' && x.padre && x.anio>=(f.desde||ev[0]||'') && (!f.hasta||x.anio<=f.hasta)){ const k = g[x.padre] = g[x.padre]||{n:0,ev:0}; k.n++; if(x.resultado) k.ev++; }
  const p = Object.entries(g).filter(([,k])=>!k.ev && k.n>=+f.min).sort((a,b)=>b[1].n-a[1].n).map(([n])=>esc(n)); return p.length?` Tampoco aparecen ${nf(p.length)} padres sin hijos evaluados: ${enumerar(p.length>8?[...p.slice(0,8),`${p.length-8} más`]:p)}. Para esos, mirá "Machos medidos por padre".`:''; }
function analizarDatos(f){ const M = (f.b==='s'?MEDIDAS_S:MEDIDAS)[f.m], pasan = (f.b==='s'?baseServicios():baseTerneros()).filter(r => (!f.desde||r.anio>=f.desde) && (!f.hasta||r.anio<=f.hasta) && (!f.sexo||r.sexo===f.sexo) && (!f.via||r.via===f.via) && (!M.de||M.de(r)) && (M.tipo!=='prom'||M.f(r)!=null)), conG = r => r[f.g]!=null && r[f.g]!=='' && (!f.s||r[f.s]!=null), filas = pasan.filter(conG);
  const g = new Map(), calc = rs => M.tipo==='n' ? rs.length : M.tipo==='prom' ? rs.reduce((a,r)=>a+M.f(r),0)/rs.length : 100*rs.filter(M.si).length/rs.length, series = f.s ? [...new Set(filas.map(r=>r[f.s]))].sort().slice(0,3) : [null];
  for(const r of filas){ const k = r[f.g]; if(!g.has(k)) g.set(k, []); g.get(k).push(r); }
  const nom = (k,v) => k==='mes'?MESES[+v]:k==='sexo'?(v==='M'?'Machos':'Hembras'):k==='color'?({N:'Negro',C:'Colorado'}[v]||v):v, min = +f.min||1, out = [];
  for(const [k,rs] of g){ if(rs.length<min) continue; const o = {k, grupo:nom(f.g,k), v:calc(rs), n:rs.length}; if(f.s) series.forEach((s,i)=>{ const x = rs.filter(r=>r[f.s]===s); o['v'+i] = x.length?calc(x):null; o['n'+i] = x.length; }); else if(M.extra) M.extra.forEach(([,fn],i)=>{ o['x'+i] = fn(rs); }); out.push(o); }
  const ord = (f.b==='s'?GRUPOS_S:GRUPOS)[f.g][1]; out.sort(ord ? (a,b)=>String(a.k).localeCompare(String(b.k),'es',{numeric:true}) : (a,b)=>b.v-a.v); return {M, filas:out, series:f.s?series.map(s=>nom(f.s,s)):null, ord:!!ord, total:filas.length, sinGrupo:pasan.length-filas.length, falta:[pasan.some(r=>r[f.g]==null||r[f.g]==='')&&(f.b==='s'?GRUPOS_S:GRUPOS)[f.g][0].toLowerCase(), f.s&&pasan.some(r=>r[f.s]==null)&&{sexo:'sexo',via:'tipo de servicio',equipo:'equipo',color:'color',cat:'edad de la madre'}[f.s]].filter(Boolean), fuera:g.size-out.length}; }
P.analizar = () => { const an = anios(), f = S.analizar = S.analizar || {b:'t', m:'pn', g:'padre', s:'sexo', min:'10', desde:an[4]||'', hasta:'', sexo:'', via:'', txt:''}; const G = f.b==='s'?GRUPOS_S:GRUPOS, MM = f.b==='s'?MEDIDAS_S:MEDIDAS; if(!MM[f.m]) f.m = Object.keys(MM)[0]; if(!G[f.g]) f.g = 'padre'; if(f.b==='s') f.s = f.sexo = f.via = ''; if(f.s===f.g) f.s = ''; const sx = MM[f.m].sexo; if(sx){ if(f.s==='sexo') f.s = ''; f.sexo = ''; }
  const r = analizarDatos(f), gr = G[f.g][0], fm = v => v==null?'':nf(v, r.M.dec)+(r.M.un==='%'?'%':''), op = (o)=>Object.entries(o).map(([k,v])=>[k, Array.isArray(v)?v[0]:v.t]);
  const cols = [{k:'grupo', t:gr}, ...(r.series?r.series.flatMap((s,i)=>[{k:'v'+i,t:s,num:1,f:x=>fm(x['v'+i])},{k:'n'+i,t:'Casos '+s.toLowerCase(),num:1}]):[]), {k:'v',t:r.series?'Todos':r.M.tipo==='pct'?'Porcentaje':r.M.t,num:1,f:x=>fm(x.v)}, ...(r.M.tipo==='n'?[]:r.M.tipo==='pct'&&!r.series?[{k:'si',t:mayus(txt(r.M.num)),num:1,o:x=>Math.round(x.v*x.n/100),f:x=>nf(Math.round(x.v*x.n/100))},{k:'n',t:mayus(txt(r.M.den)),num:1},...(r.M.extra||[]).map(([t,,un],i)=>({k:'x'+i,t,num:1,f:x=>un==='%'?pct(x['x'+i]):nf(x['x'+i])}))]:[{k:'n',t:'Casos',num:1}])]; if(r.M.cab && !r.series) cols.splice(2, cols.length, ...r.M.cab.map(([k,t])=>({...cols.find(c=>c.k===k), t}))); if(f.b==='s' && f.g==='anio'){ r.filas.forEach(x=>x.ins = String(+x.k-1)); cols.splice(1, 0, {k:'ins',t:'Inseminadas en'}); } S.analizarTit = `${r.M.t}${/ por |,/.test(r.M.t)?',':''} por ${gr.toLowerCase()}`;
  return cab('Analizar','Elegí una pregunta lista o armá la tuya. Todo se calcula en este equipo, también sin internet.') + `<div class="listos">${LISTOS.map(([t],i)=>`<button type="button" class="btn chico ${f.listo===i?'on':''}" data-a="listo" data-i="${i}">${t}</button>`).join('')}</div>
   <div class="filtros armar">${selF('analizar','b','Datos de',[['t','Terneros y toros'],['s','Inseminaciones']])}${selF('analizar','m','Qué medir',op(MM))}${selF('analizar','g','Agrupar por',op(G))}${f.b==='t'?selF('analizar','s','Separar por',[['','Nada'],...(MM[f.m].sexo?[]:[['sexo','Sexo']]),['cat','Madre vaquillona o vaca'],['via','Tipo de servicio'],['equipo','Equipo'],['color','Color']]):''}${selF('analizar','desde',f.b==='s'?'Partos desde':'Desde',[['','El principio'],...an])}${selF('analizar','hasta',f.b==='s'?'Partos hasta':'Hasta',[['','Hoy'],...an])}${f.b==='t'?(MM[f.m].sexo?'':selF('analizar','sexo','Sexo',[['','Todos'],['M','Machos'],['H','Hembras']]))+selF('analizar','via','Servicio',[['','Todos'],'Inseminación','Servicio natural','Embrión']):''}${selF('analizar','min','Mínimo de casos',['1','5','10','20','30','50','100'])}</div>
   <section class="grafico"><h2>${esc(S.analizarTit)}</h2>${r.filas.length?dibujar(r,fm):'<p class="vacio">No hay datos con esos filtros. Probá con más camadas o con menos casos mínimos.</p>'}</section>
   ${r.filas.length?explicar(r,f):`<p class="resumen">${txt(r.M.nota)}</p>`}${lista('analisis', cols, r.filas, {excel:S.analizarTit})}`; };
/* Cantidades y porcentajes: barras desde cero. Promedios: puntos, porque las diferencias son chicas. Años y edades: líneas. */
const COLS_S = ['#1f7a4a','#b8860b','#3f6fb0'];
function dibujar(r, fm){ const tel = innerWidth<700, ser = r.series||[null], val_ = (x,i)=>r.series?x['v'+i]:x.v, cas = (x,i)=>r.series?x['n'+i]:x.n, ley = r.series?`<div class="leyenda">${r.series.map((s,i)=>`<span><i style="background:${COLS_S[i]}"></i>${esc(s)}</span>`).join('')}</div>`:'', tip = (x,i)=>`data-tip="${esc(`${x.grupo}${r.series?', '+r.series[i].toLowerCase():''}|${fm(val_(x,i))}${r.M.un&&r.M.un!=='%'?r.M.un:''}|${r.M.tipo==='n'?'':nf(cas(x,i))+' casos'}`)}"`;
  const vs = r.filas.flatMap(x=>ser.map((_,i)=>val_(x,i))).filter(v=>v!=null), cero = r.M.tipo!=='prom'; let a = cero?0:Math.min(...vs), b = Math.max(...vs); if(!cero){ const m = (b-a)*.12||1; a -= m; b += m; } if(a===b) b = a+1;
  const paso = (()=>{ const x = (b-a)/(tel?3:5), p = 10**Math.floor(Math.log10(x)); return [1,2,5,10].map(k=>k*p).find(k=>k>=x); })(); a = cero?0:Math.floor(a/paso)*paso; b = Math.ceil(b/paso)*paso; const marcas = []; for(let t=a;t<=b+paso/1e6;t+=paso) marcas.push(+t.toFixed(6)); const et = v=>nf(v,2)+(r.M.un==='%'?'%':'');
  if(r.ord && r.filas.length>2){ const W = tel?360:900, H = tel?230:290, L = 46, R = 14, T = 12, B = 30, X = i=>L+(W-L-R)*(r.filas.length===1?.5:i/(r.filas.length-1)), Y = v=>T+(H-T-B)*(1-(v-a)/(b-a)), cortas = r.filas.map(x=>{ const g = String(x.grupo); return !tel ? g : MESES.includes(g) ? g.slice(0,3) : g==='12 o más' ? '12+' : g; }), cada = Math.ceil(r.filas.length/(tel?(cortas.every(g=>g.length<4)?12:6):16));
    return ley+`<svg class="gr" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(S.analizarTit)}">${marcas.map(t=>`<line class="rej" x1="${L}" x2="${W-R}" y1="${Y(t)}" y2="${Y(t)}"/><text class="eje" x="${L-7}" y="${Y(t)+4}" text-anchor="end">${et(t)}</text>`).join('')}${r.filas.map((x,i)=>i%cada?'':`<text class="eje" x="${X(i)}" y="${H-9}" text-anchor="${i&&i===r.filas.length-1&&cortas[i].length>6?'end':'middle'}">${esc(cortas[i])}</text>`).join('')}
     ${ser.map((_,i)=>`<path class="lin" stroke="${COLS_S[i]}" d="${r.filas.map((x,j)=>({x:X(j),v:val_(x,i)})).filter(p=>p.v!=null).map((p,j)=>(j?'L':'M')+p.x.toFixed(1)+' '+Y(p.v).toFixed(1)).join('')}"/>${r.filas.map((x,j)=>val_(x,i)==null?'':`<circle cx="${X(j)}" cy="${Y(val_(x,i))}" r="4" fill="${COLS_S[i]}" class="pt"/><circle cx="${X(j)}" cy="${Y(val_(x,i))}" r="13" class="zona" ${tip(x,i)}/>`).join('')}`).join('')}</svg>`; }
  const vis = r.filas.slice(0,25), fila = r.series&&cero?ser.length*13+8:24, W = tel?360:900, L = tel?118:190, R = 58, T = 6, B = 26, H = T+B+vis.length*fila, X = v=>L+(W-L-R)*(v-a)/(b-a);
  return ley+`<svg class="gr" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(S.analizarTit)}">${marcas.map(t=>`<line class="rej" x1="${X(t)}" x2="${X(t)}" y1="${T}" y2="${H-B}"/><text class="eje" x="${X(t)}" y="${H-8}" text-anchor="middle">${et(t)}</text>`).join('')}${vis.map((x,j)=>{ const y = T+j*fila, c = y+fila/2, g = String(x.grupo), mx = tel?13:26;
     let h = `<text class="cat" x="${L-9}" y="${c+4}" text-anchor="end">${esc(g.length>mx?g.slice(0,mx-1)+'…':g)}</text>`;
     if(cero) ser.forEach((_,i)=>{ const v = val_(x,i); if(v==null) return; const al = r.series?11:15, yy = r.series?y+4+i*13:c-al/2, w = Math.max(1.5,X(v)-L), q_ = Math.min(4,w); h += `<path d="M${L} ${yy}h${w-q_}a${q_} ${q_} 0 0 1 ${q_} ${q_}v${al-2*q_}a${q_} ${q_} 0 0 1 ${-q_} ${q_}h${-(w-q_)}z" fill="${COLS_S[i]}"/>${r.series?'':`<text class="valor" x="${X(v)+6}" y="${c+4}">${fm(v)}</text>`}<rect class="zona" x="${L}" y="${yy-1}" width="${W-L}" height="${al+2}" ${tip(x,i)}/>`; });
     else { const xs = ser.map((_,i)=>val_(x,i)).filter(v=>v!=null).map(X); if(xs.length>1) h += `<line class="une" x1="${Math.min(...xs)}" x2="${Math.max(...xs)}" y1="${c}" y2="${c}"/>`; ser.forEach((_,i)=>{ const v = val_(x,i); if(v==null) return; h += `<circle class="pt" cx="${X(v)}" cy="${c}" r="5" fill="${COLS_S[i]}"/><circle class="zona" cx="${X(v)}" cy="${c}" r="12" ${tip(x,i)}/>`; }); if(!r.series) h += `<text class="valor" x="${X(x.v)+10}" y="${c+4}">${fm(x.v)}</text>`; }
     return h; }).join('')}</svg>${r.filas.length>25?`<p class="resumen">El gráfico muestra los primeros 25 de ${r.filas.length}. La tabla los tiene todos.</p>`:''}`; }
function verTip(e){ const z = e.target.closest && e.target.closest('[data-tip]'), t = $('#tip'); if(!z){ t.hidden = true; return; } const [a,b,c] = z.dataset.tip.split('|'); t.innerHTML = `<b>${esc(b)}</b><span>${esc(a)}</span>${c?`<span>${esc(c)}</span>`:''}`; t.hidden = false; const p = e.touches?e.touches[0]:e, w = t.offsetWidth; t.style.left = Math.max(6, Math.min(innerWidth-w-6, p.clientX+14))+'px'; t.style.top = Math.max(6, p.clientY-t.offsetHeight-14)+'px'; }
document.addEventListener('pointermove', verTip); document.addEventListener('pointerdown', verTip); document.addEventListener('scroll', ()=>{ $('#tip').hidden = true; }, true);

const DESCARGAS = [['Vacas activas','Con sus crías, pesos y último parto','vacas','rodeo',{ver:'activas',txt:''},'vacas'],['Vaquillonas sin parto','','vacas','rodeo',{ver:'vaquillonas',txt:''},'vacas'],['Todas las vacas que parieron','','vacas','rodeo',{ver:'todas',txt:''},'vacas'],['Partos','De la camada elegida','partos',undefined,{regla:'',equipo:'',txt:''},'partos',1],['Toritos','Evaluación, mediciones y semen','toros','toritos',{estado:'',txt:''},'toritos',1],['Planilla de venta','Con los datos de la madre','toros','venta',{estado:'',txt:''},'venta',1],['Padres','Resultados de sus hijos','toros','padres',{estado:'',txt:''},'padres',1],['Servicios','Un renglón por lote y fecha','vacas','servicios',{ver:'activas',txt:''},'serv']];
P.descargas = () => { if(sinBajar()) return cab('Descargar','Tu perfil es solo para mirar: no descarga datos.'); S.desc = S.desc || {anio:anios()[0]||''}; return cab('Descargar','Cada descarga es un Excel con los datos de este equipo, también sin internet.') + `<div class="filtros">${selAnio('desc')}</div><div class="tipos">${DESCARGAS.map(([t,d,,,,,c],i)=>`<button type="button" class="tipo" data-a="bajarLista" data-i="${i}"><b>${t}${c?' '+(S.desc.anio||'todas las camadas'):''}</b><span>${d}</span></button>`).join('')}<button type="button" class="tipo" data-a="todoExcel"><b>Todo en un Excel</b><span>Animales, partos, servicios, mediciones y más, en hojas separadas</span></button><button type="button" class="tipo" data-a="bajarBase"><b>Base completa (.db)</b><span>Para R, Python o tu programador</span></button></div>`; };
P.mas = () => cab('Más','') + `<div class="tipos mas">${[...(sinBajar()?[]:[['descargas','Descargar'],['manga','Llevar a la manga']]),...(soloMira()?[]:[['cargar','Cargar planillas'],['pendientes','Pendientes'],['ajustes','Ajustes']]),...(Nube.on&&!App.demo&&Nube.rol==='admin'?[['personas','Personas']]:[]),['copias',Nube.on?'Nube y copias':'Copias y seguridad']].map(([h,t])=>`<a class="tipo" href="#/${h}"><b>${t}</b></a>`).join('')}</div>`;
Object.assign(A, {
  listo:e=>{ const i = +e.dataset.i, [,c] = LISTOS[i], an = anios(); S.analizar = {b:c.b, m:c.m, g:c.g, s:c.s||'', min:String(c.min||(c.g==='padre'?10:1)), desde:c.ev?conEvaluacion()[0]||'':c.cam?ultCamada(c.cam):c.ult?an[c.ult-1]||'':'', hasta:c.cam||c.tope?ultCamada(c.cam||c.tope):'', sexo:'', via:'', listo:i}; pintar(true); },
  bajarLista:e=>{ const [t,,pag,sub,est,id,c] = DESCARGAS[+e.dataset.i], ant = S[pag], sa = S.sub; S[pag] = {...est, ...(c||pag==='toros'?{anio:S.desc.anio}:{})}; P[pag](sub); const l = Listas[id]; S[pag] = ant; S.sub = sa; delete Listas[id]; if(!l.filas.length) return toast('No hay datos de esa camada'); bajarExcel(`Flores Chicas ${t}${c&&S.desc.anio?' '+S.desc.anio:''}`, [[t, hojaExcel(l.columnas.filter(x=>x.t), l.filas)]]); toast(`${nf(l.filas.length)} filas descargadas`); }
});

/* ================= Versión de teléfono =================
   Las mismas pantallas y los mismos datos, dibujados como una app: barra con volver, pestañas abajo, renglones en lugar de tablas.
   En pantallas anchas no interviene. */
const icono = (n, c='') => `<svg class="ic ${c}" viewBox="0 0 24 24" aria-hidden="true">${ICONOS[n]}</svg>`;
const ICONOS = {
  inicio:'<path d="M4 11.2 12 4l8 7.2V19a1.5 1.5 0 0 1-1.5 1.5h-4V15h-5v5.500h-4A1.500 1.500 0 0 1 4 19z"/>',
  partos:'<path d="M10 3h4v3.600c0 .9.600 1.500 1.400 1.800l2.600 1c.900.300 1.500 1.200 1.500 2.100V19a2 2 0 0 1-2 2h-11a2 2 0 0 1-2-2v-7.500c0-.9.600-1.800 1.500-2.100l2.600-1c.800-.300 1.400-.9 1.400-1.800z"/><path d="M12 12.500v5M9.500 15h5"/>',
  vacas:'<path d="M7.500 8.500C5.500 6.600 3.500 6.500 2.500 7c.3 2.200 1.900 3.700 4.300 3.700M16.500 8.500c2-1.900 4-2 5-1.500-.3 2.200-1.900 3.700-4.300 3.700"/><path d="M7 9.500C7 6.500 9 4.500 12 4.500s5 2 5 5c0 2.400-.8 3.700-.8 5.700 0 3-1.700 5.300-4.200 5.300s-4.200-2.300-4.200-5.300c0-2-.8-3.300-.8-5.700z"/><path d="M8 15.200c1.200-.9 2.500-1.200 4-1.200s2.800.300 4 1.200"/><path d="M10.500 17.300h.01M13.500 17.300h.01M9.800 10.800h.01M14.200 10.800h.01" class="pto"/>',
  toros:'<path d="M7 7.800C5 6 3 6 2 6.600c.4 2.200 2 3.600 4.400 3.500M17 7.800c2-1.800 4-1.800 5-1.200-.4 2.200-2 3.600-4.400 3.500"/><path d="M6.300 9.200C6.300 5.800 8.600 3.800 12 3.800s5.700 2 5.700 5.400c0 2.300-1 3.300-1 5.200 0 2.700-1.900 4.300-4.700 4.300s-4.700-1.600-4.700-4.300c0-1.900-1-2.900-1-5.200z"/><path d="M9.600 10h.01M14.400 10h.01" class="pto"/><path d="M10.300 16.300c-.9 3 .3 5 1.700 5s2.600-2 1.700-5"/>',
  mas:'<path d="M4 7h16M4 12h16M4 17h16"/>', buscar:'<circle cx="10.500" cy="10.500" r="6.500"/><path d="m15.500 15.500 5 5"/>', volver:'<path d="M15 4.500 7.500 12l7.500 7.500"/>', ir:'<path d="m9 5 7 7-7 7"/>',
  analizar:'<path d="M4 20.500h16M6.500 17v-5M12 17V5M17.500 17V9"/>', descargas:'<path d="M12 4v11M7.500 11l4.500 4.500 4.500-4.500M4.500 19.500h15"/>', manga:'<rect x="6" y="3" width="12" height="18" rx="2.500"/><path d="M9.500 7.500h5M9.500 11h5M9.500 14.500h3"/>',
  cargar:'<path d="M12 16V5M7.500 9.500 12 5l4.500 4.500M4.500 19.500h15"/>', pendientes:'<circle cx="12" cy="12" r="8.500"/><path d="M12 7.500V12l3 2"/>', ajustes:'<path d="M4 7.500h9M18 7.500h2M4 16.500h2M11 16.500h9"/><circle cx="15.500" cy="7.500" r="2.500"/><circle cx="8.500" cy="16.500" r="2.500"/>',
  personas:'<circle cx="9" cy="8.500" r="3.300"/><path d="M3 19.500c.4-3.600 2.700-5.500 6-5.500s5.600 1.900 6 5.500M15.500 5.600a3.300 3.300 0 0 1 0 5.900M17.500 14.400c2 .7 3.200 2.400 3.500 5.100"/>',
  copias:'<path d="M7 18.500a4.500 4.500 0 0 1-.5-9 6 6 0 0 1 11.500 1.300 3.900 3.900 0 0 1-.5 7.700z"/>', ok:'<path d="M7 18.500a4.500 4.500 0 0 1-.5-9 6 6 0 0 1 11.500 1.300 3.900 3.900 0 0 1-.5 7.700z"/><path d="m9.200 13.300 2.100 2.100 3.700-3.900"/>', sin:'<path d="M9.500 6.700A6 6 0 0 1 18 10.800a3.900 3.900 0 0 1 2 6.700M16.500 18.500H7a4.500 4.500 0 0 1-.5-9M4 4l16 16"/>',
  baja:'<path d="M20 12a8 8 0 1 1-2.500-5.800M20 3.500V7h-3.500"/>', editar:'<path d="M4.500 19.500h4L19 9l-4-4L4.500 15.500zM13 7l4 4"/>'
};
$('#abajo').innerHTML = [['partos','Partos'],['vacas','Vacas'],['inicio','Buscar'],['toros','Toros'],['mas','Más']].map(([k,t])=>k==='inicio' ? `<button type="button" data-a="abrirBuscar" data-p="inicio">${icono('buscar')}<span>${t}</span></button>` : `<a href="#/${k}" data-p="${k}">${icono(k)}<span>${t}</span></a>`).join('');
const chico = matchMedia('(max-width:700px)');
const esApp = () => chico.matches;
chico.addEventListener('change', () => { if(App.db && !document.body.classList.contains('cerrado')) pintar(true); });

/* ---- últimas fichas que se abrieron en este teléfono ---- */
const Vistas = { k:'cabana-vistas', leer(){ try { return JSON.parse(localStorage.getItem(this.k)||'[]'); } catch(e){ return []; } },
  sumar(id){ if(App.demo) return; try { localStorage.setItem(this.k, JSON.stringify([id, ...this.leer().filter(x=>x!==id)].slice(0,12))); } catch(e){} }, borrar(){ try { localStorage.removeItem(this.k); } catch(e){} } };

/* ---- renglones ---- */
const celda = (o) => `<${o.h?`a href="${o.h}"`:'div'} class="fila">${o.ic?icono(o.ic):''}<span class="f-izq"><span class="f-t">${o.t}</span>${o.s?`<span class="f-s">${o.s}</span>`:''}</span>${o.v||o.w?`<span class="f-der">${o.v?`<b>${o.v}</b>`:''}${o.w?`<span>${o.w}</span>`:''}</span>`:''}${o.h?icono('ir','ch'):''}</${o.h?'a':'div'}>`;
const chapita = (idv, vacio='Sin caravana', gris) => idv ? `<span class="carav ${gris?'gris-c':''}">${esc(idv)}</span>` : `<i>${vacio}</i>`;
const junta = xs => xs.filter(Boolean).join(', ');
const salio = a => { const g = a.sexo==='H'?'a':'o'; return {Muerte:'muert'+g,Venta:'vendid'+g,Descarte:'descartad'+g}[a.baja_motivo]||esc(a.baja_motivo.toLowerCase()); };
const sexoT = s => s==='M'?'Macho':s==='H'?'Hembra':'';
const filaAnimal = a => { const esta = a.activo || a.nombre || a.tipo==='EXTERNO', anio = a.fecha_nac&&a.fecha_nac.slice(0,4); return celda({h:'#/ficha/'+a.id, t:(a.nombre?`<b class="nom">${esc(a.nombre)}</b> `:'')+(a.idv||!a.nombre?chapita(a.idv, undefined, !esta):''), s:junta([sexoT(a.sexo), !anio?'':esta&&!a.baja_motivo?edad(a.fecha_nac):`${a.sexo==='M'?'nacido':'nacida'} en ${anio}`, a.padre?'padre '+esc(a.padre):'', a.baja_motivo?`<span class="rojo">${salio(a)}</span>`:esta?'':'sin caravana activa'])}); };
const FILA = { // cómo se ve cada lista en el teléfono
  vacas:r=>celda({h:'#/ficha/'+r.id, t:chapita(r.idv), s:junta([padreT(r), r.fecha_nac?'nació en '+r.fecha_nac.slice(0,4):'']), v:r.n?`${nf(r.n)} ${r.n===1?'cría':'crías'}`:'', w:r.pn!=null?`promedio ${nf(r.pn)} kg`:''}),
  partos:r=>celda({h:'#/ficha/'+r.id, t:chapita(r.idv), s:junta([sexoT(r.sexo), r.madre?'madre <span class="nw">'+esc(r.madre)+'</span>':'', r.padre?(r.padre_id?'padre '+esc(r.padre):'servicio natural'):'', r.es_embrion?'embrión':'', r.baja_motivo==='Muerte'?'<span class="rojo">murió</span>':'']), v:r.peso_nac!=null?nf(r.peso_nac)+' kg':'', w:verFecha(r.fecha)}),
  toritos:r=>celda({h:'#/ficha/'+r.id, t:chapita(r.idv), s:junta([padreT(r), r.madre?'madre <span class="nw">'+esc(r.madre)+'</span>':'']), v:`<span class="est e-${norm(r.estado).replace(/ /g,'-')}">${esc(r.estado)}</span>`, w:(r.peso2??r.peso1)!=null?`${nf(r.peso2??r.peso1)} kg${(r.ce2??r.ce1)!=null?`, CE ${nf(r.ce2??r.ce1)}`:''}`:esc(r.desc_post||r.motivo||'')}),
  padres:r=>celda({h:'#/'+(r.id?'ficha/'+r.id:'natural'), t:`<b class="nom">${esc(r.padre)}</b>`, s:junta([r.pn!=null?`al nacer ${nf(r.pn)} kg`:'', r.evaluados?`${pct(r.pctEleg)} elegidos de ${nf(r.evaluados)}`:r.machos?'sin evaluación cargada':'']), v:nf(r.crias)+' crías', w:esc(r.origen||'')}),
  serv:r=>celda({t:`<b class="nom">${verFecha(r.fecha)}</b>`, s:`${esc(r.lote)}<br>${esc((r.toros||'').replace(/,/g,', '))}`, v:nf(r.n)+' vacas', w:r.partos?`${nf(r.partos)} ya parieron`:({IA:'inseminación',NATURAL:'servicio natural',EMBRION:'embriones'})[r.tipo]}),
  venta:r=>celda({h:'#/ficha/'+r.id, t:chapita(r.idv), s:junta([padreT(r), r.madre?'madre <span class="nw">'+esc(r.madre)+'</span>':'', r.doc!=null?'docilidad '+nf(r.doc):'']), v:r.ce_ult!=null?'CE '+nf(r.ce_ult):'', w:r.mot!=null?`motilidad ${nf(r.mot)}%`:''}),
  crias:r=>filaCria(r), deLaMadre:r=>filaCria(r)
};
const padreT = r => r.padre_id ? 'Padre '+esc(r.padre) : r.padre ? 'Servicio natural' : '';
const filaCria = r => { const d = destinoCria(r), act = location.hash==='#/ficha/'+r.id; return celda({h:act?'':'#/ficha/'+r.id, t:chapita(r.idv)+(act?' <small>este</small>':''), s:junta([sexoT(r.sexo), r.padre_id?'padre '+esc(r.padre):'servicio natural', r.es_embrion?'embrión':''])+(d?`<br><span class="${r.baja_motivo||r.resultado==='DESCARTE'?'rojo':'verde'}">${esc(d)}</span>`:''), v:r.peso_nac!=null?nf(r.peso_nac)+' kg':'', w:verFecha(r.fecha_nac)}); };
function pintarFilas(id){ const st = Listas[id], f = ordenar(st); st.vistos = Math.min(Math.max(st.vistos||0, 40), f.length); st.listas = f;
  return `<div class="grupo">${f.slice(0, st.vistos).map(FILA[id]).join('')}</div>${st.vistos<f.length?`<div class="mas-filas" data-l="${id}">Cargando más…</div>`:''}`; }
/* al llegar al final se agregan más renglones, sin páginas */
function seguirFilas(){ const z = $('.mas-filas'); if(!z || z.getBoundingClientRect().top > innerHeight+900) return; const st = Listas[z.dataset.l], a = st.vistos; st.vistos = Math.min(a+60, st.listas.length); z.previousElementSibling.insertAdjacentHTML('beforeend', st.listas.slice(a, st.vistos).map(FILA[z.dataset.l]).join('')); if(st.vistos>=st.listas.length) z.remove(); }

/* ---- pantallas propias ---- */
const T = {};
T.inicio = () => { if(!val('SELECT count(*) FROM animal')) return P.inicio();
  const an = anios()[0], c = camadaDe(an), v = Vistas.leer().slice(0,6).map(unAnimal).filter(Boolean), al = an ? val('SELECT count(*) FROM parto WHERE alerta IS NOT NULL AND substr(fecha,1,4)=?',[an]) : 0, pend = soloMira()?0:val("SELECT count(*) FROM pendiente WHERE estado='ABIERTO'");
  return avisosInicio() + `<button type="button" class="buscador" data-a="abrirBuscar">${icono('buscar')}<span>IDV, caravana o nombre</span></button>
   ${v.length?`<h2>Últimas que viste</h2><div class="grupo">${v.map(filaAnimal).join('')}</div>`:''}
   ${c?`<h2>Camada ${an}</h2><div class="cifras">${cifra(nf(c.n),'terneros')}${cifra(nf(c.pn)+' kg','promedio al nacer')}${cifra(nf(c.m),'machos')}${cifra(nf(c.h),'hembras')}</div><p class="resumen">Murieron ${nf(c.mu)}, el ${pct(100*c.mu/c.n)}.${c.em?` Por embrión: ${nf(c.em)}.`:''}</p>`:''}
   <div class="grupo">${al?celda({h:'#/partos/alertas',ic:'pendientes',t:`${nf(al)} partos con el padre dudoso`}):''}${pend?celda({h:'#/pendientes',ic:'pendientes',t:`${nf(pend)} filas pendientes de una carga`}):''}${doblesHoy(an)?celda({h:'#/dobles',ic:'pendientes',t:`${nf(doblesHoy(an))} ${doblesHoy(an)===1?'vaca':'vacas'} con dos partos`}):''}${celda({h:'#/analizar',ic:'analizar',t:'Analizar datos'})}${sinBajar()?'':celda({h:'#/descargas',ic:'descargas',t:'Descargar planillas'})}</div>`; };
const cifra = (v, t) => v===''||v==null ? '' : `<div><b>${v}</b><span>${t}</span></div>`;
T.natural = () => `<section class="parte">${P.natural()}</section>`;
T.mas = () => { const g = xs => `<div class="grupo">${xs.map(([h,t,s])=>celda({h:'#/'+h, ic:h, t, s})).join('')}</div>`; return g([['inicio','Inicio']]) + g([['analizar','Analizar datos'],...(sinBajar()?[]:[['descargas','Descargar planillas'],['manga','Llevar a la manga']])]) + (soloMira()?'':g([['cargar','Cargar planillas'],['pendientes','Pendientes'],...(Nube.on&&!App.demo&&Nube.rol!=='admin'?[]:[['ajustes','Ajustes']])])) + (Nube.on&&!App.demo&&Nube.rol==='admin'?g([['personas','Personas','Quién puede entrar']]):'') + g([['copias',Nube.on?'Nube y copias':'Copias y seguridad',esc(estadoCopia().t)]]); };

/* La ficha entera en una sola pantalla, con accesos arriba para saltar a cada parte. */
T.ficha = id => { const a = datosFicha(id); if(!a) return cab('No encontré esa ficha'); Vistas.sumar(a.id);
  const f = (t, v, h) => v===''||v==null ? '' : h ? `<a class="par" href="${h}"><span>${t}</span><b>${v}</b>${icono('ir','ch')}</a>` : `<div class="par"><span>${t}</span><b>${v}</b></div>`;
  const k = a.sexo==='H' ? resumenCrias(a.id) : null, pa = a.sexo!=='H' ? resumenPadres('', a.id)[0] : null, md = a.sexo==='M' ? q('SELECT * FROM medicion WHERE animal_id=? ORDER BY fecha',[a.id]) : [], ultimo = c => { for(let i=md.length-1;i>=0;i--) if(md[i][c]!=null) return md[i][c]; return null; }, partes = [];
  const up = k && val('SELECT max(fecha) FROM parto WHERE parida_id=?',[a.id]), pesoN = a.peso_nac!=null?nf(a.peso_nac)+' kg':'';
  const vaca = !!(k&&k.crias.length);
  const cif = vaca ? cifra(nf(k.crias.length),k.crias.length===1?'cría':'crías')+cifra(k.pn!=null?nf(k.pn)+' kg':'','promedio al nacer')+cifra(pct(k.pct36),`de más de ${cfg('pn_alto')} kg`)+cifra(verFecha(up),'último parto') : pa ? cifra(nf(pa.crias),'crías')+cifra(pa.pn!=null?nf(pa.pn)+' kg':'','promedio al nacer')+cifra(pa.evaluados?pct(pa.pctEleg):'','elegidos para toro') : md.length ? cifra(ultimo('peso')!=null?nf(ultimo('peso'))+' kg':'','último peso')+cifra(nf(ultimo('ce')),'CE')+cifra(nf(ultimo('altura')),'altura')+cifra(nf(ultimo('docilidad')),'docilidad') : '';
  const est = a.baja_fecha||a.baja_motivo ? `<span class="chapa baja">${esc(a.baja_motivo||'Baja')} ${verFecha(a.baja_fecha)}</span>` : a.tipo==='EXTERNO' ? '<span class="chapa">Toro externo</span>' : a.ide ? '<span class="chapa ok">Con caravana activa</span>' : '';
  const nac = a.pid?`<div class="grupo">${f('Fecha',verFecha(a.fparto))}${f('Equipo',esc(a.equipo))}${f('Rodeo',esc(a.rodeo))}${f('Dificultad',esc(a.dificultad)||'ninguna')}${f('Color',a.color==='C'?'Colorado':a.color==='N'?'Negro':esc(a.color))}${f('Padre asignado por',esc(reglaTxt(a)))}${f('Gestación',a.dias_gestacion?a.dias_gestacion+' días':'')}${f('Observaciones',esc(a.obs_parto))}</div>`:'';
  partes.push(['Datos', `${a.es_embrion?`<p class="aviso-caja emb">Hijo de trasplante embrionario. Lo gestó la receptora ${tag(a.receptora,a.receptora_id)}. La madre y el padre que figuran son los donantes.</p>`:''}${a.alerta?`<p class="aviso-caja">${esc(a.alerta)}.</p>`:''}
    <div class="grupo">${f(a.sexo==='H'?'Su peso al nacer':'Peso al nacer',pesoN)}${a.padre_id?f('Padre',esc(a.padre),'#/ficha/'+a.padre_id):f('Padre',a.padre_sn&&a.pid?'Servicio natural':'')}${f('Madre',esc(a.madre||(a.madre_id?'sin caravana':'')),a.madre_id&&'#/ficha/'+a.madre_id)}${f('Origen',esc(a.origen))}${f('Recomendación',esc(a.recomendacion))}</div>
    ${vaca?'':nac?'<h3>Su nacimiento</h3>'+nac:''}${a.obs?`<p class="nota-f">${esc(a.obs)}</p>`:''}${seccionReceptora(a)}`]);
  if(a.sexo==='M'){ const e = evaluacionTel(a, md); if(e) partes.push(['Evaluación', e]); }
  if(k){ partes.push(['Crías', vaca ? bloqueCrias(k,a)+'<h3>Una por una</h3>'+tablaCrias('crias',k.crias) : '<p class="vacio">Todavía no tiene crías cargadas.</p>']); const sv = serviciosDe(a.id); if(sv.length) partes.push(['Servicios', `<div class="grupo">${sv.map(s=>celda({t:`<b class="nom">${esc(s.toro||'Sin toro')}</b>`, s:junta([{IA:'Inseminación',NATURAL:'Servicio natural',EMBRION:'Embrión'}[s.tipo], s.donante?'donante '+esc(s.donante):'', esc(s.lote), esc(s.obs)])+'<br>'+resultadoServicio(s), v:verFecha(s.fecha)})).join('')}</div>`]); }
  if(pa || a.tipo==='EXTERNO') partes.push(['Hijos', pa?detallePadre(pa):'<p class="vacio">Todavía no tiene hijos cargados.</p>']);
  if(vaca && nac) partes.push(['Nacimiento', nac]);
  if(llevaMadre(a)) partes.push([a.sexo==='H'?'Su madre':'Madre', seccionDatosMadre(a)]);
  const TIT = {Datos:'', Madre:'', 'Su madre':'', Nacimiento:'<h2>Su nacimiento</h2>', 'Evaluación':'', 'Crías':'<h2>Sus crías</h2>', Servicios:'<h2>Servicios</h2>', Hijos:'<h2>Como padre</h2>'};
  return `<div class="heroe">${caravanaGrande(a)}<div><p class="h1">${a.nombre?esc(a.nombre):sexoT(a.sexo)||'Sin sexo cargado'}</p><p>${junta([a.nombre?sexoT(a.sexo):'', a.fecha_nac&&!a.baja_fecha?edad(a.fecha_nac):''])}</p><p>${a.fecha_nac?`${a.sexo==='M'?'Nacido':'Nacida'} el ${verFecha(a.fecha_nac)}`:'Sin fecha de nacimiento'}</p>${est}</div></div>${cif?`<div class="cifras ${vaca?'':'heroe-c'}">${cif}</div>`:''}
   ${partes.length>1?`<nav class="saltos" aria-label="Partes de la ficha">${partes.map(([t],i)=>`<button type="button" data-a="saltar" data-i="${i}" class="${i?'':'on'}">${t}</button>`).join('')}</nav>`:''}
   ${partes.map(([t,h],i)=>`<section class="parte" id="parte-${i}">${TIT[t]}${h}</section>`).join('')}${soloMira()?'':`<div class="acc-f">${btn('Corregir datos','editar',{d:`data-id="${a.id}"`})}${a.baja_motivo?btn('Anular la baja','anularBaja',{d:`data-id="${a.id}"`}):btn('Registrar baja','baja',{d:`data-id="${a.id}"`})}</div>`}${seccionHistorial(a)}`; };
/* mediciones y semen: cada fecha es una columna, para compararlas de un vistazo */
const comparar = (cols, reng) => { const r = reng.filter(([,vs])=>vs.some(v=>v!==''&&v!=null)); return `<div class="compara"><table><thead><tr><th></th>${cols.map(c=>`<th>${c}</th>`).join('')}</tr></thead><tbody>${r.map(([t,vs])=>`<tr><td>${t}</td>${vs.map(v=>`<td>${v??''}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`; };
function evaluacionTel(a, md){ const ev = q('SELECT * FROM evaluacion WHERE animal_id=? ORDER BY fecha,id',[a.id]), sm = q('SELECT * FROM seminal WHERE animal_id=? ORDER BY fecha',[a.id]), sv = q('SELECT * FROM servicio_toro WHERE animal_id=? ORDER BY fecha',[a.id]), de = (xs, fn) => xs.map(fn), obs = xs => xs.filter(m=>m.obs).map(m=>`<p class="resumen">${verFecha(m.fecha)}: ${esc(m.obs)}</p>`).join('');
  return (ev.length?`<h2>Evaluación</h2><div class="grupo">${ev.map(e=>celda({t:`<b class="nom ${e.resultado==='ELEGIDO'?'verde':'rojo'}">${e.resultado==='ELEGIDO'?'Elegido para toro':'Descarte'}</b>`, s:junta([e.motivo?'por '+esc(e.motivo.toLowerCase()):'', e.etapa==='EVALUACION'?'':'en la '+esc(e.etapa), esc(e.obs)]), v:verFecha(e.fecha)})).join('')}</div>`:'') +
   (md.length?`<h2>Mediciones</h2>${comparar(de(md,m=>NUM_ORD(m.numero)),[['Fecha',de(md,m=>verFecha(m.fecha))],['Edad',de(md,m=>edad(a.fecha_nac,m.fecha))],['Peso',de(md,m=>m.peso==null?'':nf(m.peso)+' kg')],['CE',de(md,m=>nf(m.ce))],['Altura',de(md,m=>nf(m.altura))],['Docilidad',de(md,m=>nf(m.docilidad))]])}${obs(md)}`:'') +
   (sm.length?`<h2>Calidad seminal</h2>${comparar(de(sm,m=>verFecha(m.fecha)),[['Edad',de(sm,m=>edad(a.fecha_nac,m.fecha))],['Concentración',de(sm,m=>nf(m.concentracion))],['Movilidad',de(sm,m=>nf(m.movilidad))],['Motilidad',de(sm,m=>m.motilidad==null?'':nf(m.motilidad)+'%')],['CE',de(sm,m=>nf(m.ce))]])}${obs(sm)}`:'') +
   (sv.length?`<h2>Servicio</h2><div class="grupo">${sv.map(s=>celda({t:esc(s.lote||'Servicio'), s:esc(s.obs), v:verFecha(s.fecha)})).join('')}</div>`:''); }

/* ---- barra de arriba ---- */
const TITULOS = {partos:'Partos',vacas:'Vacas',toros:'Toros',mas:'Más',analizar:'Analizar',descargas:'Descargar',manga:'Llevar a la manga',cargar:'Cargar planillas',pendientes:'Pendientes',dobles:'Vacas con dos partos',ajustes:'Ajustes',copias:'Nube y copias',personas:'Personas',natural:'Servicio natural'};
const RAIZ = ['inicio','partos','vacas','toros','mas'];
const marcarPestana = p => $$('#abajo [data-p]').forEach(a=>a.classList.toggle('on', a.dataset.p===p));
function barraApp(f, sub){ const b = document.body; b.dataset.pag = f; b.classList.toggle('raiz', RAIZ.includes(f)); if(!esApp()) return;
  let t = TITULOS[f]||''; if(f==='ficha'){ const a = q1('SELECT idv,nombre FROM animal WHERE id=?',[+sub]); t = a ? a.idv||a.nombre||'Sin caravana' : 'Ficha'; } $('#titulo').textContent = t;
  if(RAIZ.includes(f)) Nav.raiz = f; marcarPestana(RAIZ.includes(f)?f:Nav.raiz);
  const l = Object.keys(Listas).find(k=>$('#L-'+k) && Listas[k].o.excel); $('#accion').innerHTML = l && f!=='analizar' ? `<button type="button" data-a="excel" data-l="${l}" aria-label="Bajar esta lista a Excel">${icono('descargas')}</button>` : ''; }
function estadoApp(e){ const corto = /^Bajando (\d+%)/.exec(e.t), txt = e.c==='mal' ? e.t.replace(' cambios','').replace('Sin internet, falta subir','Falta subir').replace('Sin carpeta de copias','Copias') : corto ? corto[1] : ''; return `<a href="#/copias" class="ec ${e.c}" aria-label="${esc(e.t)}">${icono(e.c==='sin'?'sin':e.c==='baja'?'baja':e.c==='ok'?'ok':'copias', e.c==='baja'?'gira':'')}${txt?`<span>${esc(txt)}</span>`:''}</a>`; }

/* ---- moverse entre pantallas: dirección, posición de cada lista y animación ---- */
const Nav = {i:0, dir:1, raiz:'inicio', y:{}, ua:false};
if('scrollRestoration' in history) history.scrollRestoration = 'manual';
if(history.state && history.state.i!=null) Nav.i = history.state.i; else history.replaceState({i:0}, '');
addEventListener('popstate', e => { Nav.ua = !!e.hasUAVisualTransition; if($('#buscador').classList.contains('on') && location.hash!=='#/buscar') cerrarBuscar(); });
function alNavegar(){ Teclado.modo = 'numeric'; const s = history.state, dePag = document.body.dataset.pag; Nav.y[Nav.i] = scrollY; if(s && s.i!=null){ Nav.dir = s.i<Nav.i?-1:1; Nav.i = s.i; } else { Nav.dir = 1; Nav.i++; history.replaceState({i:Nav.i}, ''); }
  const y = Nav.dir<0 ? Nav.y[Nav.i]||0 : 0, a = (location.hash||'#/inicio').split('/')[1]||'inicio', hacer = () => { pintar(); if(y) scrollTo(0, y); };
  if(esApp() && (a==='vacas' && !revCache.vacas || a==='analizar' && !Nav.yaAnalizo)){ if(a==='vacas'){ Nav.raiz = a; marcarPestana(a); } else Nav.yaAnalizo = 1; document.body.dataset.pag = a; document.body.classList.toggle('raiz', a==='vacas'); $('#titulo').textContent = TITULOS[a]; $('#accion').innerHTML = ''; $('#pagina').innerHTML = `<div class="espera">${icono('baja','gira')}<p>${a==='vacas'?'Sumando las crías de cada vaca…':'Haciendo las cuentas…'}</p></div>`; scrollTo(0,0); return setTimeout(()=>{ if(location.hash.startsWith('#/'+a)) hacer(); }, 60); }
  if(!esApp() || !document.startViewTransition || Nav.ua || document.hidden || document.body.classList.contains('cerrado') || matchMedia('(prefers-reduced-motion:reduce)').matches){ Nav.ua = false; return hacer(); }
  const h = document.documentElement; h.dataset.nav = Nav.dir<0 ? 'atras' : RAIZ.includes(a) && RAIZ.includes(dePag) ? 'pestana' : 'adelante'; const t = document.startViewTransition(hacer); t.ready.catch(()=>{}); t.finished.catch(()=>{}).then(()=>{ delete h.dataset.nav; }); }

/* ---- teclado: arranca en números; ABC pasa a letras, para los nombres ---- */
const Teclado = { modo:'numeric', boton(){ return `<button type="button" data-a="teclado" class="abc">${this.modo==='numeric'?'ABC':'123'}</button>`; },
  poner(i, m){ this.modo = m; i.inputMode = m; const b = i.parentElement.querySelector('.abc'); if(b) b.textContent = m==='numeric'?'ABC':'123'; } };
/* el botón no le saca el foco al campo; se sale y se vuelve a entrar para que el teléfono cambie de teclado */
document.addEventListener('pointerdown', e => { if(e.target.closest('.abc')) e.preventDefault(); });
/* al filtrar una lista se cambia todo menos los filtros, para que el teclado no se cierre */
function pintarMenosFiltros(){ const [,f,sub] = location.hash.split('/'), z = $('#pagina'), nu = document.createElement('div'); nu.innerHTML = (T[f]||P[f])(sub?decodeURIComponent(sub):undefined); const quedan = z.querySelector(':scope>.filtros'), hs = [...nu.children], k = hs.findIndex(h=>h.classList.contains('filtros')); if(!quedan || k<0) return pintar(true); for(const h of [...z.children]) if(h!==quedan) h.remove(); quedan.before(...hs.slice(0,k)); quedan.after(...hs.slice(k+1)); barraApp(f, sub); }
/* en los formularios, cada campo con el teclado que le corresponde y las fechas con el almanaque del teléfono */
function tecladosDe(d){ for(const i of $$('input[name]', d)){ if(i.name==='ide') i.inputMode = 'numeric'; else if(/^peso/.test(i.name)) i.inputMode = 'decimal'; else if(/^(fecha|fecha_nac|muerte)$/.test(i.name)){ const v = leerFecha(i.value).v||''; i.type = 'date'; i.max = hoy(); i.value = v; } } }

/* ---- buscador a pantalla completa ---- */
function pintarHallados(){ const t = $('#buscarT').value.trim(), z = $('#hallados'); if(t.length<2){ const v = Vistas.leer().map(unAnimal).filter(Boolean); z.innerHTML = v.length?`<h2>Últimas que viste</h2><div class="grupo">${v.map(filaAnimal).join('')}</div>`:'<p class="vacio">Escribí solo los números del IDV, sin el guion ni las letras. También sirven los últimos números de la caravana. Para buscar un toro por su nombre, tocá ABC.</p>'; return; }
  const f = hallar(t, 40); z.innerHTML = f.length?`<div class="grupo">${f.map(filaAnimal).join('')}</div>`:`<p class="vacio">No encontré ningún animal con "${esc(t)}".</p>`; z.scrollTop = 0; }
function cerrarBuscar(){ $('#buscador').classList.remove('on'); $('#buscarT').blur(); }
document.addEventListener('input', e => { if(e.target.id==='buscarT') pintarHallados(); });
document.addEventListener('keydown', e => { if(e.target.id==='buscarT' && e.key==='Enter'){ e.preventDefault(); const a = $('#hallados a'); if(a && $('#buscarT').value.trim().length>1) abrirDesdeBuscar(a.getAttribute('href')); else e.target.blur(); } });
/* la ficha reemplaza al buscador en el historial: volver lleva a donde estabas antes de buscar */
function abrirDesdeBuscar(h){ cerrarBuscar(); history.replaceState({i:Nav.i}, '', h); Nav.dir = 1; pintar(); }
document.addEventListener('click', e => { const a = e.target.closest('a[href^="#/"]'); if(!a || !esApp()) return; const h = a.getAttribute('href');
  if(a.closest('#hallados')){ e.preventDefault(); return abrirDesdeBuscar(h); }
  if(h===(location.hash||'#/inicio')){ e.preventDefault(); if(scrollY>1500) scrollTo(0,1500); scrollTo({top:0, behavior:'smooth'}); } });
Object.assign(A, {
  abrirBuscar:()=>{ $('#buscador').classList.add('on'); const i = $('#buscarT'); i.value = ''; Teclado.poner(i, 'numeric'); i.focus(); pintarHallados(); Nav.y[Nav.i] = scrollY; Nav.i++; history.pushState({i:Nav.i}, '', '#/buscar'); },
  teclado:e=>{ const i = e.parentElement.querySelector('input'); Teclado.poner(i, i.inputMode==='numeric'?'text':'numeric'); i.blur(); i.focus(); },
  volver:()=>{ if(Nav.i>0) history.back(); else location.hash = '#/inicio'; },
  cerrarBuscar:()=>{ cerrarBuscar(); history.back(); },
  saltar:e=>{ const s = $('#parte-'+e.dataset.i); scrollTo({top:+e.dataset.i ? s.getBoundingClientRect().top+scrollY-altoFijo() : 0, behavior:matchMedia('(prefers-reduced-motion:reduce)').matches?'auto':'smooth'}); }
});
const altoFijo = () => $('#barra').offsetHeight + ($('.saltos')?$('.saltos').offsetHeight:0) - 1;
function marcarParte(){ const n = $('.saltos'); if(!n) return; const lim = altoFijo()+30, ps = $$('.parte'); let i = 0; ps.forEach((p,j)=>{ if(p.getBoundingClientRect().top<=lim) i = j; }); if(innerHeight+scrollY>=document.documentElement.scrollHeight-4 && scrollY>0) i = ps.length-1; const b = n.children[i]; if(b.classList.contains('on')) return; $$('.on',n).forEach(x=>x.classList.remove('on')); b.classList.add('on'); n.scrollTo({left:b.offsetLeft-n.clientWidth/2+b.offsetWidth/2, behavior:'smooth'}); }
addEventListener('scroll', () => { if(!esApp()) return; seguirFilas(); marcarParte(); document.body.classList.toggle('corrido', scrollY>4); }, {passive:true});

/* ---- tirar hacia abajo para actualizar ---- */
const Tirar = {y0:null, d:0}; const LIMITE = 78;
document.addEventListener('touchstart', e => { Tirar.y0 = esApp() && Nube.on && scrollY<=0 && e.touches.length===1 && !$('#ventana').open && !$('#buscador').classList.contains('on') && !document.body.classList.contains('cerrado') && !e.target.closest('.saltos,.compara,.desliza,.filtros,select,input') ? e.touches[0].clientY : null; Tirar.d = 0; }, {passive:true});
document.addEventListener('touchmove', e => { if(Tirar.y0==null) return; Tirar.d = Math.max(0, (e.touches[0].clientY-Tirar.y0)*.5); if(scrollY>0) Tirar.d = 0; const z = $('#tirar'); z.style.transform = `translate(-50%,${Math.min(Tirar.d, LIMITE+14)}px)`; z.style.opacity = Math.min(1, Tirar.d/LIMITE); z.classList.toggle('listo', Tirar.d>=LIMITE); z.firstElementChild.style.transform = `rotate(${Tirar.d*3}deg)`; }, {passive:true});
document.addEventListener('touchend', async () => { if(Tirar.y0==null) return; const z = $('#tirar'), si = Tirar.d>=LIMITE; Tirar.y0 = null; if(!si){ z.style.transform = ''; z.style.opacity = 0; return; }
  z.style.transform = `translate(-50%,${LIMITE}px)`; z.classList.add('gira'); const v = Nube.meta&&Nube.meta.version; await Promise.all([Nube.sincronizar(), new Promise(r=>setTimeout(r,500))]); z.classList.remove('gira','listo'); z.style.transform = ''; z.style.opacity = 0; if((Nube.meta&&Nube.meta.version)===v) toast(Nube.est.c==='ok'?'Ya tenés lo último':Nube.est.t); });

/* Pantalla de arranque del iPhone: Android la arma solo; en iPhone hay que darle una imagen del tamaño exacto. */
if(Nube.on && /iPhone/.test(navigator.userAgent) && !navigator.standalone) try { const im = new Image(); im.onload = () => { const r = devicePixelRatio, c = document.createElement('canvas'); c.width = screen.width*r; c.height = screen.height*r; const x = c.getContext('2d'); x.fillStyle = '#12382a'; x.fillRect(0,0,c.width,c.height); const w = c.width*.62, h = w*299/541; x.drawImage(im,(c.width-w)/2,(c.height-h)/2,w,h); const l = document.createElement('link'); l.rel = 'apple-touch-startup-image'; l.href = c.toDataURL('image/png'); document.head.append(l); }; im.src = 'logo.svg'; } catch(e){}

if(Nube.on) arrancarWeb(); else arrancar();
