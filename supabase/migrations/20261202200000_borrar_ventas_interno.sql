-- Borrar desde el celular: un vendedor_interno (los 2 comparten código 0, son un
-- equipo) puede borrar CUALQUIER ficha del módulo, no sólo las propias. La oficina
-- sigue pudiendo todo.
drop policy if exists fichas_borrar on public.fichas_tecnicas;
create policy fichas_borrar on public.fichas_tecnicas
  for delete using (interno.gestiona_ventas());

-- Cotizaciones: el interno puede borrar las DEL MÓDULO (las hechas por un
-- vendedor_interno), además de las propias y las de la oficina. NO toca las de los
-- vendedores de campo (#5), que viven en la misma tabla.
drop policy if exists cotizaciones_clientes_delete on public.cotizaciones_clientes;
create policy cotizaciones_clientes_delete on public.cotizaciones_clientes
  for delete using (
    vendedor_id = (select auth.uid())
    or interno.puede_ver_todo()
    or (
      interno.es_vendedor_interno()
      and exists (
        select 1 from public.perfiles p
        where p.id = cotizaciones_clientes.vendedor_id and p.rol = 'vendedor_interno'
      )
    )
  );