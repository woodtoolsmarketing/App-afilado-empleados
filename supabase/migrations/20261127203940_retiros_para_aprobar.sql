-- #2 (cont.): la lista de retiros esperando autorización, agrupados por retiro,
-- para quien autoriza (Ariel). Gateada a aprueba_retiros: devuelve [] para el resto.
create or replace function public.retiros_para_aprobar()
returns jsonb
language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare
  v_uid uuid := auth.uid();
  res jsonb;
begin
  if not exists (select 1 from public.perfiles where id = v_uid and aprueba_retiros) then
    return '[]'::jsonb;
  end if;

  select coalesce(jsonb_agg(to_jsonb(sub) order by sub.creado_en desc), '[]'::jsonb)
    into res
  from (
    select n.retiro_id,
           min(n.creado_en) as creado_en,
           coalesce(max(p.nombre_completo), '') as vendedor_nombre,
           coalesce(max(n.cliente_nombre), '') as cliente_nombre,
           coalesce(sum(n.total), 0) as total,
           jsonb_agg(
             jsonb_build_object('id', n.id, 'numero', n.numero, 'total', n.total)
             order by n.creado_en
           ) as notas
    from public.notas_pedido n
    left join public.perfiles p on p.id = n.vendedor_id
    where n.aprobacion = 'esperando' and n.retiro_id is not null
    group by n.retiro_id
  ) sub;

  return res;
end $function$;

revoke all on function public.retiros_para_aprobar() from anon, public;
grant execute on function public.retiros_para_aprobar() to authenticated;
