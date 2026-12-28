-- Lista de compras en tres columnas (producto, cantidad y unidad). Cada una guarda el texto tal como se escribió.
alter table public.compra_items add column texto text, add column unidad text;
alter table public.productos add column unidad text;
-- Cada lista es un día. Sin día es la lista de siempre, la única con turno y recordatorios semanales.
alter table public.compra_items add column lista date;
alter table public.compras add column lista date;
drop index public.un_pendiente_por_producto;
create unique index un_pendiente_por_producto on public.compra_items (producto_id, coalesce(lista, '-infinity'::date)) where estado = 'pendiente';

do $$ declare v text; n text; pares text[][]; i int; begin
  v := pg_get_functiondef('privado.ejecutar_etapa_3(public.personas,text,jsonb,timestamptz)'::regprocedure);
  n := replace(v, '''agregar_compra'',''sacar_compra''', '''agregar_compra'',''editar_compra'',''mover_compra'',''sacar_compra''');
  if n = v then raise exception 'etapa 3'; end if; execute n;

  v := pg_get_functiondef('privado.estado_compras()'::regprocedure);
  pares := array[
    ['''nombre'', p.nombre, ''rubro'', p.rubro, ''cantidad'', i.cantidad,', '''nombre'', coalesce(i.texto, p.nombre), ''rubro'', p.rubro, ''cantidad'', i.cantidad, ''unidad'', i.unidad, ''lista'', i.lista,'],
    ['''cantidad'', p.cantidad,', '''cantidad'', p.cantidad, ''unidad'', p.unidad,'],
    ['from public.compras where not anulada and (en at time zone', 'from public.compras where not anulada and lista is null and (en at time zone']];
  for i in 1..3 loop n := replace(v, pares[i][1], pares[i][2]); if n = v then raise exception 'estado %', i; end if; v := n; end loop; execute v;

  v := pg_get_functiondef('privado.ejecutar_compras(public.personas,text,jsonb,timestamptz)'::regprocedure);
  i := strpos(v, '    for x in select value j from jsonb_array_elements(d->''items'') loop');
  if i = 0 or strpos(v, '  elsif p_accion = ''sacar_compra'' then') < i then raise exception 'compras'; end if;
  n := left(v, i - 1) || $n$    begin f := nullif(d->>'lista', '')::date; exception when others then return privado.no('Revisá el día'); end;
    if f < (p_en at time zone 'America/Argentina/Mendoza')::date or f > privado.hoy() + 730 then return privado.no('Elegí un día de hoy en adelante'); end if;
    for x in select value j, nullif(left(trim(value->>'nombre'), 60), '') t, nullif(left(trim(value->>'cantidad'), 40), '') q, nullif(left(trim(value->>'unidad'), 40), '') u from jsonb_array_elements(d->'items') loop
      v := coalesce((x.j->>'producto')::uuid, privado.producto(x.t, x.j->>'rubro', (x.j->>'basico')::boolean));
      continue when v is null;
      -- Lo que se escribe a mano queda como se escribió, también si la cantidad quedó vacía. Lo sugerido trae la última cantidad.
      insert into public.compra_items (producto_id, lista, texto, cantidad, unidad, origen, motivo, agregado_en, agregado_por)
        select v, f, x.t, case when z.usual then p.cantidad else x.q end, case when z.usual then p.unidad else x.u end, coalesce(x.j->>'origen', 'manual'), left(x.j->>'motivo', 120), p_en, me.id
        from public.productos p, lateral (select x.q is null and x.u is null and coalesce(x.j->>'origen', 'manual') <> 'manual' usual) z where p.id = v
        on conflict do nothing returning id into v_i;
      if v_i is not null then ids := ids || v_i; nombres := nombres || (select coalesce(x.t, nombre) from public.productos where id = v);
      elsif x.q is not null or x.u is not null then
        update public.compra_items set cantidad = x.q, unidad = x.u, texto = coalesce(x.t, texto) where producto_id = v and estado = 'pendiente' and lista is not distinct from f;
        cambios := cambios || ((select coalesce(x.t, nombre) from public.productos where id = v) || ': ' || concat_ws(' ', x.q, x.u));
      end if;
      if x.q is not null or x.u is not null then update public.productos set cantidad = x.q, unidad = x.u where id = v; end if;
      v_i := null;
    end loop;
    if cardinality(ids) = 0 and cardinality(cambios) = 0 then return privado.no('Ya estaba en la lista'); end if;
    if cardinality(cambios) > 0 then v_id := privado.anotar(me.id, 'editar_compra', 'compras', me.nombre || ' cambió en la lista: ' || left(array_to_string(cambios, ', '), 400), p_en, 'editado', gen_random_uuid()::text); end if;
    if cardinality(ids) = 0 then return privado.listo(null, 'Ya estaba en la lista. Ahora dice ' || array_to_string(cambios, ', ')); end if;
    txt := array_to_string(nombres, ', ');
    v_id := privado.anotar(me.id, p_accion, 'compras', me.nombre || ' agregó a la lista: ' || left(txt, 400), p_en, 'agregado', gen_random_uuid()::text, null, jsonb_build_object('items', ids), true);
    return privado.listo(v_id, case when cardinality(ids) = 1 then 'Listo, se agregó ' || lower(txt) else 'Listo, se agregaron ' || cardinality(ids) || ' productos' end
      || case when cardinality(cambios) > 0 then '. Ya estaba y se cambió ' || array_to_string(cambios, ', ') else '' end);

  elsif p_accion = 'editar_compra' then
    select * into i from public.compra_items where id = (d->>'item')::uuid and estado = 'pendiente' for update;
    if i.id is null then return privado.no('Ya no estaba en la lista'); end if;
    txt := nullif(left(trim(d->>'nombre'), 60), '');
    if txt is null then return privado.no('Escribí qué hay que comprar'); end if;
    v := privado.producto(txt, d->>'rubro', (d->>'basico')::boolean);
    if exists (select 1 from public.compra_items where producto_id = v and estado = 'pendiente' and id <> i.id and lista is not distinct from i.lista) then return privado.no('Eso ya está en la lista'); end if;
    update public.compra_items set producto_id = v, texto = txt, cantidad = nullif(left(trim(d->>'cantidad'), 40), ''), unidad = nullif(left(trim(d->>'unidad'), 40), '') where id = i.id returning * into i;
    update public.productos set cantidad = i.cantidad, unidad = i.unidad where id = v;
    txt := txt || coalesce(': ' || nullif(concat_ws(' ', i.cantidad, i.unidad), ''), '');
    return privado.listo(privado.anotar(me.id, p_accion, 'compras', me.nombre || ' cambió en la lista: ' || txt, p_en, 'editado', i.id::text), 'Listo. ' || txt);

  elsif p_accion = 'mover_compra' then
    begin f := nullif(d->>'lista', '')::date; exception when others then return privado.no('Revisá el día'); end;
    if f < privado.hoy() or f > privado.hoy() + 730 then return privado.no('Elegí un día de hoy en adelante'); end if;
    if jsonb_typeof(d->'items') is distinct from 'array' then return privado.no('Elegí qué productos'); end if;
    select string_agg(lower(coalesce(a.texto, p.nombre)), ', ') into txt from public.compra_items a join public.productos p on p.id = a.producto_id
      where a.estado = 'pendiente' and d->'items' ? a.id::text and a.lista is distinct from f
        and exists (select 1 from public.compra_items b where b.producto_id = a.producto_id and b.estado = 'pendiente' and b.id <> a.id and (b.lista is not distinct from f or d->'items' ? b.id::text));
    if txt is not null then return privado.no('Ya está en la otra lista: ' || txt); end if;
    update public.compra_items set lista = f where estado = 'pendiente' and d->'items' ? id::text and lista is distinct from f;
    get diagnostics n = row_count;
    if n = 0 then return privado.no('No había nada para cambiar'); end if;
    perform privado.programar_compras();
    txt := n || case when n = 1 then ' producto' else ' productos' end || case when f is null then ' a la lista sin fecha' else ' para el ' || privado.dia_txt(f) end;
    return privado.listo(privado.anotar(me.id, p_accion, 'compras', me.nombre || ' pasó ' || txt, p_en, 'editado', gen_random_uuid()::text), 'Listo, ' || txt);

$n$ || substr(v, strpos(v, '  elsif p_accion = ''sacar_compra'' then'));
  v := n; n := replace(v, 'nombres text[] := ''{}'';', 'nombres text[] := ''{}''; cambios text[] := ''{}'';');
  if n = v then raise exception 'variables'; end if; v := n;
  n := replace(v, 'select lower(nombre) into txt from public.productos where id = i.producto_id;', 'select lower(coalesce(i.texto, nombre)) into txt from public.productos where id = i.producto_id;');
  if n = v then raise exception 'sacar'; end if; v := n;
  -- «Compra hecha» cierra una sola lista. Lo que no había pasa a la lista sin fecha.
  pares := array[
    ['b.producto_id = a.producto_id and b.estado = ''pendiente'') then', 'b.producto_id = a.producto_id and b.estado = ''pendiente'' and b.lista is not distinct from a.lista) then'],
    ['b.producto_id = a.producto_id and b.estado = ''pendiente'');', 'b.producto_id = a.producto_id and b.estado = ''pendiente'' and b.lista is not distinct from a.lista);'],
    ['select count(*) into n from public.compra_items where estado = ''pendiente'' and not', 'select count(*) into n from public.compra_items where estado = ''pendiente'' and (not d ? ''lista'' or lista is not distinct from f) and not'],
    ['m := (d->>''total'')::numeric;', 'm := (d->>''total'')::numeric; f := nullif(d->>''lista'', '''')::date;'],
    ['insert into public.compras (en, persona_id, total, negocio) values (p_en, me.id, m,', 'insert into public.compras (lista, en, persona_id, total, negocio) values (f, p_en, me.id, m,'],
    ['update public.compra_items set no_habia = no_habia + 1 where estado = ''pendiente'' and', 'update public.compra_items a set no_habia = no_habia + 1, lista = case when exists (select 1 from public.compra_items b where b.producto_id = a.producto_id and b.estado = ''pendiente'' and b.lista is null) then a.lista end where estado = ''pendiente'' and (not d ? ''lista'' or lista is not distinct from f) and'],
    ['where estado = ''pendiente'' and agregado_en <= p_en and', 'where estado = ''pendiente'' and (not d ? ''lista'' or lista is not distinct from f) and agregado_en <= p_en and']];
  for i in 1..7 loop n := replace(v, pares[i][1], pares[i][2]); if n = v then raise exception 'compra hecha %', i; end if; v := n; end loop; execute v;

  v := pg_get_functiondef('privado.programar_compras()'::regprocedure);
  pares := array[['from public.compra_items where estado = ''pendiente''', 'from public.compra_items where estado = ''pendiente'' and lista is null'], ['from public.compras where not anulada and', 'from public.compras where not anulada and lista is null and']];
  for i in 1..2 loop n := replace(v, pares[i][1], pares[i][2]); if n = v then raise exception 'avisos %', i; end if; v := n; end loop; execute v;
end $$;
revoke all on all functions in schema privado from public, anon, authenticated;
