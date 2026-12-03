-- =============================================================================
-- WoodTools · Recibos internos (control mensual del stock de los vendedores)
--
-- El pañol lleva un calendario de recibos internos que se revisan y renuevan
-- cada mes. Cada recibo tiene una fecha de cargado (hoy por defecto, editable) y
-- una fecha de finalización = cargado + 1 mes; si cae sábado o domingo se corre
-- al VIERNES anterior. El estado se calcula solo: pendiente → por vencer
-- (faltando 1 semana y 3 días = 10 días) → vencido; o cumplido cuando el pañol
-- lo marca. Faltando 1 semana (7 días) se manda un aviso push a los teléfonos
-- del pañol (misma vía que el monitor del dólar: extensions.http_post a Expo).
--
-- Escritura sólo por RPC (SECURITY DEFINER) con la guardia del pañol
-- (puede_gestionar_stock: admin / administracion / panol habilitado), igual que
-- el stock. La vista es security_invoker y no la ve anon.
-- =============================================================================

-- ── La próxima fecha de actualización ────────────────────────────────────────
-- cargado + 1 mes; si cae sábado (isodow 6) → viernes (−1), si cae domingo
-- (isodow 7) → viernes (−2). inmutable: depende sólo del argumento.
create or replace function public.recibo_proxima_fecha(p_desde date)
returns date language sql immutable
set search_path to 'public', 'pg_temp'
as $$
  select case extract(isodow from (p_desde + interval '1 month')::date)::int
    when 6 then (p_desde + interval '1 month')::date - 1
    when 7 then (p_desde + interval '1 month')::date - 2
    else (p_desde + interval '1 month')::date
  end;
$$;

comment on function public.recibo_proxima_fecha(date) is
  'Proxima fecha de actualizacion de un recibo interno: +1 mes, corrida al viernes si cae sabado o domingo.';

-- ── La tabla ─────────────────────────────────────────────────────────────────
create table if not exists public.recibos_internos (
  id                 uuid primary key default gen_random_uuid(),
  numero             text not null,                 -- N° de recibo interno (manual)
  vendedor           text not null,                 -- nombre elegido del desplegable
  fecha_cargado      date not null default (now() - interval '3 hours')::date,
  fecha_finalizacion date not null,                 -- +1 mes (finde→viernes), editable
  observaciones      text,
  cumplido           boolean not null default false,
  cumplido_en        timestamptz,
  cumplido_por       uuid references public.perfiles (id) on delete set null,
  avisado_en         timestamptz,                   -- cuando salio el push de "por vencer"
  creado_por         uuid references public.perfiles (id) on delete set null,
  creado_en          timestamptz not null default now(),
  actualizado_en     timestamptz not null default now()
);

comment on table public.recibos_internos is
  'Recibos internos del pañol (control mensual del stock de vendedores). Estado calculado en vista_recibos_internos. Escritura solo por RPC.';

alter table public.recibos_internos enable row level security;

-- Leer: los roles del panel (y admin). El vendedor de campo no lo necesita.
drop policy if exists recibos_internos_leer on public.recibos_internos;
create policy recibos_internos_leer on public.recibos_internos
  for select to authenticated
  using (
    interno.rol_actual() in ('admin', 'administracion', 'supervisor', 'panol')
    and interno.esta_habilitado()
  );

-- Escribir: NADIE directo. Todo pasa por los RPC (SECURITY DEFINER) de abajo,
-- igual que el stock: la autoridad es la guardia de la función, no una policy.

-- ── La vista con el estado calculado ─────────────────────────────────────────
-- security_invoker: hereda el RLS de la tabla. El día se toma en hora de
-- Argentina (UTC−3), como en fn_monitor_dolar.
create or replace view public.vista_recibos_internos with (security_invoker = true) as
  select
    r.id,
    r.numero,
    r.vendedor,
    r.fecha_cargado,
    r.fecha_finalizacion,
    r.observaciones,
    r.cumplido,
    r.cumplido_en,
    r.cumplido_por,
    r.avisado_en,
    r.creado_por,
    r.creado_en,
    r.actualizado_en,
    (r.fecha_finalizacion - (now() - interval '3 hours')::date) as dias_restantes,
    case
      when r.cumplido then 'cumplido'
      when r.fecha_finalizacion < (now() - interval '3 hours')::date then 'vencido'
      when (r.fecha_finalizacion - (now() - interval '3 hours')::date) <= 10 then 'por_vencer'
      else 'pendiente'
    end as estado
  from public.recibos_internos r;

comment on view public.vista_recibos_internos is
  'Recibos internos con dias_restantes y estado (pendiente/por_vencer/vencido/cumplido). security_invoker: hereda el RLS de la tabla.';

revoke all on public.vista_recibos_internos from anon;

