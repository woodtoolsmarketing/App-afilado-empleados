-- Rol nuevo: vendedor interno (inside sales). Son 2 personas que comparten el
-- código de vendedor '0'. El valor del enum va SOLO, en su propia migración:
-- un valor nuevo de enum no se puede USAR en la misma transacción en que se
-- agrega (lo que lo usa va en la migración siguiente).
alter type public.rol_usuario add value if not exists 'vendedor_interno';
