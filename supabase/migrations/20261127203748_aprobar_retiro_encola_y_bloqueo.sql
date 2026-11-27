-- #2 (cont.): al aprobar el retiro, la nota va sola a la cola de impresión de la
-- oficina (ordenes_impresion). El agente del panel la imprime; la firma sale en
-- el comprobante porque el render (notaImprimibleDesdeFila) la pone cuando la
-- nota está 'aprobada'. Y un trigger blinda la cola: una nota en espera o
-- rechazada no puede entrar a imprimirse.

create or replace function public.aprobar_retiro(p_retiro_id uuid)
returns int
language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare
  v_uid uuid := auth.uid();
  n int;
  r record;
begin
  if not exists (select 1 from public.perfiles where id = v_uid and aprueba_retiros) then
    raise exception 'No tenés permiso para autorizar retiros.' using errcode = '42501';
  end if;

  update public.notas_pedido
     set aprobacion = 'aprobada',
         aprobacion_por = v_uid,
         aprobacion_en = now(),
         aprobacion_motivo = null,
         actualizado_en = now()
   where retiro_id = p_retiro_id
     and aprobacion = 'esperando';
  get diagnostics n = row_count;

  -- A la cola de la oficina, una orden por nota aprobada que todavía no se
  -- imprimió. Si ya tenía una orden viva (el índice único la rechaza), se ignora.
  for r in
    select id from public.notas_pedido
     where retiro_id = p_retiro_id
       and aprobacion = 'aprobada'
       and estado in ('pendiente', 'pendiente_cliente')
       and impresa_en is null
  loop
    begin
      insert into public.ordenes_impresion (nota_id, pedida_por, con_rol_de_visita, observacion)
      values (r.id, v_uid, false, 'Retiro autorizado');
    exception when unique_violation then
      null;  -- ya estaba en la cola
    end;
  end loop;

  return n;
end $function$;

-- Blindaje de la cola: una nota 'esperando' o 'rechazada' no puede encolarse a
-- imprimir. Cuando el vendedor pide autorización no debe salir en papel hasta que
-- Ariel la apruebe (ahí pasa a 'aprobada' y este trigger la deja pasar).
create or replace function public.ordenes_impresion_bloquea_sin_aprobar()
returns trigger
language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare
  v_aprob public.aprobacion_retiro;
begin
  if new.tipo = 'nota' and new.nota_id is not null then
    select aprobacion into v_aprob from public.notas_pedido where id = new.nota_id;
    if v_aprob in ('esperando', 'rechazada') then
      raise exception 'La nota espera autorización para el retiro y no se puede imprimir todavía.'
        using errcode = 'P0001';
    end if;
  end if;
  return new;
end $function$;

drop trigger if exists ordenes_impresion_sin_aprobar on public.ordenes_impresion;
create trigger ordenes_impresion_sin_aprobar
  before insert on public.ordenes_impresion
  for each row execute function public.ordenes_impresion_bloquea_sin_aprobar();
