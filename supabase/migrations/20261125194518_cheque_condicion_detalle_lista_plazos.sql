-- El cheque pasa de un rango "15-45" a una LISTA de plazos "15,30,45,60"
-- (el pago escalonado con varios cheques). Se mantienen los formatos viejos
-- (número suelto y rango) para no invalidar las notas ya guardadas; se SUMA la
-- lista separada por comas, con cada plazo acotado a 0-60 por la regex.
alter table public.notas_pedido drop constraint if exists notas_pedido_condicion_detalle;

alter table public.notas_pedido add constraint notas_pedido_condicion_detalle check (
  case
    when condicion_venta = 'cheque'::condicion_venta then (
      condicion_venta_detalle is null
      or (condicion_venta_detalle ~ '^[0-9]{1,2}$'
          and (condicion_venta_detalle)::integer >= 0 and (condicion_venta_detalle)::integer <= 60)
      or (condicion_venta_detalle ~ '^[0-9]{1,2}-[0-9]{1,2}$'
          and (split_part(condicion_venta_detalle,'-',1))::integer >= 0 and (split_part(condicion_venta_detalle,'-',1))::integer <= 60
          and (split_part(condicion_venta_detalle,'-',2))::integer >= 0 and (split_part(condicion_venta_detalle,'-',2))::integer <= 60
          and (split_part(condicion_venta_detalle,'-',1))::integer <= (split_part(condicion_venta_detalle,'-',2))::integer)
      or (condicion_venta_detalle ~ '^(0|[1-9]|[1-5][0-9]|60)(,(0|[1-9]|[1-5][0-9]|60))*$')
    )
    when condicion_venta = 'cuenta_corriente'::condicion_venta then (
      condicion_venta_detalle is null
      or (condicion_venta_detalle ~ '^a[0-9]{1,3}$'
          and (substring(condicion_venta_detalle from 2))::integer >= 1 and (substring(condicion_venta_detalle from 2))::integer <= 180)
      or (condicion_venta_detalle ~ '^[0-9]{1,2}$'
          and (condicion_venta_detalle)::integer >= 0 and (condicion_venta_detalle)::integer <= 60)
      or (condicion_venta_detalle ~ '^[0-9]{1,2}-[0-9]{1,2}$'
          and (split_part(condicion_venta_detalle,'-',1))::integer >= 0 and (split_part(condicion_venta_detalle,'-',1))::integer <= 60
          and (split_part(condicion_venta_detalle,'-',2))::integer >= 0 and (split_part(condicion_venta_detalle,'-',2))::integer <= 60
          and (split_part(condicion_venta_detalle,'-',1))::integer <= (split_part(condicion_venta_detalle,'-',2))::integer)
    )
    when condicion_venta = 'otro'::condicion_venta then (coalesce(btrim(condicion_venta_detalle), '') <> '')
    else condicion_venta_detalle is null
  end
);
