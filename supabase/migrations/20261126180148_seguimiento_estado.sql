-- Reporte de estado de seguimiento que el PROPIO teléfono sube, para que el
-- panel muestre el motivo EXACTO por el que un vendedor no geolocaliza (sobre
-- todo el permiso de ubicación "Permitir siempre", que no se puede ver desde el
-- servidor). Una fila por vendedor, upserteada por la app en revisarSeguimiento.
-- Si el teléfono está apagado / la app cerrada, deja de reportar y la fila queda
-- vieja (reportado_en): eso el panel lo lee como "inactivo".
create table if not exists public.seguimiento_estado (
  vendedor_id   uuid primary key references public.perfiles(id) on delete cascade,
  -- La tarea de ubicación está corriendo ahora mismo (según el teléfono).
  rastreando    boolean not null default false,
  -- Permiso de ubicación en segundo plano ("Permitir siempre") concedido.
  permiso_fondo boolean not null default false,
  -- El teléfono se considera dentro del horario laboral (su propio reloj).
  en_horario    boolean not null default false,
  -- El flag seguimiento_24_7 tal como lo vio la app.
  flag          boolean not null default false,
  version_app   text,
  -- Motivo por el que NO geolocaliza (texto libre, sin CHECK para no romper si
  -- una app futura agrega un valor): 'ok' | 'sin_permiso' | 'fuera_horario' |
  -- 'flag_apagado' | 'no_habilitado' | 'desconocido'.
  motivo        text not null default 'desconocido',
  reportado_en  timestamptz not null default now()
);

alter table public.seguimiento_estado enable row level security;

-- La oficina (admin/supervisor/administración habilitada) ve a todos; el
-- vendedor, sólo su propia fila. Espeja posiciones_actuales_leer.
create policy seguimiento_estado_leer on public.seguimiento_estado
  for select to authenticated
  using (interno.puede_ver_todo() or vendedor_id = auth.uid());

-- El vendedor habilitado reporta/actualiza SÓLO su fila. Espeja
-- posiciones_actuales_reportar / _refrescar.
create policy seguimiento_estado_reportar on public.seguimiento_estado
  for insert to authenticated
  with check (vendedor_id = auth.uid() and interno.esta_habilitado());

create policy seguimiento_estado_refrescar on public.seguimiento_estado
  for update to authenticated
  using (vendedor_id = auth.uid() and interno.esta_habilitado())
  with check (vendedor_id = auth.uid());
