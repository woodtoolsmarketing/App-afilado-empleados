-- Cuando un cliente se da de baja o se rechaza (clientes.activo pasa de true a
-- false), sacarlo del rol de visita: marcar 'omitida' sus paradas abiertas
-- (pendiente/en_camino) en los roles NO finalizados y renumerar cada rol, igual
-- que quitar_parada_del_recorrido. No borra filas: el historial se conserva.
-- Vive en la base, así arregla de una el teléfono ("Dar de baja") y el panel
-- ("Rechazar") sin tocar la app.

-- Helper reutilizable: saca a un cliente del rol en todos sus roles no finalizados.
create or replace function interno.sacar_cliente_del_rol(p_cliente_id uuid)
returns void
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_rol  uuid;
  v_piso integer;
  v_ids  uuid[];
  v_i    integer;
begin
  for v_rol in
    select distinct p.rol_visita_id
      from public.paradas p
      join public.roles_visita rv on rv.id = p.rol_visita_id
     where p.cliente_id = p_cliente_id
       and p.estado in ('pendiente', 'en_camino')
       and rv.estado in ('planificado', 'en_curso')
  loop
    -- 1) Sacar del recorrido las paradas abiertas de ese cliente en ese rol.
    update public.paradas
       set estado = 'omitida'
     where rol_visita_id = v_rol
       and cliente_id = p_cliente_id
       and estado in ('pendiente', 'en_camino');

    -- 2) Renumerar (misma mecánica que quitar_parada_del_recorrido):
    --    piso = última parada ya resuelta; abiertas primero, omitidas al final.
    select coalesce(max(orden), 0) into v_piso
      from public.paradas
     where rol_visita_id = v_rol
       and estado in ('visitada', 'no_visitada');

    select array_agg(id order by (estado in ('pendiente', 'en_camino')) desc, orden)
      into v_ids
      from public.paradas
     where rol_visita_id = v_rol
       and estado in ('pendiente', 'en_camino', 'omitida');

    for v_i in 1 .. coalesce(array_length(v_ids, 1), 0) loop
      update public.paradas
         set orden = interno.orden_temporal() + v_piso + v_i
       where id = v_ids[v_i];
    end loop;

    update public.paradas
       set orden = orden - interno.orden_temporal()
     where rol_visita_id = v_rol
       and orden > interno.orden_temporal();
  end loop;
end;
$$;

revoke all on function interno.sacar_cliente_del_rol(uuid) from public, anon;

-- El trigger: al desactivar el cliente, dispara el helper.
create or replace function interno.al_dar_de_baja_cliente_sacar_del_rol()
returns trigger
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
begin
  perform interno.sacar_cliente_del_rol(new.id);
  return new;
end;
$$;

revoke all on function interno.al_dar_de_baja_cliente_sacar_del_rol() from public, anon;

drop trigger if exists al_dar_de_baja_cliente_sacar_del_rol on public.clientes;
create trigger al_dar_de_baja_cliente_sacar_del_rol
  after update of activo on public.clientes
  for each row
  when (old.activo is distinct from new.activo and new.activo = false)
  execute function interno.al_dar_de_baja_cliente_sacar_del_rol();

-- Limpieza puntual: sanear los clientes YA dados de baja que quedaron colgados
-- en roles no finalizados (la huella medida antes de aplicar esto).
do $$
declare r uuid;
begin
  for r in
    select distinct p.cliente_id
      from public.paradas p
      join public.roles_visita rv on rv.id = p.rol_visita_id
      join public.clientes c on c.id = p.cliente_id
     where p.estado in ('pendiente', 'en_camino')
       and rv.estado in ('planificado', 'en_curso')
       and c.activo = false
  loop
    perform interno.sacar_cliente_del_rol(r);
  end loop;
end $$;
