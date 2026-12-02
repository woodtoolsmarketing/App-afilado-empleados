-- Historial de cotizaciones ANTERIORES (importado de los Excel "Antecedentes de
-- Cotizaciones" por cliente). Es el punto de partida para buscar/reutilizar al
-- armar cotizaciones nuevas. Los datos vienen CRUDOS (precio en texto libre con
-- "+iva"/fórmulas, fechas múltiples, "vendido" variado): guardamos el texto tal
-- cual (precio_texto / fecha_texto / vendido) y un parse best-effort al lado
-- (precio_monto/moneda, fecha, vendido_norm) para poder ordenar/filtrar, sin
-- perder el original. "Hay cosas que pulir" — esto se pule después sobre la base.
-- (Los ~698 registros se cargaron por PostgREST, no van en la migración.)
create table public.antecedentes_cotizaciones (
  id uuid primary key default gen_random_uuid(),
  codigo_cliente text,
  cliente_nombre text not null,
  cliente_id uuid references public.clientes(id) on delete set null,
  descripcion text,
  cod_wt text,                       -- código/plano WoodTools (a veces trae el nº de plano)
  cod_producto_cliente text,
  precio_texto text,                 -- precio cotizado CRUDO
  precio_monto numeric,              -- parse best-effort
  precio_moneda text,                -- 'USD' | 'ARS' | null
  fecha date,                        -- parse si era una fecha limpia
  fecha_texto text,                  -- crudo si era string / varias fechas
  vendido text,                      -- crudo: 'si' / 'no' / '???' / ...
  vendido_norm boolean,              -- normalizado best-effort
  observaciones text,
  origen_archivo text,               -- de qué Excel salió
  fila_origen int,                   -- fila original (traza)
  creado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now(),
  busqueda text generated always as (
    lower(
      coalesce(cliente_nombre,'') || ' ' || coalesce(descripcion,'') || ' ' ||
      coalesce(cod_wt,'') || ' ' || coalesce(cod_producto_cliente,'') || ' ' ||
      coalesce(observaciones,'')
    )
  ) stored
);

create index antecedentes_busqueda_trgm on public.antecedentes_cotizaciones using gin (busqueda gin_trgm_ops);
create index antecedentes_cliente_id on public.antecedentes_cotizaciones (cliente_id);
create index antecedentes_codigo_cliente on public.antecedentes_cotizaciones (codigo_cliente);
create index antecedentes_cliente_nombre on public.antecedentes_cotizaciones (lower(cliente_nombre));

alter table public.antecedentes_cotizaciones enable row level security;

create policy antecedentes_leer on public.antecedentes_cotizaciones
  for select using (interno.gestiona_ventas());
create policy antecedentes_crear on public.antecedentes_cotizaciones
  for insert with check (interno.gestiona_ventas());
create policy antecedentes_editar on public.antecedentes_cotizaciones
  for update using (interno.gestiona_ventas()) with check (interno.gestiona_ventas());
create policy antecedentes_borrar on public.antecedentes_cotizaciones
  for delete using (interno.gestiona_ventas());

grant select, insert, update, delete on public.antecedentes_cotizaciones to authenticated;
grant all on public.antecedentes_cotizaciones to service_role;