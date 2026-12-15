-- Mismo blindaje que crear_notas_pedido (ver 20261215173000), para los DOS editores
-- de nota. El UPDATE de la nota ya es seguro (lista de columnas explícita: una
-- columna nueva no se toca). El único punto expuesto es el RE-INSERT de renglones
-- tras el DELETE: `insert into notas_pedido_items select (renglon).*` escribe NULL
-- explícito para lo que el payload no trae y saltea el DEFAULT. Se cambia por
-- insertar SÓLO las columnas con valor (jsonb_strip_nulls + lista dinámica), así
-- una columna NOT NULL DEFAULT nueva no rompe la edición. Resto intacto. Probado
-- en vivo (edición no-op con rollback atómico). Ver [[not-null-rompe-jsonb-populate-record]].
--
-- NOTA: restaurar_backup también tiene el patrón (jsonb_populate_recordset + select *)
-- pero NO se blinda: es admin-only, se usa rarísimo, y sólo falla al restaurar un
-- backup viejo (sin la columna nueva) en un esquema nuevo — error ruidoso y
-- recuperable de una operación manual, no una caída silenciosa de la flota.
-- Reescribir recuperación-ante-desastre es más riesgoso que el bug angosto.

CREATE OR REPLACE FUNCTION public.actualizar_nota_pedido(p_nota_id uuid, p_nota jsonb, p_items jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  estado_actual  public.estado_nota_pedido;
  impresa_actual timestamptz;
  filas          integer;
  it             jsonb;
  renglon        public.notas_pedido_items;
  j              integer := 0;
  _json          jsonb;
  _cols          text;
begin
  if p_items is null
     or jsonb_typeof(p_items) <> 'array'
     or jsonb_array_length(p_items) = 0 then
    raise exception 'La nota no puede quedar sin renglones' using errcode = '22023';
  end if;

  select n.estado, n.impresa_en
    into estado_actual, impresa_actual
    from public.notas_pedido n
   where n.id = p_nota_id;

  if estado_actual is null then
    raise exception 'Esa nota no existe o no la podés ver' using errcode = '42501';
  end if;

  if impresa_actual is not null then
    raise exception 'La nota ya se imprimio: no se puede corregir. Anulala y carga una nueva.'
      using errcode = '42501';
  end if;

  if estado_actual not in ('pendiente', 'pendiente_cliente') then
    raise exception 'La nota ya no se puede corregir: esta %.', estado_actual
      using errcode = '42501';
  end if;

  update public.notas_pedido n set
    cliente_id                     = nullif(p_nota ->> 'cliente_id', '')::uuid,
    cliente_codigo                 = nullif(p_nota ->> 'cliente_codigo', ''),
    cliente_nombre                 = coalesce(nullif(p_nota ->> 'cliente_nombre', ''), n.cliente_nombre),
    cliente_cuit                   = nullif(p_nota ->> 'cliente_cuit', ''),
    direccion_id                   = nullif(p_nota ->> 'direccion_id', '')::uuid,
    zona                           = nullif(p_nota ->> 'zona', ''),
    datos_cliente                  = nullif(p_nota ->> 'datos_cliente', ''),
    datos_cliente_origen           = coalesce(
                                       nullif(p_nota ->> 'datos_cliente_origen', '')::origen_observacion,
                                       n.datos_cliente_origen),
    descripcion_herramienta        = nullif(p_nota ->> 'descripcion_herramienta', ''),
    descripcion_herramienta_origen = coalesce(
                                       nullif(p_nota ->> 'descripcion_herramienta_origen', '')::origen_observacion,
                                       n.descripcion_herramienta_origen),
    vendedor_numero                = nullif(p_nota ->> 'vendedor_numero', ''),
    servicios                      = coalesce(
                                       (select array_agg(x::tipo_servicio)
                                          from jsonb_array_elements_text(p_nota -> 'servicios') x),
                                       n.servicios),
    tipo_nota                      = nullif(p_nota ->> 'tipo_nota', '')::tipo_nota_pedido,
    fecha_entrega                  = nullif(p_nota ->> 'fecha_entrega', '')::date,
    tipo_cambio                    = nullif(p_nota ->> 'tipo_cambio', '')::numeric,
    cotizacion_fecha               = nullif(p_nota ->> 'cotizacion_fecha', '')::date,
    total                          = nullif(p_nota ->> 'total', '')::numeric,
    observaciones                  = coalesce(
                                       (select array_agg(x)
                                          from jsonb_array_elements_text(p_nota -> 'observaciones') x),
                                       '{}'),
    condicion_venta                = nullif(p_nota ->> 'condicion_venta', '')::condicion_venta,
    condicion_venta_detalle        = nullif(p_nota ->> 'condicion_venta_detalle', ''),
    situacion_iva                  = nullif(p_nota ->> 'situacion_iva', ''),
    actualizado_en                 = now()
  where n.id = p_nota_id;

  get diagnostics filas = row_count;
  if filas = 0 then
    raise exception 'No pudimos guardar la corrección: esa nota no es tuya o ya no se puede editar.'
      using errcode = '42501';
  end if;

  delete from public.notas_pedido_items where nota_id = p_nota_id;

  for it in select value from jsonb_array_elements(p_items)
  loop
    j := j + 1;
    renglon                 := jsonb_populate_record(null::public.notas_pedido_items, it);
    renglon.id              := extensions.gen_random_uuid();
    renglon.nota_id         := p_nota_id;
    renglon.orden           := coalesce(renglon.orden, j);
    renglon.cantidad        := coalesce(renglon.cantidad, 1);
    renglon.moneda          := coalesce(renglon.moneda, 'ARS');
    renglon.codigos_computo := coalesce(renglon.codigos_computo, '{}');
    renglon.promocion       := coalesce(renglon.promocion, false);
    renglon.dientes_rotos   := coalesce(renglon.dientes_rotos, false);
    renglon.detalle         := coalesce(renglon.detalle, '{}'::jsonb);
    renglon.creado_en       := clock_timestamp();

    -- Insertar SÓLO las columnas con valor: las ausentes toman el DEFAULT (no NULL
    -- explícito). Así una columna NOT NULL DEFAULT nueva no rompe la edición.
    _json := jsonb_strip_nulls(to_jsonb(renglon));
    select string_agg(quote_ident(k), ', ') into _cols
      from jsonb_object_keys(_json) k;
    execute format(
      'insert into public.notas_pedido_items (%s) select %s from jsonb_populate_record(null::public.notas_pedido_items, $1)',
      _cols, _cols
    ) using _json;
  end loop;
end;
$function$;


CREATE OR REPLACE FUNCTION public.modificar_nota_pedido(p_nota_id uuid, p_nota jsonb, p_items jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  estado_actual public.estado_nota_pedido;
  filas         integer;
  it            jsonb;
  renglon       public.notas_pedido_items;
  j             integer := 0;
  _json         jsonb;
  _cols         text;
begin
  -- Sólo un administrador, igual que anular. Más adelante se abrirá; por ahora
  -- esto es la única diferencia que permite pasar por encima del papel.
  if not interno.es_admin() then
    raise exception 'Sólo un administrador puede modificar notas.' using errcode = '42501';
  end if;

  if p_items is null
     or jsonb_typeof(p_items) <> 'array'
     or jsonb_array_length(p_items) = 0 then
    raise exception 'La nota no puede quedar sin renglones' using errcode = '22023';
  end if;

  select n.estado
    into estado_actual
    from public.notas_pedido n
   where n.id = p_nota_id;

  if estado_actual is null then
    raise exception 'Esa nota no existe' using errcode = 'P0002';
  end if;

  -- SIN guardas de `impresa_en` ni de `estado`: un admin corrige la nota en
  -- cualquier estado. No se toca `estado` ni `impresa_en` —el editor avisa que
  -- la copia en papel queda distinta y que se puede reimprimir desde la cola—.
  update public.notas_pedido n set
    cliente_id                     = nullif(p_nota ->> 'cliente_id', '')::uuid,
    cliente_codigo                 = nullif(p_nota ->> 'cliente_codigo', ''),
    cliente_nombre                 = coalesce(nullif(p_nota ->> 'cliente_nombre', ''), n.cliente_nombre),
    cliente_cuit                   = nullif(p_nota ->> 'cliente_cuit', ''),
    direccion_id                   = nullif(p_nota ->> 'direccion_id', '')::uuid,
    zona                           = nullif(p_nota ->> 'zona', ''),
    datos_cliente                  = nullif(p_nota ->> 'datos_cliente', ''),
    datos_cliente_origen           = coalesce(
                                       nullif(p_nota ->> 'datos_cliente_origen', '')::origen_observacion,
                                       n.datos_cliente_origen),
    descripcion_herramienta        = nullif(p_nota ->> 'descripcion_herramienta', ''),
    descripcion_herramienta_origen = coalesce(
                                       nullif(p_nota ->> 'descripcion_herramienta_origen', '')::origen_observacion,
                                       n.descripcion_herramienta_origen),
    vendedor_numero                = nullif(p_nota ->> 'vendedor_numero', ''),
    servicios                      = coalesce(
                                       (select array_agg(x::tipo_servicio)
                                          from jsonb_array_elements_text(p_nota -> 'servicios') x),
                                       n.servicios),
    tipo_nota                      = nullif(p_nota ->> 'tipo_nota', '')::tipo_nota_pedido,
    fecha_entrega                  = nullif(p_nota ->> 'fecha_entrega', '')::date,
    tipo_cambio                    = nullif(p_nota ->> 'tipo_cambio', '')::numeric,
    cotizacion_fecha               = nullif(p_nota ->> 'cotizacion_fecha', '')::date,
    total                          = nullif(p_nota ->> 'total', '')::numeric,
    observaciones                  = coalesce(
                                       (select array_agg(x)
                                          from jsonb_array_elements_text(p_nota -> 'observaciones') x),
                                       '{}'),
    condicion_venta                = nullif(p_nota ->> 'condicion_venta', '')::condicion_venta,
    condicion_venta_detalle        = nullif(p_nota ->> 'condicion_venta_detalle', ''),
    actualizado_en                 = now()
  where n.id = p_nota_id;

  get diagnostics filas = row_count;
  if filas = 0 then
    raise exception 'No pudimos guardar los cambios de esa nota.' using errcode = '42501';
  end if;

  delete from public.notas_pedido_items where nota_id = p_nota_id;

  for it in select value from jsonb_array_elements(p_items)
  loop
    j := j + 1;
    renglon                 := jsonb_populate_record(null::public.notas_pedido_items, it);
    renglon.id              := extensions.gen_random_uuid();
    renglon.nota_id         := p_nota_id;
    renglon.orden           := coalesce(renglon.orden, j);
    renglon.cantidad        := coalesce(renglon.cantidad, 1);
    renglon.moneda          := coalesce(renglon.moneda, 'ARS');
    renglon.codigos_computo := coalesce(renglon.codigos_computo, '{}');
    renglon.promocion       := coalesce(renglon.promocion, false);
    renglon.dientes_rotos   := coalesce(renglon.dientes_rotos, false);
    renglon.detalle         := coalesce(renglon.detalle, '{}'::jsonb);
    renglon.creado_en       := clock_timestamp();

    -- Insertar SÓLO las columnas con valor: las ausentes toman el DEFAULT (no NULL
    -- explícito). Así una columna NOT NULL DEFAULT nueva no rompe la edición.
    _json := jsonb_strip_nulls(to_jsonb(renglon));
    select string_agg(quote_ident(k), ', ') into _cols
      from jsonb_object_keys(_json) k;
    execute format(
      'insert into public.notas_pedido_items (%s) select %s from jsonb_populate_record(null::public.notas_pedido_items, $1)',
      _cols, _cols
    ) using _json;
  end loop;
end;
$function$;
