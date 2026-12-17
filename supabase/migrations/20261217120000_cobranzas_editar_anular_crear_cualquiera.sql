-- Item 12 + base de item 8: cobranzas editables/anulables por cualquiera (habilitado)
-- que pueda verlas, incluso impresas. El borrado es anulacion (soft-delete, queda registro).

-- 1) Marca de anulacion (soft-delete)
alter table public.cobranzas
  add column if not exists anulada_en timestamptz,
  add column if not exists anulada_por uuid;

comment on column public.cobranzas.anulada_en is 'Si no es null, la cobranza fue anulada (soft-delete): no cuenta en listados/totales/impresion.';
comment on column public.cobranzas.anulada_por is 'Usuario que anulo la cobranza (auditoria).';

-- 2) editar_cobranza: cualquiera habilitado que pueda verla la edita, incluso impresa.
create or replace function public.editar_cobranza(
  p_id uuid, p_tipo text, p_cheque numeric, p_efectivo numeric,
  p_retenciones numeric default null::numeric,
  p_comentarios text default null::text,
  p_moneda text default null::text)
returns public.cobranzas
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  actual        public.cobranzas;
  resultado     public.cobranzas;
  v_cheque      numeric := round(coalesce(p_cheque, 0), 2);
  v_efectivo    numeric := round(coalesce(p_efectivo, 0), 2);
  v_retenciones numeric;
  v_moneda      text;
begin
  select * into actual from public.cobranzas where id = p_id;
  if actual.id is null then
    raise exception 'No encontramos ese cobro.' using errcode = 'P0002';
  end if;

  v_retenciones := round(coalesce(p_retenciones, actual.retenciones, 0), 2);
  v_moneda := coalesce(nullif(btrim(coalesce(p_moneda, '')), ''), actual.moneda, 'ARS');

  -- Cualquiera habilitado que PUEDA VER el cobro lo edita (propio, o todos si tiene permiso).
  if not interno.esta_habilitado()
     or not (interno.puede_ver_todo() or actual.vendedor_id = auth.uid()) then
    raise exception 'No podes modificar este cobro.' using errcode = '42501';
  end if;

  if actual.anulada_en is not null then
    raise exception 'Esta cobranza esta anulada.' using errcode = '23514';
  end if;

  if p_tipo not in ('factura', 'presupuesto') then
    raise exception 'El comprobante tiene que ser factura o presupuesto.' using errcode = '23514';
  end if;

  if v_moneda not in ('ARS', 'USD') then
    raise exception 'La moneda tiene que ser ARS o USD.' using errcode = '23514';
  end if;

  if v_cheque < 0 or v_efectivo < 0 or v_retenciones < 0 then
    raise exception 'Los montos no pueden ser negativos.' using errcode = '23514';
  end if;

  if (v_cheque + v_efectivo + v_retenciones) <= 0 then
    raise exception 'Pone cuanto cobraste, en cheque, efectivo o retencion.' using errcode = '23514';
  end if;

  update public.cobranzas
     set tipo_comprobante = p_tipo,
         cheque           = v_cheque,
         efectivo         = v_efectivo,
         retenciones      = v_retenciones,
         total            = round(v_cheque + v_efectivo + v_retenciones, 2),
         moneda           = v_moneda,
         comentarios      = nullif(btrim(coalesce(p_comentarios, '')), ''),
         actualizado_en   = now()
   where id = p_id
  returning * into resultado;

  return resultado;
end;
$function$;

-- 3) anular_cobranza: soft-delete idempotente, mismo gate de visibilidad.
create or replace function public.anular_cobranza(p_id uuid)
returns public.cobranzas
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  actual    public.cobranzas;
  resultado public.cobranzas;
begin
  select * into actual from public.cobranzas where id = p_id;
  if actual.id is null then
    raise exception 'No encontramos ese cobro.' using errcode = 'P0002';
  end if;

  if not interno.esta_habilitado()
     or not (interno.puede_ver_todo() or actual.vendedor_id = auth.uid()) then
    raise exception 'No podes anular este cobro.' using errcode = '42501';
  end if;

  if actual.anulada_en is not null then
    return actual; -- ya anulada: idempotente
  end if;

  update public.cobranzas
     set anulada_en     = now(),
         anulada_por     = auth.uid(),
         actualizado_en  = now()
   where id = p_id
  returning * into resultado;

  return resultado;
