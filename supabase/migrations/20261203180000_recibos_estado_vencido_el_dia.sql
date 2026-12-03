-- =============================================================================
-- WoodTools · Recibos internos — el estado "vencido" incluye el día mismo
--
-- Pedido del dueño: cuando la fecha de finalización LLEGA al día de hoy, el
-- recibo ya se da por VENCIDO (antes recién pasaba a "vencido" al día siguiente,
-- y el día justo del vencimiento todavía figuraba "Por vencer").
--
-- Único cambio sobre vista_recibos_internos: el corte de "vencido" pasa de
-- "fecha_finalizacion < hoy" (estricto) a "fecha_finalizacion <= hoy". Así:
--   dias_restantes  < 0  → vencido   (como antes)
--   dias_restantes == 0  → vencido   (NUEVO: el día del vencimiento)
--   dias_restantes 1..10 → por_vencer
--   dias_restantes > 10  → pendiente
--
-- El panel ya instalado lee `estado` directo de esta vista, así que el cambio se
-- ve al instante, sin rebuild ni versión nueva. security_invoker y el revoke de
-- anon se mantienen explícitos (CREATE OR REPLACE no debe aflojarlos).
-- =============================================================================

create or replace view public.vista_recibos_internos with (security_invoker = true) as
  select
    r.id,
    r.numero,
    r.vendedor,
    r.fecha_cargado,
    r.fecha_finalizacion,
    r.observaciones,
    r.cumplido,
    r.cumplido_en,
    r.cumplido_por,
    r.avisado_en,
    r.creado_por,
    r.creado_en,
    r.actualizado_en,
    (r.fecha_finalizacion - (now() - interval '3 hours')::date) as dias_restantes,
    case
      when r.cumplido then 'cumplido'
      when r.fecha_finalizacion <= (now() - interval '3 hours')::date then 'vencido'
      when (r.fecha_finalizacion - (now() - interval '3 hours')::date) <= 10 then 'por_vencer'
      else 'pendiente'
    end as estado
  from public.recibos_internos r;

comment on view public.vista_recibos_internos is
  'Recibos internos con dias_restantes y estado (pendiente/por_vencer/vencido/cumplido). Vencido incluye el dia mismo del vencimiento (fecha_finalizacion <= hoy). security_invoker: hereda el RLS de la tabla.';

revoke all on public.vista_recibos_internos from anon;
