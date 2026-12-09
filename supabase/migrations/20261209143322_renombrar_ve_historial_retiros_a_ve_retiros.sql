-- El flag ve_historial_retiros ahora gatea TODO el area de retiros (#2) en modo
-- SOLO LECTURA para quien no aprueba: los pendientes "a autorizar" y el historial
-- de autorizados. Se renombra a ve_retiros para que el nombre no mienta (gateaba
-- tambien "pendientes", no solo el historial).

alter table public.perfiles rename column ve_historial_retiros to ve_retiros;

comment on column public.perfiles.ve_retiros is
  'Si en el panel ve el area de retiros (#2) en SOLO LECTURA: los pendientes "a autorizar" y el historial de autorizados, sin poder aprobar/rechazar ni firmar. Permiso por usuario (no por rol: hay varios admins y esto lo ven solo algunos). Quien autoriza (aprueba_retiros) ve todo igual, con acciones.';

-- Rehacer la lista-negra de auto-edicion con el nombre nuevo: el cuerpo de la
-- funcion referencia la columna por nombre y un rename no lo actualiza solo.
drop policy perfiles_editar_propio on public.perfiles;

drop function interno.solo_edita_lo_propio(
  rol_usuario, estado_usuario, boolean, text, text[], text, text, uuid, timestamptz,
  text, boolean, boolean, boolean, text, boolean, boolean, boolean
);

create function interno.solo_edita_lo_propio(
  p_rol rol_usuario, p_estado estado_usuario, p_ve_ubicacion boolean, p_codigo text,
  p_zonas text[], p_email text, p_usuario text, p_aprobado_por uuid,
  p_aprobado_en timestamptz, p_motivo text, p_imprime_roles boolean,
  p_ve_reporte_tiempos boolean, p_imprime_cobranzas boolean, p_impresora_ip text,
  p_aprueba_retiros boolean, p_seguimiento boolean, p_ve_retiros boolean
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
      and ve_retiros is not distinct from p_ve_retiros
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
      imprime_cobranzas, impresora_ip, aprueba_retiros, seguimiento_24_7, ve_retiros
    )
  );
