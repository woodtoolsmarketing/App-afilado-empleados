-- Cola de impresión: quitar (cancelar) una orden que NO hace falta imprimir.
--
-- La oficina ve en la Cola de impresión lo que los vendedores mandaron —notas,
-- rol de visita, cobranzas, reportes—. A veces una no hay que imprimirla: el
-- vendedor ya la sacó en papel desde el teléfono, se mandó por error, o quedó
-- una fallida vieja que no se va a reintentar. Hasta ahora no había forma de
-- sacarla: quedaba esperando para siempre (o reapareciendo).
--
-- `cancelar_orden_impresion` la pasa a 'cancelada' (NO la borra: queda el
-- registro de quién la pidió y cuándo). Sólo toca la orden de impresión —la
-- nota/cobranza/rol NO se tocan—: cancelar el pedido de papel no cambia el
-- documento, que sigue como estaba (la nota sin imprimir, el cobro sin sellar).
--
-- El estado 'cancelada' ya existía: lo usa el teléfono cuando el vendedor imprime
-- una nota en la calle (así la oficina no la reimprime), vía la policy RLS
-- `ordenes_impresion_cancelar_propia` (sólo las PROPIAS pendientes). Esta función
-- es el equivalente para la OFICINA, que puede quitar la de cualquiera y también
-- descartar una 'fallida'. SECURITY DEFINER + guard `puede_ver_todo()`, igual que
-- reclamar/reencolar/resolver/liberar (no depende de RLS fila por fila).
--
-- Reversible: una 'cancelada' vuelve a la cola con `reencolar_orden_impresion`
-- (ya contempla 'fallida' y 'cancelada'); o el vendedor la manda de nuevo.
--
-- No se permite cancelar una 'imprimiendo' (se está sacando el papel justo
-- ahora): el botón del panel la tiene deshabilitada, y si el agente la reclama
-- entre el render y el clic, el UPDATE no matchea y se devuelve P0002 para que la
-- oficina refresque, en vez de pisar una impresión en curso.

create or replace function public.cancelar_orden_impresion(p_orden_id uuid)
returns void
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_afectadas int;
begin
  if not interno.puede_ver_todo() then
    raise exception 'Solo la oficina quita ordenes de la cola de impresion' using errcode = '42501';
  end if;

  update public.ordenes_impresion
     set estado       = 'cancelada',
         resuelta_en  = now(),
         tomada_en    = null,
         motivo_fallo = null
   where id = p_orden_id
     and estado in ('pendiente', 'fallida');
  get diagnostics v_afectadas = row_count;

  if v_afectadas = 0 then
    raise exception 'Esa orden ya no esta esperando (puede estar imprimiendose o ya se resolvio). Actualiza la lista.'
      using errcode = 'P0002';
  end if;
end;
$$;

revoke all on function public.cancelar_orden_impresion(uuid) from public, anon;
grant execute on function public.cancelar_orden_impresion(uuid) to authenticated;
