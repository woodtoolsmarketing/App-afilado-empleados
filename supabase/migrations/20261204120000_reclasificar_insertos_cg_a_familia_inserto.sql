-- Los insertos (plaquitas CG) estaban mezclados en la familia 'cabezal' junto a
-- las cabezas. El vendedor ahora los carga como una herramienta aparte
-- (INSERTOS), que busca en el catálogo por familia 'inserto'. Reclasificamos los
-- 30 códigos CG (todos insertos: descripciones INSERTO/CH/plaquita) en sus dos
-- capas de precio.
--
-- Aplicada por MCP (apply_migration); este archivo reconcilia el repo con la
-- base (ver convención: Supabase CLI sin linkear).
--
-- Reversible:
--   update catalogo_articulos set familia='cabezal'
--   where codigo ilike 'CG%' and familia='inserto';
update catalogo_articulos
set familia = 'inserto'
where familia = 'cabezal' and codigo ilike 'CG%';
