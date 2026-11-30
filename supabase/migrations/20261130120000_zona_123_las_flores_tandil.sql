-- Zona nueva 123 "Las Flores / Tandil / Azul / Tres Arroyos": la ruta del
-- centro-sur de la provincia que el Gestión agrupa como "L FLORES.RAUCH.TANDIL.
-- AZUL" (Tandil, Tres Arroyos, Necochea, Bahía Blanca, Balcarce, Rauch, Azul,
-- Benito Juárez, etc.). Eran ~285 clientes que quedaban sin zona (y deducían).
--
-- Acá sólo se agrega el mapeo del texto del Gestión -> 123 en la función. El
-- backfill de los clientes y la entrada en ZONAS (packages/compartido/src/zonas.ts)
-- van aparte. CREATE OR REPLACE: no cambia la firma, sólo el cuerpo.
create or replace function interno.codigo_zona_desde_gestion(txt text)
returns text
language plpgsql
immutable
as $function$
declare
  t text := upper(trim(regexp_replace(coalesce(txt, ''), '\s+', ' ', 'g')));
begin
  return case
    when t like 'ZONA CAPITAL%'      then '110'
    when t like 'ZONA NORTE%'        then '101'
    when t like 'ZONA OESTE%'        then '107'
    when t like 'ZONA SUR TITULAR%'  then '104'
    when t like 'ZONA SUR MITRE%'    then '102'
    when t like 'ZONA LA PLATA%'     then '103'
    when t like 'CORDOBA%'           then '137'
    when t like 'RIO IV%'            then '137'
    when t like 'LITORAL%'           then '150'
    when t like 'L FLORES%'          then '123'  -- Las Flores / Tandil / Azul / Tres Arroyos
    when t like 'ER,%' or t like 'ER.%' or t like 'ER %' then '136'
    when t like 'SALTA%'             then '146'
    when t like 'CHACO%'             then '151'
    when t like 'MDZA%'              then '126'
    when t like 'R5%'                then '130'
    when t like 'SANTA FE. C GOMEZ%' then '121'
    when t like 'SANTA FE%'          then '121'
    when t like 'ROSARIO%'           then '142'
    when t like 'SA ARECO%'          then '140'
    when t like 'CHIVILCOY%'         then '140'
    when t like 'EL VALLE%'          then '148'
    when t like 'MDP%'               then '122'
    when t like 'BB.%' or t like 'BB %' or t like 'BB-%' then '132'
    when t like 'BARILOCHE-ZAPALA%'  then '152'
    when t = 'BARILOCHE'             then '154'
    when t like 'PILAR%'             then '141'
    when t like 'ESPERANZA%'         then '149'
    when t like 'PARANA%'            then '143'
    when t like 'RTA2%'              then '120'
    when t like 'PTO MADRYN%'        then '147'
    when t like 'SM DEL MONTE%'      then '115'
    when t like 'CAÑUELAS%'          then '116'
    else null
  end;
end;
$function$;
