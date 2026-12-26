-- ============================================================
-- Migración 07 · Personas de la cabaña
-- Se puede correr más de una vez sin perder datos.
--
-- Qué hace:
-- 1) La app del campo queda cerrada para quienes se registran por la cabaña: no ven ni tocan comprobantes, labores, lotes, etc.
--    Los usuarios que ya existían, y los que se creen desde el panel de Supabase, siguen igual.
-- 2) Tres perfiles: admin (todo, y autoriza personas), carga (mira y carga), consulta (solo mira).
-- 3) Lista de correos autorizados. Para registrarse hacen falta el correo autorizado y el código de su invitación.
--    El registro lo hace la función "cabana-registro"; el alta libre de usuarios sigue apagada.
-- ============================================================

-- ---------- 1) La app del campo, solo para la gente del campo ----------
create or replace function public.es_del_campo() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from auth.users u where u.id = auth.uid() and coalesce(u.raw_app_meta_data ->> 'solo_cabana', '') <> 'si');
$$;
revoke all on function public.es_del_campo() from public, anon;
grant execute on function public.es_del_campo() to authenticated;

do $$
declare t text;
begin
  for t in select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
           where n.nspname = 'public' and c.relkind = 'r' and c.relrowsecurity and c.relname not like 'cabana\_%' loop
    execute format('drop policy if exists "solo gente del campo" on public.%I', t);
    execute format('create policy "solo gente del campo" on public.%I as restrictive for all to authenticated using ((select public.es_del_campo())) with check ((select public.es_del_campo()))', t);
  end loop;
end $$;
drop policy if exists "solo gente del campo" on storage.objects;
create policy "solo gente del campo" on storage.objects as restrictive for all to authenticated
  using (bucket_id = 'cabana' or (select public.es_del_campo())) with check (bucket_id = 'cabana' or (select public.es_del_campo()));

-- ---------- 2) Perfiles ----------
alter table public.cabana_usuarios drop constraint if exists cabana_usuarios_rol_check;
alter table public.cabana_usuarios add constraint cabana_usuarios_rol_check check (rol in ('admin','carga','consulta'));

create or replace function public.cabana_publicar(p_base integer, p_ruta text, p_sha256 text, p_bytes integer, p_resumen text)
returns integer language plpgsql security definer set search_path = '' as $$
declare v integer;
begin
  if coalesce(public.cabana_rol(), '') not in ('admin','carga') then raise exception 'sin_permiso' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(724106);
  select coalesce(max(version), 0) into v from public.cabana_versiones;
  if v <> p_base then raise exception 'version_vieja'; end if;
  if not exists (select 1 from storage.objects o where o.bucket_id = 'cabana' and o.name = p_ruta) then raise exception 'falta_archivo'; end if;
  insert into public.cabana_versiones (version, ruta, sha256, bytes, resumen, autor, autor_correo)
  values (v + 1, p_ruta, p_sha256, p_bytes, left(p_resumen, 300), auth.uid(), auth.jwt() ->> 'email');
  return v + 1;
end $$;
drop policy if exists "cabana subir" on storage.objects;
create policy "cabana subir" on storage.objects for insert to authenticated with check (bucket_id = 'cabana' and (select public.cabana_rol()) in ('admin','carga'));
-- La limpieza de versiones viejas y volver a una versión anterior siguen siendo del admin.

-- ---------- 3) Personas autorizadas ----------
create table if not exists public.cabana_personas (
  correo text primary key check (correo = lower(correo) and length(correo) <= 254),
  nombre text,
  rol text not null check (rol in ('admin','carga','consulta')),
  codigo text,                                -- invitación sin usar; se borra al usarla
  vence timestamptz,
  intentos integer not null default 0,        -- códigos mal puestos; a los 10 la invitación se bloquea
  user_id uuid references auth.users(id) on delete set null,
  registrado timestamptz,
  creado timestamptz not null default now(),
  creado_por uuid
);
alter table public.cabana_personas enable row level security;
revoke all on public.cabana_personas from anon, authenticated;     -- solo se llega por las funciones de abajo

