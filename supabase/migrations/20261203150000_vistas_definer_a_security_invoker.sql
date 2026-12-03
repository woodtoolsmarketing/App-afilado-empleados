-- Blindaje (03/12/2026), paso 2 del crítico de las vistas DEFINER.
--
-- `vista_rol_de_visita` y `vista_resumen_jornada` eran SECURITY DEFINER (corrían
-- como el dueño, salteando la RLS). Ya se les revocó `anon` (migración
-- 20261203130000), pero un usuario AUTENTICADO todavía podía consultarlas SIN
-- filtro y leer datos de OTROS (rutas, visitas, ubicaciones de otros vendedores).
--
-- Se pasan a security_invoker: la vista aplica la RLS del que consulta. Seguro
-- porque la RLS de las tablas base ya scopea bien y la app las lee directo:
--   · roles_visita/paradas/visitas: vendedor ve lo suyo; oficina (puede_ver_todo)
--     ve todo MENOS las jornadas de un admin; es_admin ve todo.
--   · posiciones: igual (puede_ver_todo o la propia).
-- Lectores legítimos: jornada.ts (vendedor) y Tablero.tsx (oficina) → quedan
-- correctamente scopeados; archivar-historial (service_role) y las funciones
-- SECURITY DEFINER que las leen → corren como dueño y bypassean, sin cambio.
-- De paso corrige la fuga que tenía la vista hacia supervisores (veían jornadas
-- de admin que la RLS de la tabla base sí les oculta).
--
-- Verificado en vivo impersonando: un vendedor pasa de ver todas a ver SÓLO las
-- suyas (26, 0 ajenas); un admin sigue viendo todas (220).

alter view public.vista_rol_de_visita set (security_invoker = on);
alter view public.vista_resumen_jornada set (security_invoker = on);
