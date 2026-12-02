-- Dos tipos de herramienta nuevos para el módulo de ventas: 'incisor' (la rueda
-- chica que va con la seccionadora) e 'inserto' (placas de widia). Salieron del
-- análisis del historial de antecedentes; el dueño pidió tipo propio para cada uno.
alter table public.fichas_tecnicas drop constraint fichas_tecnicas_tipo_chk;
alter table public.fichas_tecnicas add constraint fichas_tecnicas_tipo_chk
  check (tipo_herramienta = any (array['sierra','mecha','cuchilla','cabezal','fresa','incisor','inserto','otros']));