-- =============================================================================
-- Transferencia bancaria: comprobante adjunto a la nota de pedido.
--
-- La forma de pago "Transferencia bancaria" ya existia (enum condicion_venta).
-- Esto agrega lo nuevo: poder adjuntar UN comprobante (foto o PDF) a la nota.
-- Es OPCIONAL: no bloquea emitir. Los archivos van a un bucket privado nuevo,
-- `comprobantes-notas`, servido con URLs firmadas de vida corta, con el mismo
-- esquema de permisos que `reportes-adjuntos`: sube el vendedor SOLO a su
-- carpeta (<vendedor_id>/...), lee la oficina y el dueno, borra la oficina.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 1. El bucket de los comprobantes
-- ---------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'comprobantes-notas', 'comprobantes-notas', false, 10485760,  -- 10 MB
  array['image/jpeg','image/png','image/webp','image/heic','image/heif','application/pdf']
)
on conflict (id) do nothing;

drop policy if exists "comprobantes notas subir propio" on storage.objects;
create policy "comprobantes notas subir propio" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'comprobantes-notas'
    and interno.esta_habilitado()
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "comprobantes notas leer" on storage.objects;
create policy "comprobantes notas leer" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'comprobantes-notas'
    and (interno.puede_ver_todo() or (storage.foldername(name))[1] = auth.uid()::text)
  );

drop policy if exists "comprobantes notas borrar admin" on storage.objects;
create policy "comprobantes notas borrar admin" on storage.objects
  for delete to authenticated
  using (bucket_id = 'comprobantes-notas' and interno.es_admin());

-- ---------------------------------------------------------------------------
-- 2. La columna en la nota
-- ---------------------------------------------------------------------------

alter table public.notas_pedido
  add column if not exists comprobantes jsonb not null default '[]'::jsonb;

comment on column public.notas_pedido.comprobantes is
  'Comprobantes de pago adjuntos: [{ tipo: foto|pdf, ruta, nombre? }]. ruta = object path en el bucket comprobantes-notas. Opcional (puede quedar []).';

-- ---------------------------------------------------------------------------
-- 3. RPC para adjuntar el comprobante despues de emitir
--
-- La subida es best-effort DESPUES de crear la nota (no bloquea emitir), asi
-- que escribe la referencia a notas ya creadas. SECURITY DEFINER + gateada: el
-- vendedor que emitio esas notas, o la oficina (admin). No toca estado,
-- aprobacion ni impresa_en: es metadato.
-- ---------------------------------------------------------------------------

create or replace function public.adjuntar_comprobante_nota(
  p_nota_ids uuid[],
  p_comprobantes jsonb
)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  filas integer;
begin
  if p_nota_ids is null or array_length(p_nota_ids, 1) is null then
    return 0;
  end if;

  if p_comprobantes is not null and jsonb_typeof(p_comprobantes) <> 'array' then
    raise exception 'Los comprobantes tienen que ser una lista.' using errcode = '22023';
  end if;

  update public.notas_pedido n set
    comprobantes   = coalesce(p_comprobantes, '[]'::jsonb),
    actualizado_en = now()
  where n.id = any(p_nota_ids)
    and (interno.es_admin() or n.vendedor_id = auth.uid());

  get diagnostics filas = row_count;
  return filas;
end;
$$;

comment on function public.adjuntar_comprobante_nota(uuid[], jsonb) is
  'Vendedor dueno o admin (SECURITY DEFINER): adjunta la lista de comprobantes (foto/pdf) a sus notas. Best-effort tras emitir; no toca estado ni aprobacion. Devuelve cuantas actualizo.';

revoke all on function public.adjuntar_comprobante_nota(uuid[], jsonb) from public;
revoke all on function public.adjuntar_comprobante_nota(uuid[], jsonb) from anon;
grant execute on function public.adjuntar_comprobante_nota(uuid[], jsonb) to authenticated;