end;
$function$;

-- 4) crear_cobranza: alta desde el panel (item 8). Solo quien ve todas las cobranzas.
create or replace function public.crear_cobranza(
  p_vendedor_id uuid,
  p_fecha date,
  p_cliente_nombre text,
  p_tipo text,
  p_cheque numeric,
  p_efectivo numeric,
  p_retenciones numeric default 0,
  p_comentarios text default null::text,
  p_moneda text default 'ARS',
  p_cliente_codigo text default null::text,
  p_cliente_id uuid default null::uuid,
  p_nota_id uuid default null::uuid)
returns public.cobranzas
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  resultado     public.cobranzas;
  v_cheque      numeric := round(coalesce(p_cheque, 0), 2);
  v_efectivo    numeric := round(coalesce(p_efectivo, 0), 2);
  v_retenciones numeric := round(coalesce(p_retenciones, 0), 2);
  v_moneda      text := coalesce(nullif(btrim(coalesce(p_moneda, '')), ''), 'ARS');
  v_nombre      text := nullif(btrim(coalesce(p_cliente_nombre, '')), '');
begin
  if not interno.esta_habilitado() or not interno.puede_ver_todo() then
    raise exception 'No tenes permiso para crear cobros.' using errcode = '42501';
  end if;

  if p_vendedor_id is null then
    raise exception 'Falta el vendedor.' using errcode = '23514';
  end if;
  if v_nombre is null then
    raise exception 'Falta el cliente.' using errcode = '23514';
  end if;
  if p_tipo not in ('factura', 'presupuesto') then
    raise exception 'El comprobante tiene que ser factura o presupuesto.' using errcode = '23514';
  end if;
  if v_moneda not in ('ARS', 'USD') then
    raise exception 'La moneda tiene que ser ARS o USD.' using errcode = '23514';
  end if;
  if v_cheque < 0 or v_efectivo < 0 or v_retenciones < 0 then
    raise exception 'Los montos no pueden ser negativos.' using errcode = '23514';
  end if;
  if (v_cheque + v_efectivo + v_retenciones) <= 0 then
    raise exception 'Pone cuanto cobraste, en cheque, efectivo o retencion.' using errcode = '23514';
  end if;

  insert into public.cobranzas (
    vendedor_id, fecha, cliente_nombre, cliente_codigo, cliente_id, nota_id,
    tipo_comprobante, cheque, efectivo, retenciones, total, moneda, comentarios)
  values (
    p_vendedor_id,
    coalesce(p_fecha, (now() at time zone 'America/Argentina/Buenos_Aires')::date),
    v_nombre,
    nullif(btrim(coalesce(p_cliente_codigo, '')), ''),
    p_cliente_id, p_nota_id,
    p_tipo, v_cheque, v_efectivo, v_retenciones,
    round(v_cheque + v_efectivo + v_retenciones, 2),
    v_moneda,
    nullif(btrim(coalesce(p_comentarios, '')), ''))
  returning * into resultado;

  return resultado;
end;
$function$;

-- 5) Permisos: solo authenticated (DEFINER sin anon/public)
revoke all on function public.editar_cobranza(uuid,text,numeric,numeric,numeric,text,text) from public, anon;
grant execute on function public.editar_cobranza(uuid,text,numeric,numeric,numeric,text,text) to authenticated;

revoke all on function public.anular_cobranza(uuid) from public, anon;
grant execute on function public.anular_cobranza(uuid) to authenticated;

revoke all on function public.crear_cobranza(uuid,date,text,text,numeric,numeric,numeric,text,text,text,uuid,uuid) from public, anon;
grant execute on function public.crear_cobranza(uuid,date,text,text,numeric,numeric,numeric,text,text,text,uuid,uuid) to authenticated;
