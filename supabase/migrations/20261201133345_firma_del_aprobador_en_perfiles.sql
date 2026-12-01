-- Firma manuscrita del aprobador de retiros (#2), configurable desde el panel.
-- Antes la firma era un PNG fijo en el código (FIRMA_ARIEL_SOSA). Ahora cada
-- aprobador puede cargar la suya desde el panel /retiros y el sello de la nota
-- estampa la del perfil que aprobó; si es null, cae a la embebida por defecto.
alter table public.perfiles add column if not exists firma text;

comment on column public.perfiles.firma is
  'Firma manuscrita del aprobador de retiros (#2), como data URI (PNG, idealmente fondo transparente). La carga cada aprobador desde el panel /retiros. El sello de autorizacion de la nota usa la firma del perfil que aprobo; si es null, cae a la firma embebida por defecto (FIRMA_ARIEL_SOSA en compartido). RLS: cada uno edita la suya (perfiles_editar_propio, no es columna privilegiada); la oficina la lee (perfiles_leer_todos).';

-- Backstop de tamano: la firma se achica en el cliente (~10-40 KB). 300 KB es
-- un techo holgado para que un upload sin procesar no infle la fila que se lee
-- en cada impresion.
alter table public.perfiles
  add constraint perfiles_firma_tam check (firma is null or length(firma) <= 300000);
