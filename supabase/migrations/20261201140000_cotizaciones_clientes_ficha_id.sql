-- Enganche cotización ↔ ficha técnica (módulo de ventas). La cotización apunta a
-- la ficha de la que salió; la ficha ya tenía cotizacion_id para el sentido inverso.
alter table public.cotizaciones_clientes
  add column if not exists ficha_id uuid references public.fichas_tecnicas(id) on delete set null;

create index if not exists cotizaciones_clientes_ficha_idx
  on public.cotizaciones_clientes (ficha_id);
