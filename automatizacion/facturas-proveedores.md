# Búsqueda de facturas en las páginas de los proveedores

**Cuándo:** no hay tarea programada. Alberto pidió que Claude la haga **solo cuando lo ve trabajando con Claude desde la app de la computadora**
(es decir, cuando están disponibles las herramientas de Claude in Chrome en su computadora). Como mucho una vez por día: mirar en el programa
(pestaña de Chrome) `localStorage["fc-ultima-busqueda"]` o el panel 🌐 Páginas de proveedores, que dice cuándo se revisó cada página.
Si pasó más de un día, hacerla (unos minutos) y contarle a Alberto en una línea qué se cargó o qué falló.

Se usa **Claude in Chrome** (su Chrome, donde ya inició sesión en el programa y en cada página de proveedor).
Nunca se escriben contraseñas: si una página pide entrar de nuevo, se avisa y se sigue con las demás.
Los comprobantes bajados de la web que Alberto elimina quedan anotados en `comprobantes/_auto/descartados.json` y no se vuelven a bajar.
Las facturas **no mueven stock** (eso lo hacen los remitos): sirven para controlar que lo remitido se haya facturado.

Los PDF pasan de la pestaña del proveedor al programa con `postMessage`. El programa solo los acepta de pestañas que abrió él mismo
(botón **🌐 Páginas de proveedores** en Comprobantes) y en la página esperada. Se cargan como borrador ("Revisar", marca 🌐 web),
se leen con IA y no se repiten (misma referencia, mismo archivo o mismo proveedor y número).

## Pasos

1. `tabs_context_mcp` (createIfEmpty) y abrir una pestaña nueva con el programa:
   `https://enriqueareco.github.io/Flores-Chicas-Gestion/#comprobantes`
2. Esperar a que cargue (hasta 30 s): `typeof Auto === "object" && !!document.querySelector("#bWeb")`.
   - Si aparece la pantalla de ingreso (`.login`) o el código de dos pasos (`#cdCod`): **error** "Hay que iniciar sesión en el programa en Chrome". Terminar.
   - No cerrar pestañas a mitad de camino: al cerrar una, Chrome puede deshacer el grupo de pestañas de Claude. Cerrarlas todas al final.
   - Si una página pide entrar de nuevo, abrir su pantalla de ingreso en una pestaña y pedirle a Alberto que entre él (la tarjeta de ingreso de Claude no funciona en Chrome; nunca escribir contraseñas).
   - Pantallas de ingreso: Bayá `https://extranet.ebayacasal.com.ar/`, Ceres `https://www.redcerestolvas.com.ar/soycliente/`
     (si la sesión venció, `panel.php` lleva a una página "File not found"), Agronomía Lobería la abre sola.
     Conviene abrirlas **en las mismas pestañas que abrió el programa**, así siguen conectadas con él.
     Bayá pierde esa conexión al entrar (`window.opener` queda vacío): después del ingreso, abrir Bayá de nuevo desde el panel.
     En Ceres, después del ingreso tocar el enlace **Comprobantes** del menú.
   - Si el programa no responde a la consulta ("El programa no respondió") puede ser un corte momentáneo con la base:
     probar en la pestaña del programa `await DB.sb.from("lotes").select("id").limit(1)` y repetir el script cuando ande.
3. Tocar **🌐 Páginas de proveedores** (`#bWeb`) con un clic real (`computer` left_click con `ref` de `find`), no con JavaScript:
   la pestaña del proveedor tiene que abrirse desde un clic para que el navegador no la bloquee.
4. Para cada proveedor (`#auto-baya`, `#auto-ceres`, `#auto-agrolob`):
   1. Clic real en el botón **Abrir …** del panel. Con `tabs_context_mcp` identificar la pestaña nueva.
   2. Esperar que cargue (`document.readyState === "complete"` y la tabla del proveedor, ver abajo). Si hay un campo de contraseña
      (`input[type=password]`) o no aparece la tabla en 40 s: **error** "Se venció la sesión de {proveedor}: entrá de nuevo a su página en Chrome". Cerrar la pestaña y seguir con el próximo.
   3. Ejecutar en esa pestaña el **ayudante común** y después el **script del proveedor** (un solo `javascript_tool`). Arrancan en segundo plano.
   4. Consultar `window.__fc` cada ~30 s (cada llamada dura menos de 45 s) hasta que `estado` sea `listo` o `error` (máximo 20 min).
   5. Cerrar la pestaña del proveedor.
