-- Item 10: "Armar rol de visita a vendedor" — filtrar clientes por zona/nombre/codigo
-- y agregarlos en lote. Lectura por funciones DEFINER (RLS de clientes ya es barata,
-- pero centraliza la normalizacion de busqueda y la eleccion de direccion ruteable).

-- Zonas distintas (para el desplegable del filtro).
create or replace function public.zonas_de_clientes()
returns table (zona text)
language sql
stable
security definer
set search_path to 'public', 'pg_temp'
as $function$
  select distinct c.zona
  from public.clientes c
  where c.activo = true and c.zona is not null and btrim(c.zona) <> ''
  order by c.zona;
$function$;

-- Clientes ruteables (con direccion geocodificada) filtrados por zona y/o texto.
create or replace function public.clientes_para_rol(
  p_zona text default null,
  p_texto text default null,
  p_limite integer default 300)
returns table (
  cliente_id uuid,
  codigo text,
  razon_social text,
  zona text,
  direccion_id uuid,
  direccion text)
language sql
stable
security definer
set search_path to 'public', 'pg_temp'
as $function$
  select c.id, c.codigo, c.razon_social, c.zona, d.id, d.direccion_formateada
  from public.clientes c
  join lateral (
    select dd.id, dd.direccion_formateada
    from public.direcciones dd
    where dd.cliente_id = c.id and dd.lat is not null and dd.lng is not null
    order by dd.principal desc nulls last
    limit 1
  ) d on true
  where c.activo = true
    and (p_zona is null or btrim(p_zona) = '' or c.zona = p_zona)
    and (
      p_texto is null or btrim(p_texto) = ''
      or c.busqueda ilike '%' || interno.normalizar_busqueda(p_texto) || '%'
      or c.codigo ilike '%' || btrim(p_texto) || '%'
    )
  order by c.razon_social
  limit greatest(coalesce(p_limite, 300), 1);
$function$;

-- Alta en lote: reusa agregar_parada (gate cliente_operable, snapshots, orden).
-- INVOKER a proposito: corre con los permisos del que llama (la RLS paradas_admin
-- deja a la oficina sumar a cualquiera; auth.uid() queda como agregada_por).
create or replace function public.agregar_paradas_lote(
  p_rol_visita_id uuid,
  p_clientes jsonb)
returns integer
language plpgsql
set search_path to 'public', 'extensions', 'pg_temp'
as $function$
declare
  item        jsonb;
  v_cliente   uuid;
  v_direccion uuid;
  agregadas   integer := 0;
begin
  for item in
    select value from jsonb_array_elements(coalesce(p_clientes, '[]'::jsonb)) as t(value)
  loop
    v_direccion := nullif(item->>'direccion_id', '')::uuid;
    v_cliente   := nullif(item->>'cliente_id', '')::uuid;
    if v_direccion is null then
      continue;
    end if;
    perform public.agregar_parada(p_rol_visita_id, v_direccion, 'media'::prioridad_parada, v_cliente);
    agregadas := agregadas + 1;
  end loop;
  return agregadas;
end;
$function$;

-- Permisos: solo authenticated.
revoke all on function public.zonas_de_clientes() from public, anon;
grant execute on function public.zonas_de_clientes() to authenticated;

revoke all on function public.clientes_para_rol(text, text, integer) from public, anon;
grant execute on function public.clientes_para_rol(text, text, integer) to authenticated;

revoke all on function public.agregar_paradas_lote(uuid, jsonb) from public, anon;
grant execute on function public.agregar_paradas_lote(uuid, jsonb) to authenticated;
