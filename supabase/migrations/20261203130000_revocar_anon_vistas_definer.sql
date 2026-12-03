-- Blindaje CRÍTICO (03/12/2026).
--
-- Las vistas `vista_rol_de_visita` y `vista_resumen_jornada` son SECURITY DEFINER
-- (corren como su dueño = saltean la RLS de las tablas base: roles_visita,
-- paradas, visitas, perfiles, clientes, direcciones, posiciones) y tenían
-- GRANT ALL a `anon`. La anon-key viaja embebida en CADA APK e instalador del
-- panel, así que cualquiera con esa clave y la URL del proyecto podía leer, SIN
-- iniciar sesión, TODOS los clientes y la ubicación de los empleados.
--
-- Se revoca a `anon` (y `public`). `authenticated` y `service_role` NO se tocan:
-- la app (sesión real), la oficina y las Edge Functions (token de servicio)
-- siguen funcionando igual.
--
-- PASO SIGUIENTE (en otra migración, con verificación): pasar ambas vistas a
-- `security_invoker = on` para que un usuario AUTENTICADO tampoco pueda leer
-- filas ajenas consultando la vista sin filtro. Requiere confirmar antes que la
-- RLS de las tablas base deje a la oficina (admin/administracion/supervisor) ver
-- todo, para no romperle el acceso legítimo.
--
-- Detectado por la auditoría de seguridad del 03/12 (get_advisors + revisión).

revoke all on public.vista_rol_de_visita from anon, public;
revoke all on public.vista_resumen_jornada from anon, public;
