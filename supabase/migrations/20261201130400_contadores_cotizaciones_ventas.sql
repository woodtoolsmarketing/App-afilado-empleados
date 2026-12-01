-- Contadores del panel principal del módulo de ventas: cuántas cotizaciones
-- hay cargadas / aprobadas / rechazadas / pendientes. Mapea los estados que ya
-- usa `cotizaciones_clientes` (concretada = aprobada, no_concretada = rechazada).
-- `p_solo_mios`: true cuenta sólo las del vendedor logueado; false, las de los 2
-- vendedores internos. SECURITY DEFINER para no depender de la RLS de cotizaciones.
create or replace function public.contadores_cotizaciones_ventas(p_solo_mios boolean default false)
  returns table(cargadas int, aprobadas int, rechazadas int, pendientes int)
  language sql stable security definer set search_path to 'public','pg_temp'
as $$
  with alcance as (
    select id from public.perfiles
     where (p_solo_mios and id = auth.uid())
        or ((not p_solo_mios) and rol = 'vendedor_interno')
  )
  select
    count(*)::int                                              as cargadas,
    count(*) filter (where c.estado = 'concretada')::int       as aprobadas,
    count(*) filter (where c.estado = 'no_concretada')::int    as rechazadas,
    count(*) filter (where c.estado = 'pendiente')::int        as pendientes
  from public.cotizaciones_clientes c
  where interno.gestiona_ventas()                 -- gate de permiso (DEFINER saltea RLS)
    and c.vendedor_id in (select id from alcance);
$$;

revoke all on function public.contadores_cotizaciones_ventas(boolean) from public, anon;
grant execute on function public.contadores_cotizaciones_ventas(boolean) to authenticated;
