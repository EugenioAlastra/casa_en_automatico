-- Lo que ya está en el carrito lo ven todos en el momento. No va al historial: queda registrado al finalizar la compra.
alter table public.compra_items add column carrito_por uuid references public.personas(id);
do $$ declare v text; n text; begin
  v := pg_get_functiondef('privado.ejecutar_etapa_3(public.personas,text,jsonb,timestamptz)'::regprocedure);
  n := replace(v, '''mover_compra'',', '''mover_compra'',''tildar'','); if n = v then raise exception 'etapa 3'; end if; execute n;
  v := pg_get_functiondef('privado.estado_compras()'::regprocedure);
  n := replace(v, '''lista_id'', i.lista_id,', '''lista_id'', i.lista_id, ''carrito_por'', i.carrito_por,'); if n = v then raise exception 'estado'; end if; execute n;
  v := pg_get_functiondef('privado.ejecutar_compras(public.personas,text,jsonb,timestamptz)'::regprocedure);
  n := replace(v, '  elsif p_accion = ''sacar_compra'' then', $n$  elsif p_accion = 'tildar' then
    if jsonb_typeof(d->'items') is distinct from 'array' then return privado.no('Elegí qué productos'); end if;
    update public.compra_items set carrito_por = case when (d->>'si')::boolean then me.id end where estado = 'pendiente' and d->'items' ? id::text and (carrito_por is not null) is distinct from (d->>'si')::boolean;
    return privado.listo(null, '');

  elsif p_accion = 'sacar_compra' then$n$); if n = v then raise exception 'tildar'; end if; v := n;
  n := replace(v, 'set estado = ''comprado'', resuelto_en = p_en,', 'set estado = ''comprado'', carrito_por = null, resuelto_en = p_en,'); if n = v then raise exception 'comprado'; end if; execute n;
end $$;
revoke all on all functions in schema privado from public, anon, authenticated;
