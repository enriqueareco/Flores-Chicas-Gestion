# Flores Chicas · Gestión agrícola

Aplicación web para el campo: mapa de lotes, cultivos por campaña, mapas de rinde, NDVI, labores, aplicaciones de agroquímicos, órdenes de trabajo y comprobantes leídos desde una foto o un PDF.

Funciona en la computadora y en el teléfono, donde se instala como una app. Los datos quedan en una base compartida en internet, así que todos los usuarios ven lo mismo.

## Cómo está armada

| Parte | Dónde vive | Qué hace |
|---|---|---|
| `docs/` | GitHub Pages | La aplicación que se abre en el navegador. |
| `supabase/schema.sql` | Supabase | Crea las tablas, los permisos y las carpetas de archivos. |
| `supabase/functions/ia/` | Supabase | Lee comprobantes, interpreta labores dictadas y responde consultas por lote. Usa la API de Claude. |

Si `docs/js/config.js` está vacío, la app arranca en **modo prueba**. En ese modo guarda todo en el navegador donde la abrís, no tiene usuarios y no lee comprobantes automáticamente. Sirve para probarla antes de configurar nada.

## Puesta en marcha (una sola vez, unos 30 minutos)

### 1. Supabase: base de datos y archivos

1. Entrá a <https://supabase.com>, creá una cuenta y después un proyecto nuevo. Región: São Paulo (`sa-east-1`). Guardá la contraseña de la base que te pide.
2. En el menú de la izquierda, entrá a **SQL Editor** y tocá **New query**.
3. Pegá todo el contenido de `supabase/schema.sql` y tocá **Run**. Tiene que decir *Success*. Si es una instalación nueva, con esto alcanza; `migracion_02.sql` es solo para bases creadas antes del catálogo de labores.
4. Entrá a **Project Settings → API** y copiá dos datos:
   - **Project URL**, que tiene la forma `https://xxxx.supabase.co`.
   - **anon public key**, una clave larga que empieza con `eyJ…`.
5. Pegá esos dos datos en `docs/js/config.js`.

### 2. Usuarios

1. En **Authentication → Users**, tocá **Add user → Create new user**. Cargá el correo y la contraseña de cada persona que va a usar la app y tildá *Auto Confirm User*.
2. En **Authentication → Sign In / Providers**, desactivá **Allow new users to sign up**. Así nadie se puede registrar por su cuenta.

Todos los usuarios ven y editan todo. Los permisos por persona quedan para más adelante.

### 3. Lectura de comprobantes con IA

1. Entrá a <https://console.anthropic.com>, creá una cuenta y cargá crédito en **Billing**. Con US$ 10 alcanza para cientos de comprobantes.
2. En **API Keys**, creá una clave nueva y copiala.
3. En Supabase, entrá a **Edge Functions → Secrets** y agregá un secreto con nombre `ANTHROPIC_API_KEY` y la clave como valor.
4. En **Edge Functions**, tocá **Deploy a new function → Via Editor**. Ponele de nombre `ia`, pegá el contenido de `supabase/functions/ia/index.ts` y tocá **Deploy**.

### 4. Publicar la página (GitHub Pages)

1. En GitHub, creá un repositorio nuevo llamado `campo-flores-chicas`. Puede ser **privado** si tenés GitHub Pro; si no, tiene que ser público. El código no contiene datos del campo, y la clave `anon` está pensada para ir en la página.
2. Subí todo el contenido de esta carpeta con **Add file → Upload files**.
3. En **Settings → Pages**, elegí *Deploy from a branch*, la rama `main` y la carpeta `/docs`. Guardá.
4. En uno o dos minutos la app queda en `https://TU-USUARIO.github.io/campo-flores-chicas/`.
5. Volvé a Supabase, a **Authentication → URL Configuration**, y poné esa dirección en **Site URL**. Hace falta para que funcione "Olvidé mi contraseña".

### 5. En el teléfono

Abrí la dirección en Chrome (Android) o Safari (iPhone) e ingresá con tu usuario. Después:

- **Android:** menú ⋮ → *Agregar a la pantalla principal*.
- **iPhone:** botón Compartir → *Agregar a inicio*.

