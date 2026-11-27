-- #2 (fix de seguridad): la política notas_editar_propias deja al vendedor
-- UPDATE-ear su propia nota pendiente sin restringir COLUMNAS, así que podría
-- hacer `update notas_pedido set aprobacion='aprobada'` él mismo y saltarse la
-- firma de Ariel. Se blinda la columna con un trigger (mismo patrón que
-- impresora_ip / columnas privilegiadas de perfiles): el DUEÑO sólo puede dejar
-- la nota 'esperando' (pedir); aprobar, rechazar o limpiar la aprobación es de
-- quien autoriza (aprueba_retiros) o administración. Las RPCs definer siguen
-- andando: marcar_retira_hoy pone 'esperando' (permitido), y aprobar/rechazar los
-- corre Ariel (que tiene aprueba_retiros), así que pasan el chequeo.
create or replace function public.notas_pedido_protege_aprobacion()
returns trigger
language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
begin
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
  return new;
end $function$;

drop trigger if exists notas_pedido_protege_aprobacion on public.notas_pedido;
create trigger notas_pedido_protege_aprobacion
  before update on public.notas_pedido
  for each row execute function public.notas_pedido_protege_aprobacion();
