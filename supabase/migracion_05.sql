-- ============================================================
-- Migración 05 · Seguridad
-- 1) Historial: cada vez que se modifica o borra algo, se guarda cómo estaba antes.
--    Nadie puede borrar ni cambiar el historial desde el programa (ni alguien que robe una sesión).
-- 2) Verificación en dos pasos: si una cuenta la tiene activada, la base de datos y los archivos
--    solo responden a sesiones que pusieron el código. Las cuentas sin ella siguen funcionando igual.
-- Se puede correr más de una vez sin problema.
-- ============================================================

-- ---------- 1) Historial de cambios ----------
create table if not exists public.historial (
  id bigint generated always as identity primary key,
  tabla text not null,
  accion text not null,              -- UPDATE o DELETE
  fila_id text,
  fila jsonb not null,               -- cómo estaba la fila antes del cambio
  usuario uuid,
  cuando timestamptz not null default now()
);
create index if not exists historial_tabla_fila on public.historial (tabla, fila_id, cuando desc);
alter table public.historial enable row level security;
drop policy if exists "leer historial" on public.historial;
create policy "leer historial" on public.historial for select to authenticated using (true);
-- Sin permisos de escritura para la app: solo lo llena la base de datos
revoke insert, update, delete, truncate on public.historial from anon, authenticated;
revoke all on public.historial from anon;
grant select on public.historial to authenticated;

create or replace function public.guardar_historial() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.historial (tabla, accion, fila_id, fila, usuario)
  values (tg_table_name, tg_op, old.id::text, to_jsonb(old), auth.uid());
  return null;
end $$;
revoke all on function public.guardar_historial() from public, anon, authenticated;

do $$
declare t text;
begin
  foreach t in array array['lotes','siembras','rindes','infra','proveedores','productos','labores_tipo','comprobantes','ordenes','labores'] loop
    execute format('drop trigger if exists historial on public.%I', t);
    execute format('create trigger historial after update or delete on public.%I for each row execute function public.guardar_historial()', t);
  end loop;
end $$;

-- Nadie puede vaciar tablas enteras desde la app
revoke truncate on all tables in schema public from anon, authenticated;

-- ---------- 2) Verificación en dos pasos obligatoria para quien la activó ----------
create or replace function public.dos_pasos_ok() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(auth.jwt() ->> 'aal', '') = 'aal2'
      or not exists (select 1 from auth.mfa_factors f where f.user_id = auth.uid() and f.status = 'verified');
$$;
revoke all on function public.dos_pasos_ok() from public, anon;
grant execute on function public.dos_pasos_ok() to authenticated;

do $$
declare t text;
begin
  foreach t in array array['lotes','siembras','rindes','infra','proveedores','productos','labores_tipo','comprobantes','ordenes','labores','historial'] loop
    execute format('drop policy if exists "dos pasos" on public.%I', t);
    execute format('create policy "dos pasos" on public.%I as restrictive for all to authenticated using ((select public.dos_pasos_ok())) with check ((select public.dos_pasos_ok()))', t);
  end loop;
end $$;

drop policy if exists "dos pasos archivos" on storage.objects;
create policy "dos pasos archivos" on storage.objects as restrictive for all to authenticated
  using ((select public.dos_pasos_ok())) with check ((select public.dos_pasos_ok()));

-- Si ya se corrió la migración 07, el historial también queda cerrado para los invitados de la cabaña
do $$
begin
  if to_regprocedure('public.es_del_campo()') is not null then
    drop policy if exists "solo gente del campo" on public.historial;
    create policy "solo gente del campo" on public.historial as restrictive for all to authenticated using ((select public.es_del_campo())) with check ((select public.es_del_campo()));
  end if;
end $$;

notify pgrst, 'reload schema';
