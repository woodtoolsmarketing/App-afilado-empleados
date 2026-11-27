-- #5 Cotizaciones: historial de las cotizaciones que arma el vendedor con el
-- cotizador (WebView). La tabla `cotizaciones` ya existe (es el cache del dólar),
-- así que ésta es `cotizaciones_clientes`. NO se guarda el PDF (pesa y se regenera
-- idéntico desde los datos): se guarda el SNAPSHOT del formulario (datos jsonb),
-- con el que se vuelve a abrir editable ("rehacer con fecha de hoy") o se re-genera
-- el mismo PDF.

create table if not exists public.cotizaciones_clientes (
  id uuid primary key default gen_random_uuid(),
  vendedor_id uuid not null references public.perfiles(id) default auth.uid(),
  -- El cliente del padrón, si se eligió desde la app. Null cuando se tipeó a mano
  -- en el cotizador (el cotizador no exige cliente del padrón).
  cliente_id uuid references public.clientes(id) on delete set null,
  -- "Señor/es" del formulario, para listar y filtrar aunque no haya cliente_id.
  cliente_nombre text not null default '',
  -- Snapshot del formulario (campos + ítems + provincia). Con esto se rehace.
  datos jsonb not null,
  -- Las descripciones de los ítems, para el filtro por herramienta.
  herramientas text[] not null default '{}',
  -- Estado del seguimiento: pendiente / se concretó (verde) / no se concretó (roja).
  estado text not null default 'pendiente'
    check (estado in ('pendiente', 'concretada', 'no_concretada')),
  -- El total mostrado, ya escrito ("$ 120.000,00"), para la lista.
  total text,
  creado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now()
);

create index if not exists cotizaciones_clientes_vendedor_idx
  on public.cotizaciones_clientes(vendedor_id, creado_en desc);
create index if not exists cotizaciones_clientes_cliente_idx
  on public.cotizaciones_clientes(cliente_id);
create index if not exists cotizaciones_clientes_herramientas_idx
  on public.cotizaciones_clientes using gin (herramientas);

alter table public.cotizaciones_clientes enable row level security;

create policy cotizaciones_clientes_select on public.cotizaciones_clientes
  for select to authenticated
  using (vendedor_id = (select auth.uid()) or interno.puede_ver_todo());

create policy cotizaciones_clientes_insert on public.cotizaciones_clientes
  for insert to authenticated
  with check (vendedor_id = (select auth.uid()) and interno.esta_habilitado());

create policy cotizaciones_clientes_update on public.cotizaciones_clientes
  for update to authenticated
  using (vendedor_id = (select auth.uid()))
  with check (vendedor_id = (select auth.uid()));

create policy cotizaciones_clientes_delete on public.cotizaciones_clientes
  for delete to authenticated
  using (vendedor_id = (select auth.uid()));

create or replace function public.cotizaciones_clientes_touch()
returns trigger language plpgsql as $function$
begin
  new.actualizado_en := now();
  return new;
end $function$;

drop trigger if exists cotizaciones_clientes_touch on public.cotizaciones_clientes;
create trigger cotizaciones_clientes_touch before update on public.cotizaciones_clientes
  for each row execute function public.cotizaciones_clientes_touch();