5. Cerrar la pestaña del programa.
6. Resultado, en una línea dentro de la respuesta a Alberto:
   - Si hubo **algún error** (de sesión, de descarga, de lectura con IA o "El programa no respondió"): empieza con **⚠** y dice qué proveedor, qué pasó y qué tiene que hacer Alberto.
   - Si no: por ejemplo "Revisé las páginas de los proveedores: 2 facturas nuevas de Baya Casal, quedan en Comprobantes para revisar." o "… no había facturas nuevas."

## Ayudante común (se ejecuta primero en la pestaña del proveedor)

```js
window.FC = {
  app: "https://enriqueareco.github.io",
  pedir(msg, ms = 300000) {
    const id = Math.random().toString(36).slice(2);
    return new Promise((res) => {
      const h = (e) => { if (e.origin === FC.app && e.data?.tipo === "fc-resultado" && e.data.id === id) { removeEventListener("message", h); res(e.data); } };
      addEventListener("message", h);
      setTimeout(() => { removeEventListener("message", h); res({ error: "El programa no respondió" }); }, ms);
      window.opener.postMessage({ ...msg, id }, FC.app, msg.archivos ? msg.archivos.map((a) => a.datos) : []);
    });
  },
  /* items: [{ ref, numero, nombre, ... }]; bajar(item) devuelve un ArrayBuffer con el PDF */
  async correr(items, bajar) {
    window.__fc = { estado: "corriendo", paso: "consultando" };
    try {
      if (!window.opener) throw new Error("Esta pestaña no la abrió el programa");
      const q = await FC.pedir({ tipo: "fc-consultar", items: items.map(({ ref, numero }) => ({ ref, numero })) }, 30000);
      if (q.error) throw new Error(q.error);
      const faltan = items.filter((it) => q.faltan.some((f) => f.ref === it.ref));
      const res = { listados: items.length, faltaban: faltan.length, nuevos: [], repetidos: [], errores: [] };
      for (let i = 0; i < faltan.length; i += 5) {
        const lote = faltan.slice(i, i + 5); const archivos = [];
        for (const it of lote) {
          window.__fc.paso = "bajando " + it.nombre;
          try { archivos.push({ nombre: it.nombre, ref: it.ref, numero: it.numero, datos: await bajar(it) }); }
          catch (e) { res.errores.push({ nombre: it.nombre, error: "No se pudo bajar: " + e.message }); }
        }
        if (!archivos.length) continue;
        window.__fc.paso = `cargando ${i + 1} a ${i + lote.length} de ${faltan.length}`;
        const r = await FC.pedir({ tipo: "fc-facturas", archivos });
        if (r.error) { res.errores.push({ error: r.error }); break; }
        res.nuevos.push(...r.resultado.nuevos); res.repetidos.push(...r.resultado.repetidos); res.errores.push(...r.resultado.errores);
      }
      window.__fc = { estado: "listo", ...res };
    } catch (e) { window.__fc = { estado: "error", error: e.message }; }
  },
};
```

## Baya Casal (`#auto-baya`)

Tabla lista cuando: `document.querySelector('a[href*="obtenerPDF"]')`. Muestra los últimos 60 días. Se toman facturas (FC), notas de crédito (NC) y de débito (ND).

```js
{
  const vistos = new Set();
  const items = [...document.querySelectorAll("table tr")].map((tr) => {
    const td = [...tr.querySelectorAll("td")].map((x) => x.innerText.trim()); const a = tr.querySelector('a[href*="obtenerPDF"]');
    return td.length > 2 && a ? { comp: td[1], href: a.href } : null;
  }).filter((f) => f && /^(FC|NC|ND) /.test(f.comp) && !vistos.has(f.comp) && vistos.add(f.comp))
    .map((f) => { const [, pv, n] = f.comp.split(" "); return { ref: f.comp, numero: pv + "-" + n, nombre: f.comp.replace(/ /g, "_") + ".pdf", href: f.href }; });
  FC.correr(items, async (it) => {
    const t = await (await fetch(it.href, { credentials: "include" })).text();
    const m = t.match(/data:application\/pdf;base64,([^"']+)/); if (!m) throw new Error("la página no devolvió el PDF");
    const bin = atob(m[1]); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    return u.buffer;
  });
}
```

