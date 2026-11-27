-- #4 Estadísticas (panel, oficina). Resumen de visitas por rango de fechas, con
-- filtros opcionales por vendedor, zona (código) y código postal. Lectura de la
-- oficina (admin/supervisor/administración).
create or replace function public.estadisticas_visitas(
  p_desde date,
  p_hasta date,
  p_vendedor uuid default null,
  p_zona text default null,
  p_cp text default null
) returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare v jsonb;
begin
  if not interno.puede_ver_todo() then
    raise exception 'No tenés permiso para ver las estadísticas.' using errcode = '42501';
  end if;
  if p_desde is null or p_hasta is null or p_hasta < p_desde then
    raise exception 'Rango de fechas inválido.' using errcode = '22023';
  end if;

  with base as (
    select p.id, p.estado, p.cliente_id, rv.fecha, rv.vendedor_id,
           c.zona, c.codigo_postal, c.razon_social, c.codigo as cliente_codigo
    from public.paradas p
    join public.roles_visita rv on rv.id = p.rol_visita_id
    left join public.clientes c on c.id = p.cliente_id
    where rv.fecha between p_desde and p_hasta
      and (p_vendedor is null or rv.vendedor_id = p_vendedor)
      and (p_zona is null or c.zona = p_zona)
      and (p_cp is null or c.codigo_postal = p_cp)
  ),
  vis as (
    select *, (estado = 'visitada') as visitado,
           (estado in ('no_visitada', 'omitida')) as no_visitado
    from base
  )
  select jsonb_build_object(
    'resumen', (select jsonb_build_object(
        'visitados', count(*) filter (where visitado),
        'no_visitados', count(*) filter (where no_visitado),
        'total_paradas', count(*),
        'clientes', count(distinct cliente_id) filter (where visitado),
        'zonas', count(distinct zona) filter (where visitado and zona is not null)
      ) from vis),
    'por_vendedor', coalesce((select jsonb_agg(x order by (x->>'visitados')::int desc) from (
        select jsonb_build_object(
          'vendedor_id', vendedor_id,
          'nombre', (select nombre_completo from public.perfiles where id = v.vendedor_id),
          'codigo', (select codigo_vendedor from public.perfiles where id = v.vendedor_id),
          'visitados', count(*) filter (where visitado),
          'no_visitados', count(*) filter (where no_visitado),
          'clientes', count(distinct cliente_id) filter (where visitado)
        ) x
        from vis v group by vendedor_id) q), '[]'::jsonb),
    'por_zona', coalesce((select jsonb_agg(x order by (x->>'visitados')::int desc) from (
        select jsonb_build_object(
          'zona', coalesce(zona, '(sin zona)'),
          'visitados', count(*) filter (where visitado),
          'no_visitados', count(*) filter (where no_visitado)
        ) x
        from vis group by zona) q), '[]'::jsonb),
    'por_dia', coalesce((select jsonb_agg(x order by x->>'fecha') from (
        select jsonb_build_object('fecha', fecha, 'visitados', count(*) filter (where visitado)) x
        from vis group by fecha) q), '[]'::jsonb),
    'ranking', coalesce((select jsonb_agg(x order by (x->>'visitas')::int desc) from (
        select jsonb_build_object(
          'cliente', coalesce(razon_social, '(sin nombre)'),
          'codigo', cliente_codigo,
          'zona', zona,
          'visitas', count(*) filter (where visitado)
        ) x
        from vis where cliente_id is not null
        group by cliente_id, razon_social, cliente_codigo, zona
        having count(*) filter (where visitado) > 0
        order by count(*) filter (where visitado) desc
        limit 100) q), '[]'::jsonb)
  ) into v;
  return v;
end $function$;

revoke all on function public.estadisticas_visitas(date, date, uuid, text, text) from anon, public;
grant execute on function public.estadisticas_visitas(date, date, uuid, text, text) to authenticated;
