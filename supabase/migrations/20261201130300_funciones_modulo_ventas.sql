-- Opciones del módulo de Ventas, habilitadas para el vendedor interno (admin ve
-- todo igual). Las de la app (ambito 'app') gatean el menú del celular; las del
-- panel (ambito 'panel') gatean el sidebar/rutas del escritorio.
insert into public.funciones (clave, etiqueta, descripcion, orden, roles_habilitados, ambito) values
  ('ventas_datos_tecnicos', 'Cargar datos técnicos', 'Cargar la ficha técnica de una herramienta', 110, array['vendedor_interno']::public.rol_usuario[], 'app'),
  ('ventas_reporte_tecnico', 'Reporte técnico',       'Ver las fichas técnicas cargadas y su cotización', 120, array['vendedor_interno']::public.rol_usuario[], 'app'),
  ('ventas_cotizacion',      'Cotización',             'Realizar cotizaciones y ver el historial', 130, array['vendedor_interno']::public.rol_usuario[], 'app'),
  ('panel_ventas_datos_tecnicos', 'Cargar datos técnicos', 'Cargar la ficha técnica de una herramienta (y el plano de AutoCAD)', 200, array['vendedor_interno']::public.rol_usuario[], 'panel'),
  ('panel_ventas_reporte_tecnico', 'Reporte técnico',      'Ver las fichas técnicas cargadas y su cotización', 210, array['vendedor_interno']::public.rol_usuario[], 'panel'),
  ('panel_ventas_cotizaciones',    'Cotizaciones',         'Realizar cotizaciones y ver el historial', 220, array['vendedor_interno']::public.rol_usuario[], 'panel')
on conflict (clave) do update
  set etiqueta = excluded.etiqueta,
      descripcion = excluded.descripcion,
      orden = excluded.orden,
      ambito = excluded.ambito;