## Ceres Tolvas (`#auto-ceres`)

Se abre directo en Comprobantes. Tabla lista cuando: `[...document.querySelectorAll("table td")].some((td) => td.innerText.trim() === "FACTURAS DE VENTA")`
(si no hubiera ninguna factura en la lista, esperar 40 s y tomar la lista vacía como "sin novedades" si hay tabla y no hay campo de contraseña).
Solo "FACTURAS DE VENTA" (no liquidaciones de granos ni certificados).

```js
{
  const items = [...document.querySelectorAll("table tr")].map((tr) => ({ td: [...tr.querySelectorAll("td")].map((x) => x.innerText.trim()), a: tr.querySelector("a") }))
    .filter((x) => x.td[2] === "FACTURAS DE VENTA" && x.a)
    .map((x) => ({ ref: x.td[1], numero: x.td[1].split(" ").pop(), nombre: x.td[1].replace(/ /g, "_") + ".pdf", href: x.a.href }));
  FC.correr(items, async (it) => { const r = await fetch(it.href, { credentials: "include" }); if (!r.ok) throw new Error("HTTP " + r.status); return await r.arrayBuffer(); });
}
```

## Agronomía Lobería (`#auto-agrolob`)

Se abre en "Posición Integral". Antes de la lista hay que ir a **Cuenta Corriente → Resumen de Cuenta** y mostrar 100 registros:

```js
[...document.querySelectorAll("a")].find((a) => a.innerText.trim() === "Resumen de Cuenta").click();
```

Esperar (hasta 40 s) a que el título de la pestaña diga "Resumen de Cuenta", exista el selector `.dataTables_length select`
y haya filas con `.lnkPDF` (la página de "Posición Integral" también tiene una tabla con "Descripción": no confundirlas). Después:

```js
{ const s = document.querySelector(".dataTables_length select"); s.value = "100"; jQuery(s).trigger("change"); }
```

Si el pie dice más de 100 registros, después de procesar una página tocar "Siguiente" y repetir (hoy entran todos en una).
Se toman facturas y notas de crédito y débito (no recibos ni retenciones). Cada PDF tarda unos 6 s en generarse.

```js
{
  const t = [...document.querySelectorAll("table")].find((x) => /Descripci/.test(x.innerText) && x.querySelector(".lnkPDF"));
  const vistos = new Set();
  const items = [...t.querySelectorAll("tbody tr")].map((tr) => {
    const td = [...tr.querySelectorAll("td")].map((x) => x.innerText.trim()); const a = tr.querySelector(".lnkPDF");
    if (!a || !/^\*?\s*(Factura|Nota de Cr[eé]dito|Nota de D[eé]bito)/i.test(td[2] || "")) return null;
    const n = (tr.innerText.match(/\b\d{4}-\d{8}\b/) || [null])[0];
    return { ref: "AL-" + a.dataset.id, id: a.dataset.id, numero: n, nombre: "AgronomiaLoberia_" + (n || a.dataset.id) + ".pdf" };
  }).filter((x) => x && !vistos.has(x.ref) && vistos.add(x.ref));
  /* El servidor atiende de a un pedido por sesión: si el primero se cuelga, se corta a los 90 s y se reintenta una vez */
  FC.correr(items, async (it) => {
    for (let intento = 1; ; intento++) {
      try {
        const ac = new AbortController(); setTimeout(() => ac.abort(), 90000);
        const r = await fetch("report/PDFItem?" + jQuery.param({ id: it.id, report: currentReport.id, row: true }), { credentials: "include", signal: ac.signal });
        if (!r.ok) throw new Error("HTTP " + r.status); return await r.arrayBuffer();
      } catch (e) { if (intento >= 2) throw e; }
    }
  });
}
```

## Dorrego López y Noves

Pendiente: todavía no se inició sesión en su página.