**Sin internet.** Igual que el programa de la cabaña: una vez abierto con internet, el programa y los datos quedan guardados en el equipo y abre sin señal. Lo que se carga sin internet (labores, órdenes, fotos de remitos) queda en espera y se sube solo cuando vuelve la conexión; las fotos se leen con IA en ese momento. El cartel de arriba muestra el estado: *Al día*, *Sin señal* o cuántos cambios faltan subir (tocándolo se ven los detalles). El mapa satelital guarda lo que se va mirando; para tener todos los lotes de una vez: **☰ → Bajar el mapa de los lotes** (conviene con wifi).

### 6. Pasar los lotes del mapa anterior

1. En el archivo `Campo_Flores_Chicas.html` anterior, entrá a **Proyecto → Exportar proyecto completo**.
2. En la app nueva, entrá a **☰ → Importar datos** y elegí ese archivo. Se pasan los lotes, los sectores, los cultivos y los mapas de rinde.

## Actualizaciones

**Antes de publicar cualquier cambio** en `docs/`, correr `python3 herramientas/version_sw.py`: actualiza la lista de archivos que se guardan en el equipo y su versión. Así cada teléfono y computadora baja solo lo que cambió y pasa a la versión nueva la próxima vez que tenga internet.

Cuando una versión nueva necesita cambios en la base o en la función de IA, se avisa acá.

**Actualización 2 (catálogo de labores e insumos fijos)**

1. En Supabase, entrá a **SQL Editor → New query**, pegá todo `supabase/migracion_02.sql` y tocá **Run**.
2. En **Edge Functions → ia → Code**, reemplazá todo el código por el de `supabase/functions/ia/index.ts` y tocá **Deploy**.

Mientras no se corra el paso 1, la app muestra un aviso rojo y no deja guardar el catálogo.

**Actualización 3 (proveedores y control de remitos contra facturas)**

1. En Supabase, entrá a **SQL Editor → New query**, pegá todo `supabase/migracion_03.sql` y tocá **Run**. Este archivo ya incluye la actualización 2, así que si no corriste la 2 alcanza con este.
2. En **Edge Functions → ia → Code**, reemplazá el código por el de `supabase/functions/ia/index.ts` y tocá **Deploy**.

**Actualización 4 (molinos, mangas y caminos en el mapa)**

1. En Supabase, entrá a **SQL Editor → New query**, pegá todo `supabase/migracion_04.sql` y tocá **Run**. Este archivo incluye las actualizaciones 2 y 3.

No hace falta tocar la función de IA en esta actualización.

## Cómo se usa

- **Cargar (botón +):** es la pantalla de inicio en el teléfono. Desde ahí sacás fotos de comprobantes, subís facturas en PDF, dictás labores y armás órdenes de trabajo.
- **Comprobantes:**
  - Cada foto o PDF se sube y se lee con IA: tipo, número, fecha, proveedor y CUIT, y cada renglón con producto, cantidad y precio.
  - Antes de confirmarlo lo revisás al lado de la imagen.
  - Al confirmar se crean solos el proveedor y los productos nuevos.
  - Si una factura corresponde a un remito que ya cargaste, destildá **Ingresa mercadería al stock** para no contar dos veces la misma mercadería.
- **Catálogo de labores:**
  - Es la lista fija de labores (pulverización terrestre, cosecha, disco, fertilización…), cada una con su precio por ha y los insumos que lleva normalmente.
  - Al cargar una labor en un lote se elige del catálogo: toma el precio y propone los insumos.
  - Para cambiar una tarifa, tocá la labor y **Cambiar precio**, eligiendo desde qué fecha rige. Las labores anteriores conservan su precio.
- **Labores:** si una labor necesita otro precio, se lo podés poner solo a ella. Si queda "a definir", después se le pone precio desde la lista de labores.
- **Dictar labor:** en el teléfono, tocá el micrófono del teclado y contá lo que se hizo. La IA arma la labor con el lote, los productos, las dosis y el contratista, y vos la revisás antes de guardarla.
- **Aplicaciones:** es el registro de pulverizaciones, con productos, dosis, total aplicado, condiciones, receta agronómica e ingeniero agrónomo. Se exporta a CSV.
- **Órdenes de trabajo:**
  - Se imprimen o se mandan por WhatsApp. Si cargás el teléfono del contratista, se abre el chat con él.
  - Al marcarla realizada, la orden se convierte en una labor.
