-- ============================================================
-- Migración 06 · Cabaña
-- Pegar completo en Supabase > SQL Editor > New query > Run. Se puede correr más de una vez sin perder datos.
--
-- Qué hace:
-- 1) Lista de personas autorizadas a la cabaña. Tener usuario en la app del campo NO alcanza para verla.
--      admin    = mira y carga
--      consulta = solo mira y descarga
-- 2) Carpeta privada con la base de la cabaña. Cada cambio se guarda como una versión nueva: nunca se pisa la anterior.
-- 3) Dos equipos no se pueden pisar: si alguien quiere subir sobre una versión vieja, la base lo rechaza.
-- No toca ninguna tabla de la app del campo.
-- ============================================================

-- Verificación en dos pasos: igual que en la migración 05, para quien la tenga activada
create or replace function public.dos_pasos_ok() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(auth.jwt() ->> 'aal', '') = 'aal2'
      or not exists (select 1 from auth.mfa_factors f where f.user_id = auth.uid() and f.status = 'verified');
$$;
revoke all on function public.dos_pasos_ok() from public, anon;
grant execute on function public.dos_pasos_ok() to authenticated;

-- ---------- 1) Personas autorizadas ----------
create table if not exists public.cabana_usuarios (
  user_id uuid primary key references auth.users(id) on delete cascade,
  rol text not null check (rol in ('admin','consulta')),
  creado timestamptz not null default now()
);
alter table public.cabana_usuarios enable row level security;
revoke all on public.cabana_usuarios from anon, authenticated;   -- solo se cambia desde el panel de Supabase

create or replace function public.cabana_rol() returns text
language sql stable security definer set search_path = '' as $$
  select u.rol from public.cabana_usuarios u where u.user_id = auth.uid() and public.dos_pasos_ok();
$$;
revoke all on function public.cabana_rol() from public, anon;
grant execute on function public.cabana_rol() to authenticated;

-- ---------- 2) Versiones de la base ----------
create table if not exists public.cabana_versiones (
  version integer primary key,
  ruta text not null unique,
  sha256 text not null,
  bytes integer not null,
  resumen text,
  autor uuid not null,
  autor_correo text,
  archivo boolean not null default true,      -- false: versión vieja cuyo archivo ya se limpió
  creado timestamptz not null default now()
);
alter table public.cabana_versiones enable row level security;
revoke all on public.cabana_versiones from anon, authenticated;
grant select on public.cabana_versiones to authenticated;
drop policy if exists "cabana leer versiones" on public.cabana_versiones;
create policy "cabana leer versiones" on public.cabana_versiones for select to authenticated using ((select public.cabana_rol()) is not null);

insert into storage.buckets (id, name, public, file_size_limit) values ('cabana','cabana', false, 52428800)
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit;

-- ---------- 3) Publicar una versión ----------
create or replace function public.cabana_publicar(p_base integer, p_ruta text, p_sha256 text, p_bytes integer, p_resumen text)
returns integer language plpgsql security definer set search_path = '' as $$
declare v integer;
begin
  if coalesce(public.cabana_rol(), '') <> 'admin' then raise exception 'sin_permiso' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(724106);
  select coalesce(max(version), 0) into v from public.cabana_versiones;
  if v <> p_base then raise exception 'version_vieja'; end if;
  if not exists (select 1 from storage.objects o where o.bucket_id = 'cabana' and o.name = p_ruta) then raise exception 'falta_archivo'; end if;
  insert into public.cabana_versiones (version, ruta, sha256, bytes, resumen, autor, autor_correo)
  values (v + 1, p_ruta, p_sha256, p_bytes, left(p_resumen, 300), auth.uid(), auth.jwt() ->> 'email');
  return v + 1;
end $$;
revoke all on function public.cabana_publicar(integer, text, text, integer, text) from public, anon;
grant execute on function public.cabana_publicar(integer, text, text, integer, text) to authenticated;

-- Limpieza: conserva las últimas 40 versiones, la última de cada día por 60 días y la última de cada mes para siempre.
-- Devuelve los archivos que se pueden borrar.
create or replace function public.cabana_limpiar() returns setof text
language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(public.cabana_rol(), '') <> 'admin' then raise exception 'sin_permiso' using errcode = '42501'; end if;
  update public.cabana_versiones x set archivo = false
   where x.archivo
     and x.version <= (select max(version) from public.cabana_versiones) - 40
     and x.version <> (select max(m.version) from public.cabana_versiones m where date_trunc('month', m.creado) = date_trunc('month', x.creado))
     and not (x.creado > now() - interval '60 days' and x.version = (select max(d.version) from public.cabana_versiones d where d.creado::date = x.creado::date));
  return query select x.ruta from public.cabana_versiones x where not x.archivo and exists (select 1 from storage.objects o where o.bucket_id = 'cabana' and o.name = x.ruta);
end $$;
revoke all on function public.cabana_limpiar() from public, anon;
grant execute on function public.cabana_limpiar() to authenticated;

create or replace function public.cabana_se_puede_borrar(p_ruta text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(public.cabana_rol(), '') = 'admin' and exists (select 1 from public.cabana_versiones x where x.ruta = p_ruta and not x.archivo);
$$;
revoke all on function public.cabana_se_puede_borrar(text) from public, anon;
grant execute on function public.cabana_se_puede_borrar(text) to authenticated;

-- ---------- Permisos de la carpeta ----------
drop policy if exists "cabana leer" on storage.objects;
drop policy if exists "cabana subir" on storage.objects;
drop policy if exists "cabana borrar viejas" on storage.objects;
create policy "cabana leer" on storage.objects for select to authenticated using (bucket_id = 'cabana' and (select public.cabana_rol()) is not null);
create policy "cabana subir" on storage.objects for insert to authenticated with check (bucket_id = 'cabana' and (select public.cabana_rol()) = 'admin');
create policy "cabana borrar viejas" on storage.objects for delete to authenticated using (bucket_id = 'cabana' and public.cabana_se_puede_borrar(name));
-- No hay permiso para modificar archivos: una versión subida no se puede cambiar.

-- ---------- Primer administrador ----------
-- Si todavía no hay nadie autorizado, queda como admin el primer usuario que se creó en este proyecto.
insert into public.cabana_usuarios (user_id, rol)
select id, 'admin' from auth.users where not exists (select 1 from public.cabana_usuarios) order by created_at limit 1;

notify pgrst, 'reload schema';

-- Resultado: revisá que tu correo diga "admin". Los demás dicen "sin acceso" hasta que los autorices.
select u.email as correo, coalesce(c.rol, 'sin acceso') as permiso_cabana
from auth.users u left join public.cabana_usuarios c on c.user_id = u.id order by u.created_at;
