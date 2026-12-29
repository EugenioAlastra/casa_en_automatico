-- Pasar productos a una lista que ya los tiene: queda uno solo, con la cantidad sumada o la que eligió la persona.
do $$ declare v text; n text; a int; z int; begin
  v := pg_get_functiondef('privado.ejecutar_compras(public.personas,text,jsonb,timestamptz)'::regprocedure);
  a := strpos(v, '  elsif p_accion = ''mover_compra'' then'); z := strpos(v, '  elsif p_accion = ''editar_lista'' then');
  if a = 0 or z < a then raise exception 'mover'; end if;
  v := left(v, a - 1) || $n$  elsif p_accion = 'mover_compra' then
    if jsonb_typeof(d->'items') is distinct from 'array' or jsonb_array_length(d->'items') = 0 then return privado.no('Elegí qué productos'); end if;
    begin -- Si algo no se puede, no queda nada a medias.
      v_l := privado.lista(d, me.id);
      for x in select value j, nullif(left(trim(value->>'cantidad'), 90), '') q, nullif(left(trim(value->>'unidad'), 40), '') u from jsonb_array_elements(coalesce(d->'sumas', '[]')) loop
        select * into i from public.compra_items where id::text = x.j->>'item' and estado = 'pendiente' and d->'items' ? id::text for update;
        select * into i2 from public.compra_items where id::text = x.j->>'con' and estado = 'pendiente' and lista_id is not distinct from v_l for update;
        if i.id is null or i2.id is null or i.id = i2.id or i.producto_id <> i2.producto_id
          or concat_ws(' ', i.cantidad, i.unidad) || '|' || concat_ws(' ', i2.cantidad, i2.unidad) is distinct from x.j->>'vio' then raise exception 'La lista cambió recién. Fijate y probá de nuevo'; end if;
        update public.compra_items set estado = 'sacado', resuelto_en = p_en, resuelto_por = me.id where id = i.id;
        update public.compra_items set cantidad = x.q, unidad = x.u where id = i2.id;
        cambios := cambios || ((select coalesce(i2.texto, nombre) from public.productos where id = i2.producto_id) || coalesce(': ' || nullif(concat_ws(' ', x.q, x.u), ''), ''));
      end loop;
      select string_agg(lower(coalesce(a.texto, p.nombre)), ', ') into txt from public.compra_items a join public.productos p on p.id = a.producto_id
        where a.estado = 'pendiente' and d->'items' ? a.id::text and a.lista_id is distinct from v_l
          and exists (select 1 from public.compra_items b where b.producto_id = a.producto_id and b.estado = 'pendiente' and b.id <> a.id and (b.lista_id is not distinct from v_l or d->'items' ? b.id::text));
      if txt is not null then raise exception 'Ya está en la otra lista: %', txt; end if;
      update public.compra_items set lista_id = v_l where estado = 'pendiente' and d->'items' ? id::text and lista_id is distinct from v_l;
      get diagnostics n = row_count; n := n + cardinality(cambios);
      if n = 0 then raise exception 'No había nada para cambiar'; end if;
      if d ? 'nombre_lista' then update public.listas set nombre = nullif(left(trim(d->>'nombre_lista'), 40), '') where id = v_l and (fecha is not null or nullif(trim(d->>'nombre_lista'), '') is not null); end if;
    exception when raise_exception then return privado.no(sqlerrm); end;
    perform privado.programar_compras();
    txt := n || case when n = 1 then ' producto' else ' productos' end || ' a ' || privado.lista_txt(v_l) || case when cardinality(cambios) > 0 then '. Repetidos: ' || left(array_to_string(cambios, ', '), 400) else '' end;
    return privado.listo(privado.anotar(me.id, p_accion, 'compras', me.nombre || ' pasó ' || txt, p_en, 'editado', gen_random_uuid()::text), 'Listo, ' || txt);

$n$ || substr(v, z);
  n := replace(v, 'i public.compra_items;', 'i public.compra_items; i2 public.compra_items;'); if n = v then raise exception 'variable'; end if; v := n;
  n := replace(v, '''cantidad''), 40)', '''cantidad''), 90)'); if n = v then raise exception 'largo'; end if; execute n;
end $$;
revoke all on all functions in schema privado from public, anon, authenticated;
