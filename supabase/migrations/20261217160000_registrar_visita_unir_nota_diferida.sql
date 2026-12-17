-- Item 6: "visitar más tarde" + completar = UNA sola visita con las dos notas.
--
-- Al diferir queda una fila de `visitas` (visitado=false, motivo visitar_mas_tarde)
-- con su observación ("vuelvo 16:30, cliente pidió presupuesto"). Al volver y
-- completar, el upsert ON CONFLICT (parada_id) pisaba esa observación con la nueva
-- y la nota del diferido se perdía. Ahora, SOLO en la transición diferida->visitada,
-- las dos notas se unen en la misma fila.
--
-- Única diferencia con la versión previa: la línea `observacion = ...` del
-- ON CONFLICT DO UPDATE (antes `= excluded.observacion`).
create or replace function public.registrar_visita(
  p_parada_id uuid,
  p_visitado boolean,
  p_vendio boolean default false,
  p_cobro boolean default false,
  p_retiro_afilado boolean default false,
  p_entrego boolean default false,
  p_sin_pedido boolean default false,
  p_otras boolean default false,
  p_otras_detalle text default null,
  p_motivo motivo_no_visita default null,
  p_contacto text default null,
  p_observacion text default ''::text,
  p_observacion_origen origen_observacion default 'texto'::origen_observacion,
  p_audio_url text default null,
  p_lat double precision default null,
  p_lng double precision default null,
  p_precision_m real default null,
  p_volver_a_las timestamp with time zone default null,
  p_cotizo boolean default false
)
returns visitas
language plpgsql
set search_path to 'public', 'extensions', 'pg_temp'
as $function$
declare
  parada        public.paradas;
  jornada       public.roles_visita;
  registro      public.visitas;
  desvio        integer;
  vuelve        boolean;
  v_correccion  boolean;
begin
  select * into parada from public.paradas where id = p_parada_id;
  if parada.id is null then
    raise exception 'No existe la parada %', p_parada_id using errcode = 'P0002';
  end if;

  v_correccion := (parada.estado = 'visitada'::public.estado_parada);

  select * into jornada from public.roles_visita where id = parada.rol_visita_id;

  if not interno.observacion_valida(p_observacion) then
    raise exception 'La observacion es obligatoria: escribi al menos una frase describiendo que paso en la visita.'
      using errcode = '23514';
  end if;

  if p_visitado and p_otras and (p_otras_detalle is null or btrim(p_otras_detalle) = '') then
    raise exception 'Marcaste "Otras": conta que paso en el campo de al lado.'
      using errcode = '23514';
  end if;

  vuelve := (p_visitado is false and p_motivo = 'visitar_mas_tarde');

  if vuelve and p_volver_a_las is null then
    raise exception 'Decinos a que hora volves.' using errcode = '23514';
  end if;

  if p_lat is not null then
    select round(extensions.st_distance(
             d.ubicacion,
             extensions.st_setsrid(extensions.st_makepoint(p_lng, p_lat), 4326)::extensions.geography
           ))::int
      into desvio
      from public.direcciones d
     where d.id = parada.direccion_id;
  end if;

  insert into public.visitas (
    parada_id, rol_visita_id, vendedor_id, cliente_id,
    visitado, vendio, cobro, retiro_afilado, entrego, sin_pedido, otras, otras_detalle, cotizo,
    motivo_no_visita, contacto_nombre,
    observacion, observacion_origen, observacion_audio_url,
    lat, lng, precision_m, desvio_m
  ) values (
    p_parada_id, parada.rol_visita_id, jornada.vendedor_id, parada.cliente_id,
    p_visitado,
    p_visitado and p_vendio,
    p_visitado and p_cobro,
    p_visitado and p_retiro_afilado,
    p_visitado and p_entrego,
    p_visitado and p_sin_pedido,
    p_visitado and p_otras,
    case when p_visitado and p_otras then nullif(btrim(p_otras_detalle), '') else null end,
    p_visitado and p_cotizo,
    case when p_visitado then null else p_motivo end,
    nullif(trim(p_contacto), ''),
    trim(p_observacion), p_observacion_origen, p_audio_url,
    p_lat, p_lng, p_precision_m, desvio
  )
  on conflict (parada_id) do update set
    visitado = excluded.visitado,
    vendio = excluded.vendio, cobro = excluded.cobro,
    retiro_afilado = excluded.retiro_afilado, entrego = excluded.entrego,
    sin_pedido = excluded.sin_pedido, otras = excluded.otras,
    otras_detalle = excluded.otras_detalle,
    cotizo = excluded.cotizo,
    motivo_no_visita = excluded.motivo_no_visita,
    contacto_nombre = excluded.contacto_nombre,
    -- Item 6: diferida -> visitada une las dos notas (la del diferido + la de la
    -- visita real) en una sola fila. En cualquier otro caso (corrección, nuevo
    -- diferido) la observación se reemplaza como siempre.
    observacion = case
      when public.visitas.visitado = false
       and public.visitas.motivo_no_visita = 'visitar_mas_tarde'::public.motivo_no_visita
       and btrim(coalesce(public.visitas.observacion, '')) <> ''
       and excluded.visitado = true
       and btrim(coalesce(public.visitas.observacion, '')) is distinct from btrim(coalesce(excluded.observacion, ''))
      then public.visitas.observacion || E'\n— Al volver: ' || excluded.observacion
      else excluded.observacion
    end,
    observacion_origen = excluded.observacion_origen,
    observacion_audio_url = excluded.observacion_audio_url,
    lat = case when v_correccion then public.visitas.lat else excluded.lat end,
    lng = case when v_correccion then public.visitas.lng else excluded.lng end,
    precision_m = case when v_correccion then public.visitas.precision_m else excluded.precision_m end,
    desvio_m = case when v_correccion then public.visitas.desvio_m else excluded.desvio_m end,
    actualizado_en = now()
  returning * into registro;

  if vuelve then
    update public.paradas
       set estado        = 'pendiente'::public.estado_parada,
           hora_estimada = p_volver_a_las,
           salida_en     = now()
     where id = p_parada_id;
  else
    update public.paradas
       set estado     = (case when p_visitado then 'visitada' else 'no_visitada' end)::public.estado_parada,
           llegada_en = coalesce(llegada_en, now()),
           salida_en  = case when v_correccion then salida_en else now() end
     where id = p_parada_id;
  end if;

  if not v_correccion then
    update public.paradas
       set estado = 'en_camino'
     where id = (
       select id from public.paradas
        where rol_visita_id = parada.rol_visita_id
          and estado = 'pendiente'
          and (not vuelve or id <> p_parada_id)
          and (hora_estimada is null or hora_estimada <= now())
        order by (hora_estimada is not null), orden
        limit 1
     )
       and not exists (
         select 1 from public.paradas
          where rol_visita_id = parada.rol_visita_id
            and estado = 'en_camino'
       );
  end if;

  return registro;
end;
$function$;
