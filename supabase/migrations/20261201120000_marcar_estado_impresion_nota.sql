-- Un administrador puede forzar el estado de impresión de una nota entre
-- 'pendiente' (sin imprimir) e 'impresa'. Es la puerta para los casos en que la
-- impresión quedó mal marcada: p. ej. el bug del timeout del 25/11, donde la nota
-- SÍ se imprimió pero quedó como pendiente. Admin-only (igual que anular/modificar).
--
-- No reimprime nada: sólo corrige el estado en la base. El trigger
-- notas_pedido_protege_aprobacion sigue vigente, así que una nota en espera o
-- rechazada de retiro NO se puede marcar impresa por acá tampoco.
create or replace function public.marcar_nota_impresion(
  p_nota_id uuid,
  p_impresa boolean
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  estado_actual public.estado_nota_pedido;
  filas integer;
begin
  if not interno.es_admin() then
    raise exception 'Sólo un administrador puede cambiar el estado de impresión.' using errcode = '42501';
  end if;

  select n.estado into estado_actual from public.notas_pedido n where n.id = p_nota_id;
  if estado_actual is null then
    raise exception 'Esa nota no existe.' using errcode = 'P0002';
  end if;

  -- Sólo alterna entre pendiente (sin imprimir) e impresa. Las anuladas,
  -- entregadas y las que esperan código de cliente tienen su propio flujo y no se
  -- tocan por acá.
  if estado_actual not in ('pendiente'::public.estado_nota_pedido, 'impresa'::public.estado_nota_pedido) then
    raise exception 'Sólo se puede cambiar el estado de impresión de una nota pendiente o impresa.' using errcode = '22023';
  end if;

  update public.notas_pedido n set
    estado         = case when p_impresa then 'impresa'::public.estado_nota_pedido
                          else 'pendiente'::public.estado_nota_pedido end,
    -- al marcar impresa se respeta una fecha previa (si ya tenía) o se pone ahora;
    -- al volver a sin imprimir se limpia.
    impresa_en     = case when p_impresa then coalesce(n.impresa_en, now()) else null end,
    actualizado_en = now()
  where n.id = p_nota_id;

  get diagnostics filas = row_count;
  if filas = 0 then
    raise exception 'No pudimos cambiar el estado de esa nota.' using errcode = '42501';
  end if;
end;
$$;

comment on function public.marcar_nota_impresion(uuid, boolean) is
  'Admin-only (SECURITY DEFINER): fuerza el estado de impresión de una nota entre pendiente (sin imprimir) e impresa, para corregir casos mal marcados (p. ej. el bug del timeout). No reimprime; el trigger notas_pedido_protege_aprobacion sigue impidiendo sellar una nota en espera/rechazada de retiro.';

revoke all on function public.marcar_nota_impresion(uuid, boolean) from public;
revoke all on function public.marcar_nota_impresion(uuid, boolean) from anon;
grant execute on function public.marcar_nota_impresion(uuid, boolean) to authenticated;
