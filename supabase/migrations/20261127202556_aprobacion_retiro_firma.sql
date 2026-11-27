-- #2 Firma de Ariel: autorización del "se retira el día de hoy".
--
-- Enfoque ORTOGONAL al estado de la nota. El enum estado_nota_pedido
-- (pendiente/pendiente_cliente/impresa/entregada/anulada) lo usan muchos
-- switches, RLS y funciones; meterle un 'esperando_aprobacion' rompería todo
-- eso. En vez de eso, columnas nuevas que SOLO gatean la impresión:
--   aprobacion = null       → nota normal, fluye como siempre (la gran mayoría)
--   aprobacion = 'esperando'→ el vendedor tocó "Se retira hoy"; NO se imprime
--   aprobacion = 'aprobada' → Ariel la autorizó; se imprime CON su firma
--   aprobacion = 'rechazada'→ Ariel la rechazó; el vendedor la modifica o borra
-- El ciclo de vida (estado) no se toca: una nota en aprobación sigue 'pendiente'.

create type public.aprobacion_retiro as enum ('esperando', 'aprobada', 'rechazada');

alter table public.notas_pedido
  add column if not exists retira_hoy boolean not null default false,
  -- Agrupa las notas hermanas de un mismo pedido: el vendedor pide autorización
  -- una vez y Ariel aprueba/rechaza el conjunto de un saque.
  add column if not exists retiro_id uuid,
  add column if not exists aprobacion public.aprobacion_retiro,
  add column if not exists aprobacion_por uuid references public.perfiles(id),
  add column if not exists aprobacion_en timestamptz,
  add column if not exists aprobacion_motivo text;

create index if not exists notas_pedido_retiro_idx
  on public.notas_pedido(retiro_id) where retiro_id is not null;
create index if not exists notas_pedido_aprobacion_idx
  on public.notas_pedido(aprobacion) where aprobacion is not null;

-- Quién puede autorizar un retiro. Hoy: Ariel Sosa (#12). Configurable (no se
-- hardcodea un id en el código de la app): mañana se le prende a otro con un UPDATE.
alter table public.perfiles
  add column if not exists aprueba_retiros boolean not null default false;
update public.perfiles set aprueba_retiros = true
  where id = '6c44b113-2a46-4169-a769-7f9c7ed4c74f';  -- Ariel Sosa

-- ── El vendedor pide autorización para sus notas recién creadas ──────────────
-- Mismo corte que corregir/anular: sólo notas propias que todavía no salieron en
-- papel. Genera UN retiro_id para todo el conjunto y las deja 'esperando'.
create or replace function public.marcar_retira_hoy(p_nota_ids uuid[])
returns uuid
language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare
  v_uid uuid := auth.uid();
  v_retiro uuid := gen_random_uuid();
  n int;
begin
  if v_uid is null then
    raise exception 'No hay sesión' using errcode = '42501';
  end if;
  update public.notas_pedido
     set retira_hoy = true,
         retiro_id = v_retiro,
         aprobacion = 'esperando',
         aprobacion_por = null,
         aprobacion_en = null,
         aprobacion_motivo = null,
         actualizado_en = now()
   where id = any(p_nota_ids)
     and vendedor_id = v_uid
     and estado in ('pendiente', 'pendiente_cliente')
     and impresa_en is null;
  get diagnostics n = row_count;
  if n = 0 then
    raise exception 'No hay notas para pedir autorización (¿ya se imprimieron o no son tuyas?).'
      using errcode = 'P0001';
  end if;
  return v_retiro;
end $function$;

-- ── Ariel autoriza ───────────────────────────────────────────────────────────
create or replace function public.aprobar_retiro(p_retiro_id uuid)
returns int
language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare
  v_uid uuid := auth.uid();
  n int;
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
  return n;
end $function$;

-- ── Ariel rechaza (con motivo) ───────────────────────────────────────────────
create or replace function public.rechazar_retiro(p_retiro_id uuid, p_motivo text)
returns int
language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare
  v_uid uuid := auth.uid();
  n int;
begin
  if not exists (select 1 from public.perfiles where id = v_uid and aprueba_retiros) then
    raise exception 'No tenés permiso para autorizar retiros.' using errcode = '42501';
  end if;
  update public.notas_pedido
     set aprobacion = 'rechazada',
         aprobacion_por = v_uid,
         aprobacion_en = now(),
         aprobacion_motivo = nullif(btrim(p_motivo), ''),
         actualizado_en = now()
   where retiro_id = p_retiro_id
     and aprobacion = 'esperando';
  get diagnostics n = row_count;
  return n;
end $function$;

revoke all on function public.marcar_retira_hoy(uuid[]) from anon, public;
revoke all on function public.aprobar_retiro(uuid) from anon, public;
revoke all on function public.rechazar_retiro(uuid, text) from anon, public;
grant execute on function public.marcar_retira_hoy(uuid[]) to authenticated;
grant execute on function public.aprobar_retiro(uuid) to authenticated;
grant execute on function public.rechazar_retiro(uuid, text) to authenticated;
