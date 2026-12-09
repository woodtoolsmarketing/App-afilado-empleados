-- Historial de retiros (#2): permiso por usuario para VER en el panel el
-- historial de notas "se retira hoy" ya autorizadas.
--
-- Por qué un flag por usuario y no por rol (tabla funciones): 27 (Admin Master)
-- y 77 (Verónica Desiderio) son rol=admin, y admin "ve todo" en el catálogo de
-- funciones, así que no se puede distinguir a ESOS admins de los demás por rol.
-- Mismo patrón que ve_reporte_tiempos. Los que autorizan retiros
-- (aprueba_retiros) lo ven igual: el gate del panel es aprueba_retiros OR este.

alter table public.perfiles
  add column if not exists ve_historial_retiros boolean not null default false;

comment on column public.perfiles.ve_historial_retiros is
  'Si en el panel ve el Historial de retiros (#2: notas "se retira hoy" ya autorizadas). Permiso por usuario (no por rol: hay varios admins y esto lo ven solo algunos). Lo setea la oficina/servicio sobre otros usuarios. Los que aprueban retiros (aprueba_retiros) lo ven igual.';

-- Blindaje de auto-edicion (ver 20261203124626): ve_historial_retiros es una
-- columna sensible -> sumarla a la lista-negra solo_edita_lo_propio para que un
-- usuario no pueda auto-otorgarse el permiso con un PATCH directo a PostgREST.
drop policy perfiles_editar_propio on public.perfiles;

drop function interno.solo_edita_lo_propio(
  rol_usuario, estado_usuario, boolean, text, text[], text, text, uuid, timestamptz,
  text, boolean, boolean, boolean, text, boolean, boolean
);

create function interno.solo_edita_lo_propio(
  p_rol rol_usuario, p_estado estado_usuario, p_ve_ubicacion boolean, p_codigo text,
  p_zonas text[], p_email text, p_usuario text, p_aprobado_por uuid,
  p_aprobado_en timestamptz, p_motivo text, p_imprime_roles boolean,
  p_ve_reporte_tiempos boolean, p_imprime_cobranzas boolean, p_impresora_ip text,
  p_aprueba_retiros boolean, p_seguimiento boolean, p_ve_historial_retiros boolean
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
      and ve_historial_retiros is not distinct from p_ve_historial_retiros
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
      imprime_cobranzas, impresora_ip, aprueba_retiros, seguimiento_24_7,
      ve_historial_retiros
    )
  );

-- Acceso pedido: Admin Master (27) y Veronica Desiderio (77). Ariel (12) y
-- Gerardo (100) ya lo ven por aprueba_retiros.
update public.perfiles
  set ve_historial_retiros = true
  where codigo_vendedor in ('27','77');