-- ── Crear ────────────────────────────────────────────────────────────────────
create or replace function public.crear_recibo_interno(
  p_numero             text,
  p_vendedor           text,
  p_fecha_cargado      date default null,
  p_fecha_finalizacion date default null,
  p_observaciones      text default null
) returns public.recibos_internos
language plpgsql security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_cargado date;
  v_fin     date;
  fila      public.recibos_internos;
begin
  if not interno.puede_gestionar_stock() then
    raise exception 'No tenes permiso para cargar recibos internos' using errcode = '42501';
  end if;
  if coalesce(btrim(p_numero), '') = '' then
    raise exception 'Falta el numero de recibo interno' using errcode = '23514';
  end if;
  if coalesce(btrim(p_vendedor), '') = '' then
    raise exception 'Falta el vendedor' using errcode = '23514';
  end if;

  v_cargado := coalesce(p_fecha_cargado, (now() - interval '3 hours')::date);
  v_fin := coalesce(p_fecha_finalizacion, public.recibo_proxima_fecha(v_cargado));

  insert into public.recibos_internos
    (numero, vendedor, fecha_cargado, fecha_finalizacion, observaciones, creado_por)
  values
    (btrim(p_numero), btrim(p_vendedor), v_cargado, v_fin,
     nullif(btrim(p_observaciones), ''), auth.uid())
  returning * into fila;

  insert into public.auditoria (actor_id, accion, entidad, entidad_id, datos)
  values (auth.uid(), 'recibo.creado', 'recibos_internos', fila.id::text,
          jsonb_build_object('numero', fila.numero, 'vendedor', fila.vendedor,
                             'fecha_finalizacion', fila.fecha_finalizacion));

  return fila;
end;
$$;

comment on function public.crear_recibo_interno(text, text, date, date, text) is
  'Crea un recibo interno (guardia del pañol). Cargado = hoy si no viene; finalizacion = +1 mes (finde→viernes) si no viene.';
revoke all on function public.crear_recibo_interno(text, text, date, date, text) from public, anon;
grant execute on function public.crear_recibo_interno(text, text, date, date, text) to authenticated;

-- ── Editar (a mano) ──────────────────────────────────────────────────────────
create or replace function public.actualizar_recibo_interno(
  p_id                 uuid,
  p_numero             text,
  p_vendedor           text,
  p_fecha_cargado      date,
  p_fecha_finalizacion date,
  p_observaciones      text default null
) returns public.recibos_internos
language plpgsql security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  fila public.recibos_internos;
begin
  if not interno.puede_gestionar_stock() then
    raise exception 'No tenes permiso para editar recibos internos' using errcode = '42501';
  end if;
  if coalesce(btrim(p_numero), '') = '' then
    raise exception 'Falta el numero de recibo interno' using errcode = '23514';
  end if;
  if coalesce(btrim(p_vendedor), '') = '' then
    raise exception 'Falta el vendedor' using errcode = '23514';
  end if;
  if p_fecha_cargado is null or p_fecha_finalizacion is null then
    raise exception 'Faltan las fechas del recibo' using errcode = '23514';
  end if;

  update public.recibos_internos
     set numero = btrim(p_numero),
         vendedor = btrim(p_vendedor),
         fecha_cargado = p_fecha_cargado,
         fecha_finalizacion = p_fecha_finalizacion,
         observaciones = nullif(btrim(p_observaciones), ''),
         actualizado_en = now()
   where id = p_id
  returning * into fila;
  if not found then
    raise exception 'No existe ese recibo interno' using errcode = 'P0002';
  end if;

  insert into public.auditoria (actor_id, accion, entidad, entidad_id, datos)
  values (auth.uid(), 'recibo.editado', 'recibos_internos', fila.id::text,
          jsonb_build_object('numero', fila.numero, 'vendedor', fila.vendedor,
                             'fecha_finalizacion', fila.fecha_finalizacion));

  return fila;
end;
$$;

comment on function public.actualizar_recibo_interno(uuid, text, text, date, date, text) is
  'Edita a mano un recibo interno (guardia del pañol).';
revoke all on function public.actualizar_recibo_interno(uuid, text, text, date, date, text) from public, anon;
grant execute on function public.actualizar_recibo_interno(uuid, text, text, date, date, text) to authenticated;

-- ── Marcar cumplido / reabrir (la "macro" de cumplido) ────────────────────────
create or replace function public.marcar_recibo_cumplido(
  p_id       uuid,
  p_cumplido boolean default true
) returns public.recibos_internos
language plpgsql security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  fila   public.recibos_internos;
  v_cump boolean := coalesce(p_cumplido, true);
