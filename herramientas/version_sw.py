#!/usr/bin/env python3
"""Actualiza docs/sw.js: la lista de archivos del programa agrícola y su versión (un resumen de su contenido).
Correrlo antes de cada publicación: si cambia cualquier archivo, cambia la versión y los equipos se actualizan solos."""
import hashlib, json, pathlib, re
docs = pathlib.Path(__file__).resolve().parent.parent / "docs"
archivos = ["./", "index.html", "manifest.webmanifest", "icono.svg", "icono-192.png", "icono-512.png", "css/app.css"]
archivos += sorted("js/" + p.name for p in (docs / "js").glob("*.js"))
h = hashlib.sha1(); lista = []
for a in archivos:
    b = (docs / ("index.html" if a == "./" else a)).read_bytes()
    lista.append([a, hashlib.sha1(b).hexdigest()[:10]])
    h.update(a.encode()); h.update(b)
v = h.hexdigest()[:12]
sw = docs / "sw.js"
s = sw.read_text()
s = re.sub(r"const V = '[^']*', ARCHIVOS = [^\n]*;", lambda m: f"const V = '{v}', ARCHIVOS = {json.dumps(lista, ensure_ascii=False)};", s, count=1)
sw.write_text(s)
print("sw.js versión", v, "·", len(archivos), "archivos")
