-- Fix de revisión de `marcar_nota_impresion`: el guard de estado (pendiente/impresa)
-- se leía en una variable y el UPDATE filtraba sólo por id, así que bajo concurrencia
-- (READ COMMITTED) una transición de estado de OTRA transacción —p. ej. una anulación
-- o una entrega que commitea entre el SELECT y el UPDATE— podía quedar pisada y revivir
-- la nota a 'impresa'/'pendiente' conservando metadata de anulación. Se agrega el
-- predicado de estado al propio UPDATE: si la nota ya no está en pendiente/impresa, no
-- afecta filas y el chequeo de row_count corta con un mensaje claro (antes era código
-- muerto porque la existencia ya estaba probada arriba).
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

  if estado_actual not in ('pendiente'::public.estado_nota_pedido, 'impresa'::public.estado_nota_pedido) then
    raise exception 'Sólo se puede cambiar el estado de impresión de una nota pendiente o impresa.' using errcode = '22023';
  end if;

  update public.notas_pedido n set
    estado         = case when p_impresa then 'impresa'::public.estado_nota_pedido
                          else 'pendiente'::public.estado_nota_pedido end,
    impresa_en     = case when p_impresa then coalesce(n.impresa_en, now()) else null end,
    actualizado_en = now()
  where n.id = p_nota_id
    -- el predicado de estado va TAMBIÉN acá (no sólo en el chequeo de arriba): si
    -- otra transacción cambió el estado en el ínterin, no matchea y no se pisa.
    and n.estado in ('pendiente'::public.estado_nota_pedido, 'impresa'::public.estado_nota_pedido);

  get diagnostics filas = row_count;
  if filas = 0 then
    raise exception 'El estado de la nota cambió mientras tanto. Recargá y volvé a intentar.' using errcode = 'P0001';
  end if;
end;
$$;

comment on function public.marcar_nota_impresion(uuid, boolean) is
  'Admin-only (SECURITY DEFINER): fuerza el estado de impresión de una nota entre pendiente (sin imprimir) e impresa, para corregir casos mal marcados (p. ej. el bug del timeout). No reimprime; el trigger notas_pedido_protege_aprobacion sigue impidiendo sellar una nota en espera/rechazada. El UPDATE filtra por estado pendiente/impresa para no pisar transiciones concurrentes.';

revoke all on function public.marcar_nota_impresion(uuid, boolean) from public;
revoke all on function public.marcar_nota_impresion(uuid, boolean) from anon;
grant execute on function public.marcar_nota_impresion(uuid, boolean) to authenticated;
