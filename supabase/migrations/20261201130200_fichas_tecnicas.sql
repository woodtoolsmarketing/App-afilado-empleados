-- ─────────────────────────────────────────────────────────────────────────
-- Fichas técnicas del módulo de Ventas (vendedor interno).
-- Cada ficha es una herramienta a fabricar/cotizar: cliente + tipo + medidas +
-- código + aplicación + máquina + plano (AutoCAD) + enlace a su cotización.
-- ─────────────────────────────────────────────────────────────────────────

-- Guardias de rol. El vendedor interno NO hereda nada de las otras (es_admin,
-- puede_ver_todo…): se definen propias.
create or replace function interno.es_vendedor_interno() returns boolean
  language sql stable set search_path to 'public','pg_temp'
as $$ select interno.rol_actual() = 'vendedor_interno' and interno.esta_habilitado(); $$;

-- Quién gestiona el módulo de ventas: los vendedores internos y la oficina.
create or replace function interno.gestiona_ventas() returns boolean
  language sql stable set search_path to 'public','pg_temp'
as $$ select interno.es_vendedor_interno() or interno.puede_ver_todo(); $$;

create table if not exists public.fichas_tecnicas (
  id                uuid primary key default gen_random_uuid(),
  vendedor_id       uuid not null references public.perfiles(id),
  -- Cliente: puede ser uno del padrón (cliente_id) o cargado a mano (sólo nombre).
  cliente_id        uuid references public.clientes(id),
  cliente_codigo    text,
  cliente_cuit      text,
  cliente_nombre    text not null,
  -- sierra | mecha | cuchilla | cabezal | fresa | otros
  tipo_herramienta  text not null,
  tipo_otros        text,
  -- Medidas estructuradas (Ø ext, ancho, espesor, agujero, dientes, largo) +
  -- "otras" libre. Se guarda como jsonb para no atar la ficha a un set fijo.
  medidas           jsonb not null default '{}'::jsonb,
  codigo_herramienta text,
  aplicacion        text,
  maquina           text,
  -- Plano de AutoCAD (se completa en el módulo PC; en el celular sólo se ve).
  plano_numero      text,
  plano_dwg_ruta    text,
  plano_preview_url text,
  -- La cotización que salió de esta ficha (ver cotizaciones_clientes).
  cotizacion_id     uuid references public.cotizaciones_clientes(id) on delete set null,
  creado_en         timestamptz not null default now(),
  actualizado_en    timestamptz not null default now(),
  constraint fichas_tecnicas_tipo_chk
    check (tipo_herramienta in ('sierra','mecha','cuchilla','cabezal','fresa','otros'))
);

create index if not exists fichas_tecnicas_vendedor_idx on public.fichas_tecnicas (vendedor_id);
create index if not exists fichas_tecnicas_cliente_idx  on public.fichas_tecnicas (cliente_id);
create index if not exists fichas_tecnicas_cotizacion_idx on public.fichas_tecnicas (cotizacion_id);
create index if not exists fichas_tecnicas_creado_idx   on public.fichas_tecnicas (creado_en desc);

-- actualizado_en se mueve solo en cada UPDATE.
create or replace function public.fichas_tecnicas_touch() returns trigger
  language plpgsql set search_path to 'public','pg_temp'
as $$ begin new.actualizado_en = now(); return new; end; $$;

drop trigger if exists fichas_tecnicas_touch on public.fichas_tecnicas;
create trigger fichas_tecnicas_touch before update on public.fichas_tecnicas
  for each row execute function public.fichas_tecnicas_touch();

-- ── RLS ────────────────────────────────────────────────────────────────────
alter table public.fichas_tecnicas enable row level security;

-- Ver: los vendedores internos ven TODAS (las de ambos, para el "Reporte
-- técnico"); la oficina también.
drop policy if exists fichas_leer on public.fichas_tecnicas;
create policy fichas_leer on public.fichas_tecnicas for select
  using (interno.gestiona_ventas());

-- Crear: el vendedor interno crea las suyas (vendedor_id propio); la oficina, cualquiera.
drop policy if exists fichas_crear on public.fichas_tecnicas;
create policy fichas_crear on public.fichas_tecnicas for insert
  with check (
    (interno.es_vendedor_interno() and vendedor_id = auth.uid())
    or interno.puede_ver_todo()
  );

-- Editar: el dueño de la ficha o la oficina.
drop policy if exists fichas_editar on public.fichas_tecnicas;
create policy fichas_editar on public.fichas_tecnicas for update
  using ((interno.es_vendedor_interno() and vendedor_id = auth.uid()) or interno.puede_ver_todo())
  with check ((interno.es_vendedor_interno() and vendedor_id = auth.uid()) or interno.puede_ver_todo());

-- Borrar: el dueño o la oficina.
drop policy if exists fichas_borrar on public.fichas_tecnicas;
create policy fichas_borrar on public.fichas_tecnicas for delete
  using ((interno.es_vendedor_interno() and vendedor_id = auth.uid()) or interno.puede_ver_todo());

grant select, insert, update, delete on public.fichas_tecnicas to authenticated;

-- ── Autocompletado global de Aplicación / Máquina / Código ──────────────────
-- Devuelve los valores ya cargados (por cualquiera) para que se estandaricen.
create or replace function public.sugerencias_ficha(p_campo text, p_prefijo text default '')
  returns setof text
  language sql stable security definer set search_path to 'public','pg_temp'
as $$
  with base as (
    select case p_campo
      when 'aplicacion'         then aplicacion
      when 'maquina'            then maquina
      when 'codigo_herramienta' then codigo_herramienta
      else null end as v
    from public.fichas_tecnicas
    where interno.gestiona_ventas()        -- gate de permiso (SECURITY DEFINER saltea RLS)
  )
  select distinct v from base
  where v is not null and btrim(v) <> ''
    and (btrim(coalesce(p_prefijo,'')) = '' or v ilike btrim(p_prefijo) || '%')
  order by v
  limit 20;
$$;

revoke all on function public.sugerencias_ficha(text, text) from public, anon;
grant execute on function public.sugerencias_ficha(text, text) to authenticated;
