-- #1 Rol maestro desde los Excel (decisión del dueño 27/11): carga de VARIOS
-- archivos juntos, mapeando cada uno al vendedor por el apellido del nombre del
-- archivo. Golik NO es vendedor → sus clientes van a una tabla GENERAL aparte
-- (sin vendedor), para repartir después. Se extrae: código (col "CLIENTE Nº" o
-- "Cod"), hora (col "HORA" si está) y el nombre de la solapa como origen (zona o
-- día). La razón social sale del padrón. Reemplaza el rol maestro del vendedor.

alter table public.rol_maestro add column if not exists origen text;
alter table public.rol_maestro add column if not exists hora text;

create table if not exists public.rol_maestro_general (
  id uuid primary key default gen_random_uuid(),
  cliente_id uuid not null references public.clientes(id) on delete cascade,
  origen text,
  hora text,
  orden integer,
  activo boolean not null default true,
  cargado_por uuid references public.perfiles(id),
  creado_en timestamptz not null default now(),
  unique (cliente_id)
);
alter table public.rol_maestro_general enable row level security;
create policy rol_maestro_general_leer on public.rol_maestro_general
  for select to authenticated using (interno.puede_ver_todo());

-- Carga masiva (atómica, sólo oficina): por cada entrada, reemplaza el rol
-- maestro del vendedor (vendedor_id) o el listado general (vendedor_id null).
create or replace function public.cargar_rol_maestro_masivo(p_cargas jsonb)
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare
  carga jsonb;
  v_vendedor uuid;
  v_items jsonb;
  v_uid uuid := auth.uid();
  n int;
  r jsonb := '{}'::jsonb;
begin
  if not interno.es_administracion() then
    raise exception 'No tenés permiso para cargar el rol maestro.' using errcode = '42501';
  end if;

  for carga in select * from jsonb_array_elements(p_cargas) loop
    v_vendedor := nullif(carga->>'vendedor_id', '')::uuid;
    v_items := coalesce(carga->'items', '[]'::jsonb);

    if v_vendedor is not null then
      update public.rol_maestro set activo = false where vendedor_id = v_vendedor and activo;
      insert into public.rol_maestro (vendedor_id, cliente_id, origen, hora, orden, activo, cargado_por)
      select v_vendedor, (it->>'cliente_id')::uuid, it->>'origen', it->>'hora',
             (it->>'orden')::int, true, v_uid
      from jsonb_array_elements(v_items) it
      on conflict (vendedor_id, cliente_id) do update set
        activo = true, origen = excluded.origen, hora = excluded.hora,
        orden = excluded.orden, cargado_por = excluded.cargado_por, actualizado_en = now();
      get diagnostics n = row_count;
      r := r || jsonb_build_object(v_vendedor::text, n);
    else
      update public.rol_maestro_general set activo = false where activo;
      insert into public.rol_maestro_general (cliente_id, origen, hora, orden, activo, cargado_por)
      select (it->>'cliente_id')::uuid, it->>'origen', it->>'hora', (it->>'orden')::int, true, v_uid
      from jsonb_array_elements(v_items) it
      on conflict (cliente_id) do update set
        activo = true, origen = excluded.origen, hora = excluded.hora,
        orden = excluded.orden, cargado_por = excluded.cargado_por;
      get diagnostics n = row_count;
      r := r || jsonb_build_object('general', n);
    end if;
  end loop;
  return r;
end $function$;

revoke all on function public.cargar_rol_maestro_masivo(jsonb) from anon, public;
grant execute on function public.cargar_rol_maestro_masivo(jsonb) to authenticated;