insert into public.cabana_personas (correo, rol, user_id, registrado)
select lower(u.email), c.rol, u.id, c.creado from public.cabana_usuarios c join auth.users u on u.id = c.user_id
on conflict (correo) do nothing;

-- Código de 10 letras y números al azar (sin I, O, 0 ni 1, que se confunden)
create or replace function public.cabana_codigo() returns text
language plpgsql volatile set search_path = '' as $$
declare b bytea := decode(replace(gen_random_uuid()::text, '-', ''), 'hex'); r text := ''; i integer;
begin
  foreach i in array array[0,1,2,3,4,5,10,11,12,13] loop r := r || substr('23456789ABCDEFGHJKLMNPQRSTUVWXYZ', (get_byte(b, i) & 31) + 1, 1); end loop;
  return r;
end $$;
revoke all on function public.cabana_codigo() from public, anon, authenticated;

create or replace function public.cabana_solo_admin() returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(724107);
  if coalesce(public.cabana_rol(), '') <> 'admin' then raise exception 'sin_permiso' using errcode = '42501'; end if;
end $$;
revoke all on function public.cabana_solo_admin() from public, anon, authenticated;

create or replace function public.cabana_lista_personas()
returns table (correo text, nombre text, rol text, codigo text, vence timestamptz, registrado timestamptz, ultimo timestamptz, yo boolean, del_campo boolean)
language plpgsql security definer set search_path = '' as $$
begin
  perform public.cabana_solo_admin();
  return query select p.correo, p.nombre, p.rol, case when p.vence > now() and p.intentos < 10 then p.codigo end, p.vence, p.registrado, u.last_sign_in_at,
      p.user_id is not distinct from auth.uid(), u.id is not null and coalesce(u.raw_app_meta_data ->> 'solo_cabana', '') <> 'si'
    from public.cabana_personas p left join auth.users u on u.id = p.user_id order by p.registrado is null, p.correo;
end $$;

-- Autoriza una lista de correos con un perfil. Quien ya tiene usuario entra directo; los demás reciben un código.
create or replace function public.cabana_autorizar(p_correos text[], p_rol text) returns integer
language plpgsql security definer set search_path = '' as $$
declare x text; c text; uid uuid; n integer := 0;
begin
  perform public.cabana_solo_admin();
  if p_rol is null or p_rol not in ('admin','carga','consulta') then raise exception 'perfil_malo'; end if;
  if coalesce(array_length(p_correos, 1), 0) not between 1 and 200 then raise exception 'lista_mala'; end if;
  foreach x in array p_correos loop
    c := lower(btrim(x));
    if c is null or length(c) > 254 or c !~ '^[^@\s<>"'',;]+@[^@\s<>"'',;]+\.[^@\s<>"'',;]+$' then raise exception 'correo_malo: %', left(coalesce(x, ''), 80); end if;
    if exists (select 1 from public.cabana_personas p where p.correo = c and p.user_id = auth.uid()) then continue; end if;
    select u.id into uid from auth.users u where lower(u.email) = c limit 1;
    insert into public.cabana_personas as p (correo, rol, user_id, registrado, codigo, vence, creado_por)
    values (c, p_rol, uid, case when uid is not null then now() end, case when uid is null then public.cabana_codigo() end, case when uid is null then now() + interval '14 days' end, auth.uid())
    on conflict (correo) do update set rol = excluded.rol, user_id = coalesce(p.user_id, excluded.user_id), registrado = coalesce(p.registrado, excluded.registrado);
    if uid is not null then insert into public.cabana_usuarios (user_id, rol) values (uid, p_rol) on conflict (user_id) do update set rol = excluded.rol; end if;
    n := n + 1;
  end loop;
  return n;
end $$;

