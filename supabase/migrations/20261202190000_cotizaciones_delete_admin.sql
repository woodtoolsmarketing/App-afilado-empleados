-- El admin / oficina (puede_ver_todo) puede borrar cualquier cotización, no sólo
-- las propias (el dueño pidió poder borrar las que no sirven). El vendedor sigue
-- pudiendo borrar las suyas. (Las FK ficha<->cotización son SET NULL, así que
-- borrar no traba: la contraparte queda desenganchada, no se borra en cascada.)
drop policy if exists cotizaciones_clientes_delete on public.cotizaciones_clientes;
create policy cotizaciones_clientes_delete on public.cotizaciones_clientes
  for delete using (vendedor_id = (select auth.uid()) or interno.puede_ver_todo());