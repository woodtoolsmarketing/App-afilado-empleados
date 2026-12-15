-- BLINDAJE de crear_notas_pedido contra el incidente de "comprobantes".
--
-- Antes la función insertaba con `insert ... select (n).*`, que escribe TODAS las
-- columnas explícitas (NULL incluido) para las que el payload no trae. Eso obliga
-- a coalescear a mano cada columna NOT NULL nueva; si alguien agrega una y se
-- olvida (como pasó con "comprobantes"), se rompe la creación de notas en toda la
-- flota — y si justo no hay quién lo arregle, nadie puede cargar pedidos.
--
-- Ahora insertamos SÓLO las columnas con valor (jsonb_strip_nulls): las ausentes
-- toman el DEFAULT de la tabla, así una columna NOT NULL DEFAULT nueva nunca más
-- puede romper la creación aunque el payload no la mande. Las claves salen del
-- rowtype (no del payload), por eso quote_ident es seguro. Validado: el round-trip
-- to_jsonb -> jsonb_populate_record preserva tipos (text[], timestamptz, bigint,
-- enum, jsonb) y el trigger de stock sigue fijando stock_movido. Probado en vivo
-- (dos notas, la 2ª aborta por cliente no operable -> rollback atómico, 0 filas).
-- El resto de la función queda intacto.

CREATE OR REPLACE FUNCTION public.crear_notas_pedido(p_notas jsonb)
 RETURNS TABLE(orden_nota integer, nota_id uuid, nota_numero bigint, nota_estado text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  vendedor  uuid := auth.uid();
  a_numerar int;
  siguiente bigint;
  elem      jsonb;
  it        jsonb;
  n         public.notas_pedido;
  renglon   public.notas_pedido_items;
  i         int := 0;
  j         int;
  ids       uuid[] := '{}';
  _json     jsonb;
  _cols     text;
begin
  if vendedor is null then
    raise exception 'No hay sesion' using errcode = '42501';
  end if;
  if not interno.esta_habilitado() then
    raise exception 'Tu usuario todavia no esta habilitado' using errcode = '42501';
  end if;
  if p_notas is null
     or jsonb_typeof(p_notas) <> 'array'
     or jsonb_array_length(p_notas) = 0 then
    raise exception 'No hay notas para crear' using errcode = '22023';
  end if;

  select count(*) into a_numerar
    from jsonb_array_elements(p_notas) e
   where coalesce(e -> 'nota' ->> 'estado', 'pendiente') <> 'pendiente_cliente';

  if a_numerar > 0 then
    siguiente := interno.tomar_numeros(a_numerar);
  end if;

  for elem in select value from jsonb_array_elements(p_notas)
  loop
    i := i + 1;

    n := jsonb_populate_record(null::public.notas_pedido, elem -> 'nota');

    if not interno.cliente_operable(n.cliente_id) then
      raise exception 'No se puede hacer una nota a un cliente no habilitado (%). Avisá a la oficina.',
        coalesce(n.cliente_codigo, n.cliente_nombre, n.cliente_id::text)
        using errcode = '42501';
    end if;

    n.id          := extensions.gen_random_uuid();
    n.vendedor_id := vendedor;
    n.estado      := coalesce(n.estado, 'pendiente');
    n.variante    := coalesce(n.variante, 'produccion');

    n.datos_cliente_origen           := coalesce(n.datos_cliente_origen, 'texto');
    n.descripcion_herramienta_origen := coalesce(n.descripcion_herramienta_origen, 'texto');
    n.observaciones                  := coalesce(n.observaciones, '{}');
    n.servicios                      := coalesce(n.servicios, '{}');

    n.creado_en      := clock_timestamp();
    n.actualizado_en := n.creado_en;

    if n.estado = 'pendiente_cliente' then
      n.numero := null;
    else
      n.numero  := siguiente;
      siguiente := siguiente + 1;
    end if;

    -- Insertar SÓLO las columnas con valor: las ausentes toman el DEFAULT de la
    -- tabla (no un NULL explícito). Claves del rowtype -> quote_ident seguro.
    _json := jsonb_strip_nulls(to_jsonb(n));
    select string_agg(quote_ident(k), ', ') into _cols
      from jsonb_object_keys(_json) k;
    execute format(
      'insert into public.notas_pedido (%s) select %s from jsonb_populate_record(null::public.notas_pedido, $1)',
      _cols, _cols
    ) using _json;

    ids := ids || n.id;

    j := 0;
    for it in select value from jsonb_array_elements(coalesce(elem -> 'items', '[]'::jsonb))
    loop
      j := j + 1;
      renglon := jsonb_populate_record(null::public.notas_pedido_items, it);
      renglon.id              := extensions.gen_random_uuid();
      renglon.nota_id         := n.id;
      renglon.orden           := coalesce(renglon.orden, j);
      renglon.cantidad        := coalesce(renglon.cantidad, 1);
      renglon.moneda          := coalesce(renglon.moneda, 'ARS');
      renglon.codigos_computo := coalesce(renglon.codigos_computo, '{}');
      renglon.promocion       := coalesce(renglon.promocion, false);
      renglon.dientes_rotos   := coalesce(renglon.dientes_rotos, false);
      renglon.detalle         := coalesce(renglon.detalle, '{}'::jsonb);
      renglon.creado_en       := clock_timestamp();

      -- Mismo criterio que arriba para el renglón.
      _json := jsonb_strip_nulls(to_jsonb(renglon));
      select string_agg(quote_ident(k), ', ') into _cols
        from jsonb_object_keys(_json) k;
      execute format(
        'insert into public.notas_pedido_items (%s) select %s from jsonb_populate_record(null::public.notas_pedido_items, $1)',
        _cols, _cols
      ) using _json;
    end loop;

    if j = 0 then
      raise exception 'La nota % quedo sin renglones', i using errcode = '22023';
    end if;

    orden_nota  := i;
    nota_id     := n.id;
    nota_numero := n.numero;
    nota_estado := n.estado::text;
    return next;
  end loop;

  if a_numerar > 1 then
    update public.notas_pedido destino
       set observaciones = destino.observaciones || array[
             'Va con nota de pedido ' || (
               select string_agg(
                        interno.numero_de_nota_impreso(otras.numero, otras.vendedor_numero),
                        ', ' order by otras.numero)
                 from public.notas_pedido otras
                where otras.id = any(ids)
                  and otras.numero is not null
                  and otras.id <> destino.id
             )
           ]
     where destino.id = any(ids)
       and destino.numero is not null;
  end if;
end;
$function$;