begin
  if not interno.puede_gestionar_stock() then
    raise exception 'No tenes permiso para cambiar recibos internos' using errcode = '42501';
  end if;

  update public.recibos_internos
     set cumplido = v_cump,
         cumplido_en = case when v_cump then now() else null end,
         cumplido_por = case when v_cump then auth.uid() else null end,
         actualizado_en = now()
   where id = p_id
  returning * into fila;
  if not found then
    raise exception 'No existe ese recibo interno' using errcode = 'P0002';
  end if;

  insert into public.auditoria (actor_id, accion, entidad, entidad_id, datos)
  values (auth.uid(),
          case when v_cump then 'recibo.cumplido' else 'recibo.reabierto' end,
          'recibos_internos', fila.id::text, '{}'::jsonb);

  return fila;
end;
$$;

comment on function public.marcar_recibo_cumplido(uuid, boolean) is
  'Marca un recibo interno como cumplido (pasa a "Recibos completados") o lo reabre. Guardia del pañol.';
revoke all on function public.marcar_recibo_cumplido(uuid, boolean) from public, anon;
grant execute on function public.marcar_recibo_cumplido(uuid, boolean) to authenticated;

-- ── El aviso push "por vencer" (7 días) ───────────────────────────────────────
-- Corre todos los días (09:00 ART). Busca los recibos no cumplidos, sin avisar,
-- a los que les faltan 7 días o menos (entraron en la semana de vencer), y manda
-- UN push a los teléfonos del pañol por Expo (igual que fn_monitor_dolar). Marca
-- avisado_en para no repetir.
create or replace function public.fn_avisar_recibos()
returns jsonb language plpgsql security definer
set search_path to 'public', 'extensions'
as $$
declare
  v_hoy      date := (now() - interval '3 hours')::date;
  v_ids      uuid[];
  v_n        int;
  v_titulo   text;
  v_cuerpo   text;
  v_tokens   text[];
  v_mensajes text;
  v_push     extensions.http_response;
  v_push_res jsonb := null;
begin
  select array_agg(id) into v_ids
  from public.recibos_internos
  where not cumplido
    and avisado_en is null
    and (fecha_finalizacion - v_hoy) <= 7;

  if v_ids is null or array_length(v_ids, 1) = 0 then
    return jsonb_build_object('ok', true, 'avisados', 0);
  end if;
  v_n := array_length(v_ids, 1);

  v_titulo := E'\U0001F4CB' || ' Recibos internos por vencer';
  if v_n = 1 then
    select 'El recibo N° ' || numero || ' (' || vendedor || ') vence el '
           || to_char(fecha_finalizacion, 'DD/MM')
           || case when fecha_finalizacion < v_hoy then ' — ya vencido.' else '.' end
      into v_cuerpo
    from public.recibos_internos where id = v_ids[1];
  else
    v_cuerpo := 'Hay ' || v_n || ' recibos internos por vencer esta semana. Revisalos en el panel.';
  end if;

  select array_agg(distinct d.push_token) into v_tokens
  from public.dispositivos d
  join public.perfiles p on p.id = d.perfil_id
  where p.rol = 'panol' and p.estado = 'aprobado'
    and d.autorizado and d.push_token is not null;

  if v_tokens is not null and array_length(v_tokens, 1) > 0 then
    select jsonb_agg(jsonb_build_object(
      'to', t, 'sound', 'default', 'title', v_titulo, 'body', v_cuerpo,
      'channelId', 'recorrido', 'priority', 'high',
      'data', jsonb_build_object('tipo', 'recibo')
    ))::text into v_mensajes
    from unnest(v_tokens) as t;
    select * into v_push from extensions.http_post(
      'https://exp.host/--/api/v2/push/send', v_mensajes, 'application/json');
    v_push_res := jsonb_build_object('status', v_push.status, 'tokens', array_length(v_tokens, 1));
  else
    v_push_res := jsonb_build_object('status', null, 'tokens', 0, 'motivo', 'sin pañol con push_token');
  end if;

  update public.recibos_internos set avisado_en = now() where id = any(v_ids);

  return jsonb_build_object('ok', true, 'avisados', v_n, 'push', v_push_res);
end;
$$;

comment on function public.fn_avisar_recibos() is
  'Aviso push a los telefonos del pañol por recibos internos que entran en la semana de vencer (<=7 dias). Marca avisado_en. Lo corre pg_cron a diario.';

-- Programar el aviso diario (09:00 ART = 12:00 UTC). Reprogramable sin romper.
do $$
begin
  if exists (select 1 from cron.job where jobname = 'avisar-recibos') then
    perform cron.unschedule('avisar-recibos');
  end if;
  perform cron.schedule('avisar-recibos', '0 12 * * *', 'select public.fn_avisar_recibos()');
end
$$;

-- ── La sección del panel (configurable por rol). Arranca para el pañol; admin
-- ve todo. El administrador puede sumar otros roles desde Permisos. ───────────
insert into public.funciones (clave, etiqueta, descripcion, orden, roles_habilitados, ambito) values
  ('panel_recibos_internos', 'Recibos internos',
   'Calendario de recibos internos del pañol, con aviso de vencimiento',
   136, array['panol']::public.rol_usuario[], 'panel')
on conflict (clave) do nothing;
