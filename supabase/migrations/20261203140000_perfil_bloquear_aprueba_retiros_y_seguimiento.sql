-- Blindaje ALTO (03/12/2026): escalada de privilegios por auto-edición del perfil.
--
-- La policy `perfiles_editar_propio` deja a un usuario editar SU fila y confía en
-- `interno.solo_edita_lo_propio()` para congelar las columnas sensibles. Esa lista
-- NO incluía `aprueba_retiros` ni `seguimiento_24_7`, así que un vendedor podía,
-- con un PATCH directo a PostgREST contra su propia fila, auto-otorgarse la
-- autorización de retiros (aprobar notas) o APAGAR su propio seguimiento de
-- ubicación. Se agregan las dos columnas a la lista.
--
-- Admins NO se ven afectados: editan por `perfiles_admin_todo` (es_admin()).
-- La app sólo auto-edita `ultimo_acceso_en` y `debe_cambiar_contrasena`
-- (permitidos). `aprueba_retiros`/`seguimiento_24_7` los setea la oficina sobre
-- OTROS usuarios, o el token de servicio — nunca por auto-edición.
--
-- OJO: la función en PROD ya tenía 14 parámetros (bloqueaba imprime_roles,
-- ve_reporte_tiempos, imprime_cobranzas, impresora_ip) — más que la migración
-- 20260925163356 del repo, que mostraba 10. Es deriva de esquema; esta migración
-- parte de la versión viva (16 parámetros ahora).
--
-- Verificado en vivo impersonando a un vendedor: aprueba_retiros y
-- seguimiento_24_7 quedan BLOQUEADOS; ultimo_acceso_en (login) sigue permitido.
-- Enfoque lista-negra: al sumar una columna sensible al perfil, sumarla también
-- acá. (Detectado por la auditoría de seguridad del 03/12.)

drop policy perfiles_editar_propio on public.perfiles;

drop function interno.solo_edita_lo_propio(
  rol_usuario, estado_usuario, boolean, text, text[], text, text, uuid, timestamptz,
  text, boolean, boolean, boolean, text
);

create function interno.solo_edita_lo_propio(
  p_rol rol_usuario, p_estado estado_usuario, p_ve_ubicacion boolean, p_codigo text,
  p_zonas text[], p_email text, p_usuario text, p_aprobado_por uuid,
  p_aprobado_en timestamptz, p_motivo text, p_imprime_roles boolean,
  p_ve_reporte_tiempos boolean, p_imprime_cobranzas boolean, p_impresora_ip text,
  p_aprueba_retiros boolean, p_seguimiento boolean
) returns boolean
language sql stable security definer set search_path to 'public', 'pg_temp' as $function$
  select exists (
    select 1 from public.perfiles
    where id = auth.uid()
      and rol = p_rol
      and estado = p_estado
      and ve_ubicacion_de_notas is not distinct from p_ve_ubicacion
      and codigo_vendedor is not distinct from p_codigo
      and zonas is not distinct from p_zonas
      and email is not distinct from p_email
      and usuario is not distinct from p_usuario
      and aprobado_por is not distinct from p_aprobado_por
      and aprobado_en is not distinct from p_aprobado_en
      and motivo_rechazo is not distinct from p_motivo
      and imprime_roles is not distinct from p_imprime_roles
      and ve_reporte_tiempos is not distinct from p_ve_reporte_tiempos
      and imprime_cobranzas is not distinct from p_imprime_cobranzas
      and impresora_ip is not distinct from p_impresora_ip
      and aprueba_retiros is not distinct from p_aprueba_retiros
      and seguimiento_24_7 is not distinct from p_seguimiento
  )
$function$;

create policy perfiles_editar_propio on public.perfiles
  for update
  using (id = auth.uid() and interno.esta_habilitado())
  with check (
    id = auth.uid()
    and interno.solo_edita_lo_propio(
      rol, estado, ve_ubicacion_de_notas, codigo_vendedor, zonas, email, usuario,
      aprobado_por, aprobado_en, motivo_rechazo, imprime_roles, ve_reporte_tiempos,
      imprime_cobranzas, impresora_ip, aprueba_retiros, seguimiento_24_7
    )
  );
