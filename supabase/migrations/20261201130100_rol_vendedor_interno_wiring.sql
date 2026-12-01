-- El vendedor interno también necesita código (los 2 comparten '0', que sale
-- impreso en sus cotizaciones). Se suma al CHECK y a la RPC de alta.
alter table public.perfiles drop constraint if exists perfiles_vendedor_necesita_codigo;
alter table public.perfiles add constraint perfiles_vendedor_necesita_codigo
  check (
    (rol <> all (array['vendedor','tester','vendedor_interno']::public.rol_usuario[]))
    or (estado <> 'aprobado'::public.estado_usuario)
    or (codigo_vendedor is not null)
  );

create or replace function public.resolver_alta_usuario(
  p_perfil_id uuid,
  p_aprobar boolean,
  p_rol public.rol_usuario default 'vendedor'::public.rol_usuario,
  p_codigo text default null::text,
  p_motivo text default null::text
) returns public.perfiles
  language plpgsql
  security definer
  set search_path to 'public','pg_temp'
as $function$
declare
  resultado public.perfiles;
  codigo_final text;
begin
  if not interno.es_admin() then
    raise exception 'Sólo un administrador puede resolver altas de usuario'
      using errcode = '42501';
  end if;

  select coalesce(nullif(trim(p_codigo), ''), codigo_vendedor)
    into codigo_final
    from public.perfiles where id = p_perfil_id;

  if p_aprobar and p_rol in ('vendedor','tester','vendedor_interno') and codigo_final is null then
    raise exception 'Para aprobar un vendedor hay que asignarle el código que usa en la planilla.'
      using errcode = '23514';
  end if;

  update public.perfiles
     set estado          = case when p_aprobar then 'aprobado' else 'rechazado' end,
         rol             = case when p_aprobar then p_rol else rol end,
         codigo_vendedor = codigo_final,
         aprobado_por    = auth.uid(),
         aprobado_en     = now(),
         motivo_rechazo  = case when p_aprobar then null else p_motivo end
   where id = p_perfil_id
  returning * into resultado;

  if resultado.id is null then
    raise exception 'No existe el perfil %', p_perfil_id using errcode = 'P0002';
  end if;

  insert into public.auditoria (actor_id, accion, entidad, entidad_id, datos)
  values (
    auth.uid(),
    case when p_aprobar then 'usuario.aprobado' else 'usuario.rechazado' end,
    'perfiles', p_perfil_id::text,
    jsonb_build_object('rol', p_rol, 'codigo', p_codigo, 'motivo', p_motivo)
  );

  return resultado;
end;
$function$;
