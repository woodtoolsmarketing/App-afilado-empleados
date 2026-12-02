-- Campo libre de descripción en la ficha técnica (lo precarga el antecedente;
-- también sirve en general para describir la herramienta en texto). Nullable.
alter table public.fichas_tecnicas add column if not exists descripcion text;

-- Clientes que tienen antecedentes, ordenados por los que MÁS reportes técnicos
-- (fichas) tienen, después por cantidad de antecedentes. Incluye los no enlazados
-- al padrón (agrupados por nombre, cliente_id null). Para el buscador de la solapa.
create or replace function public.clientes_con_antecedentes(p_texto text default null)
returns table(cliente_id uuid, razon_social text, codigo text, cuit text, n_antecedentes bigint, n_fichas bigint)
language sql stable security definer set search_path to 'public','pg_temp'
as $$
  with base as (
    select c.id as cliente_id,
           coalesce(nullif(btrim(c.razon_social),''), c.nombre_fantasia, max(a.cliente_nombre)) as razon_social,
           c.codigo, c.cuit, count(*)::bigint as n_antecedentes
    from public.antecedentes_cotizaciones a
    join public.clientes c on c.id = a.cliente_id
    group by c.id, c.razon_social, c.nombre_fantasia, c.codigo, c.cuit
    union all
    select null::uuid, a.cliente_nombre, max(a.codigo_cliente), null::text, count(*)::bigint
    from public.antecedentes_cotizaciones a
    where a.cliente_id is null
    group by a.cliente_nombre
  )
  select b.cliente_id, b.razon_social, b.codigo, b.cuit, b.n_antecedentes,
         coalesce((select count(*) from public.fichas_tecnicas f where f.cliente_id = b.cliente_id), 0)::bigint as n_fichas
  from base b
  where interno.gestiona_ventas()
    and ( p_texto is null or btrim(p_texto) = ''
          or b.razon_social ilike '%'||btrim(p_texto)||'%'
          or coalesce(b.codigo,'') ilike '%'||btrim(p_texto)||'%' )
  order by n_fichas desc, b.n_antecedentes desc, b.razon_social;
$$;

-- Los antecedentes de un cliente (por id del padrón, o por nombre si no está
-- enlazado), opcionalmente filtrados por texto. Ordenados por fecha desc.
create or replace function public.buscar_antecedentes(
  p_cliente_id uuid default null,
  p_cliente_nombre text default null,
  p_texto text default null,
  p_limite int default 150
) returns setof public.antecedentes_cotizaciones
language sql stable security definer set search_path to 'public','pg_temp'
as $$
  select a.* from public.antecedentes_cotizaciones a
  where interno.gestiona_ventas()
    and (
      (p_cliente_id is not null and a.cliente_id = p_cliente_id)
      or (p_cliente_id is null and p_cliente_nombre is not null and a.cliente_id is null and a.cliente_nombre = p_cliente_nombre)
      or (p_cliente_id is null and p_cliente_nombre is null)
    )
    and ( p_texto is null or btrim(p_texto) = '' or a.busqueda like '%'||lower(btrim(p_texto))||'%' )
  order by a.fecha desc nulls last, a.creado_en desc
  limit greatest(1, least(coalesce(p_limite,150), 500));
$$;

revoke execute on function public.clientes_con_antecedentes(text) from public, anon;
revoke execute on function public.buscar_antecedentes(uuid, text, text, int) from public, anon;
grant execute on function public.clientes_con_antecedentes(text) to authenticated;
grant execute on function public.buscar_antecedentes(uuid, text, text, int) to authenticated;