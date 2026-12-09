-- Imprimir en LOTE desde el panel: la página "Notas de pedido" ahora deja
-- seleccionar varias notas y mandarlas juntas a la impresora en un solo trabajo
-- (para el vendedor que no puede llegar a la oficina y que se las imprime la
-- oficina). Al confirmarse la impresión, las que estaban PENDIENTES quedan
-- selladas como impresas —igual que cuando el vendedor las imprime del
-- teléfono—, así no quedan colgadas en "pendientes de imprimir" ni se
-- reimprimen por error.
--
-- `marcar_nota_impresion` (la de "forzar estado" de a una) es admin-only; el
-- sellado del lote lo hace Administración, que es justamente quien imprime las
-- notas de los vendedores. Por eso va una función aparte, acotada a SELLAR
-- (nunca des-sella), para admin + administración (interno.es_administracion()).
create or replace function public.sellar_notas_impresas(p_ids uuid[])
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  filas integer;
begin
  if not interno.es_administracion() then
    raise exception 'Sólo Administración puede marcar notas como impresas.' using errcode = '42501';
  end if;

  if p_ids is null or array_length(p_ids, 1) is null then
    return 0;
  end if;

  -- Sólo sella las que están PENDIENTES; las ya impresas/entregadas/anuladas o
  -- las que esperan código de cliente se dejan como están (una reimpresión no
  -- cambia su estado). Los retiros en espera/rechazados se excluyen acá para no
  -- chocar con el trigger notas_pedido_protege_aprobacion (que, con razón,
  -- impide sellar una nota sin la autorización). `impresa_en` con coalesce, como
  -- en marcar_nota_impresion.
  update public.notas_pedido n set
    estado         = 'impresa'::public.estado_nota_pedido,
    impresa_en     = coalesce(n.impresa_en, now()),
    actualizado_en = now()
  where n.id = any(p_ids)
    and n.estado = 'pendiente'::public.estado_nota_pedido
    and coalesce(n.aprobacion::text, '') not in ('esperando', 'rechazada');

  get diagnostics filas = row_count;
  return filas;
end;
$$;

comment on function public.sellar_notas_impresas(uuid[]) is
  'admin + administración (SECURITY DEFINER): sella como IMPRESAS un lote de notas PENDIENTES tras imprimirlas juntas desde el panel. Nunca des-sella; ignora las que no están pendientes y excluye los retiros en espera/rechazados (el trigger notas_pedido_protege_aprobacion igual los frenaría). Devuelve cuántas selló.';

revoke all on function public.sellar_notas_impresas(uuid[]) from public;
revoke all on function public.sellar_notas_impresas(uuid[]) from anon;
grant execute on function public.sellar_notas_impresas(uuid[]) to authenticated;
