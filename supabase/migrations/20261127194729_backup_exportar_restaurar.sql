-- #6 Backup (panel, admin): exportar/restaurar los datos operativos (notas +
-- renglones, roles hechos = roles_visita + paradas + visitas, cobranzas,
-- modificaciones de clientes) por rango de fechas. El restore corre con los
-- triggers APAGADOS (session_replication_role=replica) para NO re-numerar las
-- notas ni re-descontar stock, y ON CONFLICT DO NOTHING (no pisa lo que ya hay).

create or replace function public.exportar_backup(p_desde date, p_hasta date)
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare v jsonb;
begin
  if not interno.es_admin() then
    raise exception 'Sólo un administrador puede exportar el backup.' using errcode = '42501';
  end if;
  if p_desde is null or p_hasta is null or p_hasta < p_desde then
    raise exception 'Rango de fechas inválido.' using errcode = '22023';
  end if;

  select jsonb_build_object(
    'meta', jsonb_build_object('desde', p_desde, 'hasta', p_hasta, 'generado_en', now(), 'version', 1),
    'roles_visita', (select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) from public.roles_visita t
                      where t.creado_en::date between p_desde and p_hasta),
    'paradas', (select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) from public.paradas t
                 where t.rol_visita_id in (select id from public.roles_visita where creado_en::date between p_desde and p_hasta)),
    'visitas', (select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) from public.visitas t
                 where t.rol_visita_id in (select id from public.roles_visita where creado_en::date between p_desde and p_hasta)),
    'notas_pedido', (select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) from public.notas_pedido t
                      where t.creado_en::date between p_desde and p_hasta),
    'notas_pedido_items', (select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) from public.notas_pedido_items t
                            where t.nota_id in (select id from public.notas_pedido where creado_en::date between p_desde and p_hasta)),
    'cobranzas', (select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) from public.cobranzas t
                   where t.creado_en::date between p_desde and p_hasta),
    'clientes_modificaciones', (select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) from public.clientes_modificaciones t
                                 where t.modificado_en::date between p_desde and p_hasta)
  ) into v;
  return v;
end $function$;

create or replace function public.restaurar_backup(p_datos jsonb)
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare r jsonb := '{}'::jsonb; n int;
begin
  if not interno.es_admin() then
    raise exception 'Sólo un administrador puede restaurar.' using errcode = '42501';
  end if;

  -- Triggers y chequeos de FK apagados por la transacción: no re-numera notas,
  -- no re-descuenta stock, no pelea con el orden de FK (los datos vienen de un
  -- backup consistente). ON CONFLICT (id) DO NOTHING: nunca pisa lo que ya está.
  set local session_replication_role = replica;

  insert into public.roles_visita select * from jsonb_populate_recordset(null::public.roles_visita, coalesce(p_datos->'roles_visita', '[]'::jsonb)) on conflict (id) do nothing;
  get diagnostics n = row_count; r := r || jsonb_build_object('roles_visita', n);

  insert into public.paradas select * from jsonb_populate_recordset(null::public.paradas, coalesce(p_datos->'paradas', '[]'::jsonb)) on conflict (id) do nothing;
  get diagnostics n = row_count; r := r || jsonb_build_object('paradas', n);

  insert into public.visitas select * from jsonb_populate_recordset(null::public.visitas, coalesce(p_datos->'visitas', '[]'::jsonb)) on conflict (id) do nothing;
  get diagnostics n = row_count; r := r || jsonb_build_object('visitas', n);

  insert into public.notas_pedido select * from jsonb_populate_recordset(null::public.notas_pedido, coalesce(p_datos->'notas_pedido', '[]'::jsonb)) on conflict (id) do nothing;
  get diagnostics n = row_count; r := r || jsonb_build_object('notas_pedido', n);

  insert into public.notas_pedido_items select * from jsonb_populate_recordset(null::public.notas_pedido_items, coalesce(p_datos->'notas_pedido_items', '[]'::jsonb)) on conflict (id) do nothing;
  get diagnostics n = row_count; r := r || jsonb_build_object('notas_pedido_items', n);

  insert into public.cobranzas select * from jsonb_populate_recordset(null::public.cobranzas, coalesce(p_datos->'cobranzas', '[]'::jsonb)) on conflict (id) do nothing;
  get diagnostics n = row_count; r := r || jsonb_build_object('cobranzas', n);

  insert into public.clientes_modificaciones select * from jsonb_populate_recordset(null::public.clientes_modificaciones, coalesce(p_datos->'clientes_modificaciones', '[]'::jsonb)) on conflict (id) do nothing;
  get diagnostics n = row_count; r := r || jsonb_build_object('clientes_modificaciones', n);

  set local session_replication_role = default;
  return r;
end $function$;

revoke all on function public.exportar_backup(date, date) from anon, public;
revoke all on function public.restaurar_backup(jsonb) from anon, public;
grant execute on function public.exportar_backup(date, date) to authenticated;
grant execute on function public.restaurar_backup(jsonb) to authenticated;
