-- HOTFIX de 20261215140000_comprobante_transferencia_notas.sql
--
-- La columna notas_pedido.comprobantes se creó NOT NULL DEFAULT '[]'. Pero
-- crear_notas_pedido(jsonb) arma la fila con jsonb_populate_record, que escribe
-- NULL en toda columna que el payload no trae (y NO aplica el DEFAULT de la
-- tabla). Al no mandar "comprobantes", el INSERT ponía NULL explícito y toda
-- creación de nota fallaba en la flota con:
--   null value in column "comprobantes" of relation "notas_pedido"
--   violates not-null constraint
--
-- La hacemos nullable (conserva el DEFAULT '[]' para los inserts que sí omiten
-- la columna). Los lectores ya la tratan como nullable (ComprobantesDeNota).
-- Patrón conocido: not-null-rompe-jsonb-populate-record.

alter table public.notas_pedido alter column comprobantes drop not null;