- **Marcar en el mapa:** con el botón **📍 Marcar** se ubican molinos, mangas, bebidas, tranqueras, casas o galpones con un clic, y se trazan caminos principales y alternativos punto por punto. Tocando una marca se edita, se mueve o se borra.
- **Imagen de la orden:** cada orden arma una imagen aérea de todo el sector del campo (Santa Clara Sur, Santa Clara Norte, Flores Chicas) con el lote resaltado, los demás lotes con su nombre, los molinos, las mangas y los caminos. En el teléfono, **Enviar por WhatsApp** comparte la imagen junto con el texto; en la computadora, la imagen se descarga y se abre WhatsApp con el texto para adjuntarla.
- **Ficha del lote (en el mapa):** muestra las labores y costos de la campaña, y tiene la opción **Preguntar sobre este lote**, que responde con los datos cargados.
- **Insumos y stock del galpón:**
  - Es la lista fija de insumos. En labores, órdenes y catálogo se eligen siempre de esta lista.
  - El stock sube al confirmar remitos y facturas, y baja al cargar labores. **Ajustar stock** sirve para cargar el inventario inicial o corregir lo contado en el galpón.
  - El precio vigente es el de la última factura; si todavía no hay factura, se usa el precio de referencia cargado a mano.
- **Proveedores:**
  - Es la lista de proveedores de insumos y de contratistas de labores.
  - Al subir un comprobante, el proveedor se reconoce por CUIT o por nombre. Si figura con otro nombre, la app pregunta cuál es y lo recuerda.
  - Al confirmar una factura, se tildan los remitos que incluye y se compara insumo por insumo lo recibido contra lo facturado.
  - En la ficha de cada proveedor están los remitos sin facturar, las facturas con diferencias y, para contratistas, las hectáreas trabajadas contra lo facturado.
- **Remitos con otra marca:**
  - Cada renglón del remito se asigna a un insumo de tu lista. Si el nombre ya se vio antes, se reconoce solo.
  - Si es nuevo, la IA sugiere a qué insumo corresponde y la app te pregunta antes de confirmarlo.
  - Lo que elegís queda guardado como nombre alternativo del insumo.

## Costos

- **Supabase y GitHub Pages:** los planes gratuitos alcanzan para empezar. El plan gratuito de Supabase pausa el proyecto si pasa una semana sin uso; se reactiva desde el panel.
- **API de Claude:** se paga por uso. Leer un comprobante cuesta del orden de unos centavos de dólar.

## Próximas etapas

- Recibir fotos de comprobantes y audios por WhatsApp. Hace falta una cuenta de WhatsApp Business (Meta) y un servicio de transcripción para los audios.
- Márgenes por lote: rinde × precio menos costos.
- Gestión ganadera y de la cabaña.

## Cabaña

`docs/cabana/` es otra aplicación: vacas, toros y partos de la cabaña. Se abre agregando `cabana/` a la dirección.

- La base completa queda guardada en cada equipo, así que funciona sin internet. Al abrirla con señal, baja sola la última versión.
- En la nube, la base está en un depósito privado de Supabase. Cada cambio guarda una versión nueva y se puede volver a una anterior.
- El código es público, pero **los datos del rodeo no están en este repositorio**.

**Puesta en marcha:** en Supabase, **SQL Editor → New query**, correr `supabase/migracion_06_cabana.sql` y después `supabase/migracion_07_personas.sql`. Publicar también la función `supabase/functions/cabana-registro`. El primer usuario creado queda como `admin`.

**Personas:** el `admin` autoriza los correos desde la app, en **Personas**. Cada persona recibe un link propio, que sirve una vez y vence a los 14 días. El alta libre de usuarios en Supabase tiene que seguir apagada.

| Perfil | Qué puede hacer |
|---|---|
| `admin` | Todo, incluso autorizar personas y volver a versiones anteriores |
| `carga` | Mirar, descargar, cargar planillas y corregir datos |
| `consulta` | Mirar y analizar, sin descargar |

Quien se registra por la cabaña no puede entrar a los datos de la app del campo: lo impiden las reglas "solo gente del campo" de la migración 07. Si se agrega una tabla nueva al campo, hay que volver a correr esa migración para que también quede cerrada.
