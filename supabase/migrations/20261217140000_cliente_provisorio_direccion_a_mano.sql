-- Item 2: la direccion de entrega se puede ESCRIBIR A MANO en el celular.
--
-- El modelo guarda la direccion geocodificada en `direcciones` (lat/lng NOT NULL)
-- y el texto de la direccion del cliente en `clientes.direccion`. Una parada SIN
-- UBICAR (direccion_id null) saca su `direccion_snapshot` justamente de
-- `clientes.direccion` (ver agregar_parada). Hasta ahora `crear_cliente_provisorio`
-- tiraba el texto cuando no habia coordenadas: no guardaba `clientes.direccion`,
-- asi que el domicilio escrito a mano se perdia.
--
-- Cambios, retrocompatibles:
--   1) Guarda SIEMPRE la direccion escrita (y la localidad) en `clientes.direccion`
--      / `clientes.localidad`. Con coordenadas ademas crea la fila geocodificada.
--   2) Al sumarlo al recorrido sin coordenadas ya no corta: entra SIN UBICAR
--      (agregar_parada con direccion_id null arma el snapshot desde clientes.direccion).
create or replace function public.crear_cliente_provisorio(
  p_razon_social text,
  p_documento text default null,
  p_direccion_formateada text default null,
  p_codigo_postal text default null,
  p_lat double precision default null,
  p_lng double precision default null,
  p_telefonos text default null,
  p_email text default null,
  p_nombre_fantasia text default null,
  p_google_place_id text default null,
  p_localidad text default null,
  p_provincia text default null,
  p_contacto text default null,
  p_condicion_iva text default null,
  p_direccion_fiscal text default null,
  p_rol_visita_id uuid default null,
  p_prioridad prioridad_parada default null
)
returns clientes
language plpgsql
set search_path to 'public', 'pg_temp'
as $function$
declare
  nuevo     public.clientes;
  dir       public.direcciones;
  doc       text;
  solo_num  text;
  es_cuit   boolean;
begin
  if length(trim(coalesce(p_razon_social, ''))) < 3 then
    raise exception 'Escribi el nombre y apellido o la razon social del cliente.'
      using errcode = '23514';
  end if;

  doc      := nullif(trim(coalesce(p_documento, '')), '');
  solo_num := regexp_replace(coalesce(doc, ''), '[^0-9]', '', 'g');
  es_cuit  := length(solo_num) = 11;

  if doc is not null and not es_cuit and length(solo_num) not in (7, 8) then
    raise exception 'Un DNI tiene 7 u 8 digitos y un CUIT 11. Revisa el documento.'
      using errcode = '23514';
  end if;

  if p_condicion_iva is not null and p_condicion_iva not in
       ('responsable_inscripto', 'monotributo', 'exento', 'consumidor_final') then
    raise exception 'Condicion frente al IVA invalida.' using errcode = '23514';
  end if;

  insert into public.clientes (
    codigo, razon_social, nombre_fantasia, cuit, documento, telefono, email,
    contacto_nombre, condicion_iva, direccion_fiscal, direccion, localidad,
    vendedor_id, creado_por, provisorio, activo
  )
  values (
    'P-' || lpad(nextval('public.clientes_codigo_provisorio_seq')::text, 6, '0'),
    trim(p_razon_social),
    nullif(trim(coalesce(p_nombre_fantasia, '')), ''),
    case when es_cuit then doc else null end,
    case when es_cuit then null else doc end,
    nullif(trim(coalesce(p_telefonos, '')), ''),
    nullif(trim(coalesce(p_email, '')), ''),
    nullif(trim(coalesce(p_contacto, '')), ''),
    p_condicion_iva,
    nullif(trim(coalesce(p_direccion_fiscal, '')), ''),
    -- NUEVO: la direccion de ENTREGA como texto. Es el domicilio escrito (a mano
    -- o el que devolvio Google); con coordenadas ademas se geocodifica abajo.
    nullif(trim(coalesce(p_direccion_formateada, '')), ''),
    nullif(trim(coalesce(p_localidad, '')), ''),
    auth.uid(), auth.uid(), true, true
  )
  returning * into nuevo;

  if coalesce(trim(p_direccion_formateada), '') <> '' and p_lat is not null then
    insert into public.direcciones (
      cliente_id, direccion_formateada, codigo_postal, localidad, provincia,
      lat, lng, google_place_id, verificada, principal, etiqueta
    )
    values (
      nuevo.id, trim(p_direccion_formateada),
      nullif(trim(coalesce(p_codigo_postal, '')), ''),
      p_localidad, p_provincia, p_lat, p_lng, p_google_place_id,
      p_google_place_id is not null, true, 'Principal'
    )
    returning * into dir;
  end if;

  if p_rol_visita_id is not null then
    -- Con coordenadas entra por su direccion geocodificada; sin ellas entra SIN
    -- UBICAR (direccion_id null) y agregar_parada arma el snapshot desde
    -- clientes.direccion, que recien guardamos. Si no hay NI direccion escrita el
    -- snapshot queda vacio, pero igual entra al recorrido para ubicarlo al llegar.
    perform public.agregar_parada(
      p_rol_visita_id, dir.id, coalesce(p_prioridad, 'baja'::prioridad_parada), nuevo.id
    );
  end if;

  return nuevo;
end;
$function$;
