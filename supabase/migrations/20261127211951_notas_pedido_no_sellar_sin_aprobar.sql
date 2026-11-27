-- #2 (fix de revisión, backstop): el gate de la UI (DetalleNota/panel) evita
-- LLEGAR al botón de imprimir, pero la impresión directa (imprimirNotas +
-- marcarImpresas) es un UPDATE a notas_pedido sin gate por aprobacion, así que no
-- debe depender sólo de la pantalla. Se extiende el trigger que ya blinda la
-- columna aprobacion para que ADEMÁS impida sellar como 'impresa' (estado o
-- impresa_en) una nota en espera/rechazada, espejando el blindaje de la cola
-- (ordenes_impresion_bloquea_sin_aprobar). Una nota 'aprobada' sí se sella normal.
create or replace function public.notas_pedido_protege_aprobacion()
returns trigger
language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
begin
  -- (a) El dueño sólo puede dejar la nota 'esperando' (pedir); aprobar, rechazar o
  -- limpiar la aprobación es de quien autoriza (aprueba_retiros) o administración.
  if new.aprobacion is distinct from old.aprobacion then
    if new.aprobacion is distinct from 'esperando'::public.aprobacion_retiro then
      if not (
        exists (select 1 from public.perfiles where id = auth.uid() and aprueba_retiros)
        or interno.es_administracion()
      ) then
        raise exception 'Sólo quien autoriza puede aprobar o rechazar un retiro.'
          using errcode = '42501';
      end if;
    end if;
  end if;

  -- (b) Backstop de impresión: una nota en espera o rechazada no puede pasar a
  -- 'impresa' ni recibir impresa_en por ningún camino (la cola ya está bloqueada;
  -- esto cubre la impresión directa / marcarImpresas).
  if new.aprobacion in ('esperando'::public.aprobacion_retiro, 'rechazada'::public.aprobacion_retiro)
     and (
       (new.impresa_en is not null and old.impresa_en is null)
       or (new.estado = 'impresa'::public.estado_nota_pedido
           and old.estado is distinct from 'impresa'::public.estado_nota_pedido)
     ) then
    raise exception 'La nota espera autorización para el retiro y no se puede imprimir todavía.'
      using errcode = 'P0001';
  end if;

  return new;
end $function$;

drop trigger if exists notas_pedido_protege_aprobacion on public.notas_pedido;
create trigger notas_pedido_protege_aprobacion
  before update on public.notas_pedido
  for each row execute function public.notas_pedido_protege_aprobacion();