-- Invitación nueva: para quien la perdió, se le venció o se olvidó la contraseña. La anterior deja de servir.
create or replace function public.cabana_invitar(p_correo text) returns text
language plpgsql security definer set search_path = '' as $$
declare r text;
begin
  perform public.cabana_solo_admin();
  if exists (select 1 from auth.users u where lower(u.email) = lower(p_correo) and coalesce(u.raw_app_meta_data ->> 'solo_cabana', '') <> 'si') then raise exception 'usuario_del_campo'; end if;
  update public.cabana_personas p set codigo = public.cabana_codigo(), vence = now() + interval '14 days', intentos = 0 where p.correo = lower(p_correo) returning p.codigo into r;
  if r is null then raise exception 'no_esta'; end if;
  return r;
end $$;

create or replace function public.cabana_perfil(p_correo text, p_rol text) returns void
language plpgsql security definer set search_path = '' as $$
declare uid uuid;
begin
  perform public.cabana_solo_admin();
  if p_rol is null or p_rol not in ('admin','carga','consulta') then raise exception 'perfil_malo'; end if;
  if exists (select 1 from public.cabana_personas p where p.correo = lower(p_correo) and p.user_id = auth.uid()) then raise exception 'es_tu_usuario'; end if;
  update public.cabana_personas p set rol = p_rol where p.correo = lower(p_correo) returning p.user_id into uid;
  if not found then raise exception 'no_esta'; end if;
  update public.cabana_usuarios u set rol = p_rol where u.user_id = uid;
end $$;

create or replace function public.cabana_quitar(p_correo text) returns void
language plpgsql security definer set search_path = '' as $$
declare uid uuid;
begin
  perform public.cabana_solo_admin();
  if exists (select 1 from public.cabana_personas p where p.correo = lower(p_correo) and p.user_id = auth.uid()) then raise exception 'es_tu_usuario'; end if;
  delete from public.cabana_personas p where p.correo = lower(p_correo) returning p.user_id into uid;
  delete from public.cabana_usuarios u where u.user_id = uid;
end $$;

revoke all on function public.cabana_lista_personas(), public.cabana_autorizar(text[], text), public.cabana_invitar(text), public.cabana_perfil(text, text), public.cabana_quitar(text) from public, anon;
grant execute on function public.cabana_lista_personas(), public.cabana_autorizar(text[], text), public.cabana_invitar(text), public.cabana_perfil(text, text), public.cabana_quitar(text) to authenticated;

-- ---------- Registro: solo lo puede usar la función "cabana-registro" ----------
-- Devuelve null si el correo y el código no coinciden con una invitación vigente, sin decir cuál de los dos falló.
create or replace function public.cabana_ver_invitacion(p_correo text, p_codigo text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare p public.cabana_personas; u record;
begin
  select * into p from public.cabana_personas x where x.correo = lower(btrim(p_correo)) for update;
  if not found or p.codigo is null or p.vence <= now() or p.intentos >= 10 then return null; end if;
  if p.codigo is distinct from upper(p_codigo) then update public.cabana_personas x set intentos = x.intentos + 1 where x.correo = p.correo; return null; end if;
  select a.id, coalesce(a.raw_app_meta_data ->> 'solo_cabana', '') = 'si' as propio into u from auth.users a where lower(a.email) = p.correo limit 1;
  return jsonb_build_object('user_id', u.id, 'propio', coalesce(u.propio, false));
end $$;

create or replace function public.cabana_alta(p_correo text, p_codigo text, p_user uuid, p_nombre text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare r text;
begin
  update public.cabana_personas p set codigo = null, vence = null, intentos = 0, user_id = p_user, registrado = coalesce(p.registrado, now()), nombre = coalesce(nullif(left(btrim(p_nombre), 80), ''), p.nombre)
   where p.correo = lower(btrim(p_correo)) and p.codigo = upper(p_codigo) and p.vence > now() and p.intentos < 10 returning p.rol into r;
  if r is null then return false; end if;
  insert into public.cabana_usuarios (user_id, rol) values (p_user, r) on conflict (user_id) do update set rol = excluded.rol;
  return true;
end $$;
revoke all on function public.cabana_ver_invitacion(text, text), public.cabana_alta(text, text, uuid, text) from public, anon, authenticated;
grant execute on function public.cabana_ver_invitacion(text, text), public.cabana_alta(text, text, uuid, text) to service_role;

notify pgrst, 'reload schema';
