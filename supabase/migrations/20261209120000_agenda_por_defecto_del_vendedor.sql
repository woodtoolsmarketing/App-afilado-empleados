-- Default del tilde "AGENDAR LA PRÓXIMA VISITA" del parte, por vendedor.
--
-- El parte ("DestinoVisitado") ofrece agendar la próxima visita al terminar una
-- visita COMPLETADA sin hacer la nota en la app (clientes que van con nota de
-- pedido a mano). Casais (#16) y Sayago (#2) ven clientes recurrentes así y
-- quieren que arranque PRENDIDO; el resto arranca APAGADO (opt-in). Cada vendedor
-- lo cambia desde CONFIGURACIÓN en su teléfono.
--
-- "Cliente ausente" NO usa este flag: sigue arrancando prendido para todos (si no
-- estaba, casi seguro volvés). El flag decide sólo las visitas completadas.
--
-- NO se agrega a la lista-negra de interno.solo_edita_lo_propio (ver migración
-- 20261203140000): es una preferencia personal sin implicancia de permisos, y el
-- vendedor DEBE poder cambiarla sobre su propia fila (igual que `firma`).

alter table public.perfiles
  add column if not exists agenda_por_defecto boolean not null default false;

comment on column public.perfiles.agenda_por_defecto is
  'Preferencia del vendedor: si el tilde "agendar la proxima visita" del parte arranca prendido en las visitas completadas (retiro/entrego/no tenia nada). Editable por el vendedor desde Configuracion en la app. "Cliente ausente" no lo usa (ahi arranca prendido para todos).';

-- Arranca prendido para los que trabajan con clientes recurrentes de nota a mano.
update public.perfiles
  set agenda_por_defecto = true
  where usuario in ('jcasais', 'ssayago');
