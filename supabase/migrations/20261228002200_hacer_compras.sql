-- Hacer las compras de a poco: se compra lo tildado y lo que falta queda en la misma lista, que sigue pendiente.
alter table public.compras add column parcial boolean not null default false;
do $$ declare v text; n text; pares text[][]; i int; begin
  v := pg_get_functiondef('privado.ejecutar_compras(public.personas,text,jsonb,timestamptz)'::regprocedure);
  pares := array[
    ['i2 public.compra_items;', 'i2 public.compra_items; faltan int;'],
    ['(not d ? ''lista'' or lista_id is not distinct from v_l)', '(case when d ? ''comprados'' then d->''comprados'' ? id::text else not d ? ''lista'' or lista_id is not distinct from v_l end)'],
    [', lista_id = case when exists (select 1 from public.compra_items b where b.producto_id = a.producto_id and b.estado = ''pendiente'' and b.lista_id is null) then a.lista_id end', ''],
    ['    v_id := privado.anotar(me.id, p_accion, ''compras'', me.nombre || '' hizo la compra: '' || n || case when n = 1 then '' producto'' else '' productos'' end || coalesce('' en '' || c.negocio, ''''),',
     '    select count(*) into faltan from public.compra_items where estado = ''pendiente'' and lista_id is not distinct from v_l and agregado_en <= p_en;
    update public.compras set parcial = faltan > 0 where id = c.id;
    v_id := privado.anotar(me.id, p_accion, ''compras'', me.nombre || '' hizo la compra: '' || n || case when n = 1 then '' producto'' else '' productos'' end || coalesce('' en '' || c.negocio, '''') || case when faltan > 0 then ''. Quedan '' || faltan || '' por comprar'' else '''' end,'],
    ['c.id::text, m, ''{}'', true);
    perform privado.programar_compras();
    return privado.listo(v_id);', 'c.id::text, m, ''{}'', true);
    perform privado.programar_compras();
    if faltan > 0 then return privado.listo(v_id, ''Listo. '' || case when faltan = 1 then ''Queda 1 producto'' else ''Quedan '' || faltan || '' productos'' end || '' por comprar''); end if;
    return privado.listo(v_id);']];
  for i in 1..5 loop n := replace(v, pares[i][1], pares[i][2]); if n = v then raise exception 'compras %', i; end if; v := n; end loop; execute v;
  -- Una compra a medias no da por hecha la de la semana.
  foreach n in array array['privado.estado_compras()', 'privado.programar_compras()'] loop
    v := pg_get_functiondef(n::regprocedure);
    if v not like '%where not anulada and lista_id is null and%' then raise exception '%', n; end if;
    execute replace(v, 'where not anulada and lista_id is null and', 'where not anulada and not parcial and lista_id is null and');
  end loop;
end $$;
revoke all on all functions in schema privado from public, anon, authenticated;
