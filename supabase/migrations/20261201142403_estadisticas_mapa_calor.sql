-- Mapa de calor de visitas para Estadísticas: puntos (lat,lng) con peso = cantidad
-- de visitas, agregados por coordenada redondeada (~110 m). Mismos filtros y gate
-- que estadisticas_visitas (paradas visitadas -> roles_visita -> clientes). La
-- ubicación sale de la propia visita (visitas.lat/lng, lo que el vendedor registró).
create or replace function public.estadisticas_mapa_calor(
  p_desde date,
  p_hasta date,
  p_vendedor uuid default null,
  p_zona text default null,
  p_cp text default null
) returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare v jsonb;
begin
  if not interno.puede_ver_todo() then
    raise exception 'No tenés permiso para ver las estadísticas.' using errcode = '42501';
  end if;
  if p_desde is null or p_hasta is null or p_hasta < p_desde then
    raise exception 'Rango de fechas inválido.' using errcode = '22023';
  end if;

  select coalesce(
    jsonb_agg(jsonb_build_object('lat', lat, 'lng', lng, 'peso', peso) order by peso),
    '[]'::jsonb
  )
  into v
  from (
    select round(vi.lat::numeric, 3)::float8 as lat,
           round(vi.lng::numeric, 3)::float8 as lng,
           count(*)::int as peso
    from public.visitas vi
    join public.paradas p on p.id = vi.parada_id
    join public.roles_visita rv on rv.id = p.rol_visita_id
    left join public.clientes c on c.id = p.cliente_id
    where vi.lat is not null and vi.lng is not null
      and p.estado = 'visitada'
      and rv.fecha between p_desde and p_hasta
      and (p_vendedor is null or rv.vendedor_id = p_vendedor)
      and (p_zona is null or c.zona = p_zona)
      and (p_cp is null or c.codigo_postal = p_cp)
    group by 1, 2
  ) q;

  return v;
end
$function$;

-- Defensa en profundidad (como el resto de las funciones de sesión): sólo logueados.
revoke all on function public.estadisticas_mapa_calor(date, date, uuid, text, text) from public, anon;
grant execute on function public.estadisticas_mapa_calor(date, date, uuid, text, text) to authenticated;
