-- #3 (estricto, decisión del dueño 27/11): una nota hecha FUERA del recorrido NO
-- entra al rol de visita. Sólo la nota hecha DESDE una parada (que ya trae
-- parada_id) suma al rol. Se desarman las dos vías que metían una nota suelta:
--   (a) el trigger que le ponía la parada del día, y
--   (b) la RPC que materializaba una visita.
-- Lo ya materializado (histórico) se deja; esto rige de acá en adelante.

-- (a) El trigger que enganchaba la nota suelta a una parada existente: fuera.
drop trigger if exists enganchar_nota_a_la_visita_del_dia on public.notas_pedido;

-- (b) La RPC que materializaba la visita queda NO-OP, para que ni los teléfonos
-- que todavía la llaman (APK < 2.4.0) metan la nota al rol. Se conserva la firma
-- para no romper la llamada (la app la tragaba igual).
create or replace function public.registrar_visita_fuera_de_rol(
  p_cliente_id uuid,
  p_direccion_id uuid default null::uuid,
  p_observacion text default ''::text,
  p_vendio boolean default true,
  p_cobro boolean default false,
  p_retiro_afilado boolean default false,
  p_entrego boolean default false,
  p_nota_ids uuid[] default '{}'::uuid[]
) returns public.paradas
language plpgsql
security definer
set search_path to 'public', 'extensions', 'pg_temp'
as $function$
begin
  -- Estricto: la nota fuera del recorrido ya no materializa una visita en el rol.
  return null;
end;
$function$;
