-- Listas de compras propias, con nombre y día opcionales: puede haber varias el mismo día.
create table public.listas (id uuid primary key default gen_random_uuid(), nombre text check (length(nombre) between 1 and 40), fecha date, creada_por uuid references public.personas(id), check (nombre is not null or fecha is not null));
alter table public.listas enable row level security;
revoke all on public.listas from anon, authenticated;
create trigger pulso_listas after insert or update or delete on public.listas for each statement execute function privado.latir_pulso();
alter table public.compra_items add column lista_id uuid references public.listas(id);
alter table public.compras add column lista_id uuid references public.listas(id);
insert into public.listas (fecha) select lista from public.compra_items where lista is not null union select lista from public.compras where lista is not null;
update public.compra_items i set lista_id = l.id from public.listas l where l.fecha = i.lista;
update public.compras c set lista_id = l.id from public.listas l where l.fecha = c.lista;

create function privado.lista_txt(p uuid) returns text language sql stable set search_path = '' as $$
  select coalesce((select coalesce(nombre, 'la lista') || coalesce(' del ' || privado.dia_txt(fecha), '') from public.listas where id = p), 'la lista general') $$;
-- Qué lista se eligió: vacío es la general; «nueva» la crea; un día usa la de ese día o la crea.
create function privado.lista(d jsonb, p uuid) returns uuid language plpgsql set search_path = '' as $$
declare k text := coalesce(d->>'lista', ''); n text; f date; v uuid; begin
  if k = '' then return null; end if;
  if k ~ '^[0-9a-f]{8}-[0-9a-f-]{27}$' then
    select id into v from public.listas where id = k::uuid;
    if v is null then raise exception 'Esa lista ya no está'; end if; return v; end if;
  begin f := case when k = 'nueva' then nullif(d->>'lista_fecha', '') else k end::date; exception when others then raise exception 'Revisá el día'; end;
  if k = 'nueva' then n := nullif(left(trim(d->>'lista_nombre'), 40), '');
    if n is null and f is null then raise exception 'Ponele un nombre o un día a la lista'; end if;
  else select l.id into v from public.listas l where l.fecha = f and exists (select 1 from public.compra_items i where i.lista_id = l.id and i.estado = 'pendiente') order by l.nombre nulls first limit 1;
    if v is not null then return v; end if; end if;
  if f < privado.hoy() or f > privado.hoy() + 730 then raise exception 'Elegí un día de hoy en adelante'; end if;
  insert into public.listas (nombre, fecha, creada_por) values (n, f, p) returning id into v; return v;
end $$;

do $$ declare v text; n text; pares text[][]; i int; a int; z int; elegir text := 'begin v_l := privado.lista(d, me.id); exception when raise_exception then return privado.no(sqlerrm); end;'; begin
  v := pg_get_functiondef('privado.ejecutar_etapa_3(public.personas,text,jsonb,timestamptz)'::regprocedure);
  n := replace(v, '''mover_compra'',', '''mover_compra'',''editar_lista'','); if n = v then raise exception 'etapa 3'; end if; execute n;

  v := pg_get_functiondef('privado.estado_compras()'::regprocedure);
  pares := array[['''lista'', i.lista,', '''lista'', (select fecha from public.listas where id = i.lista_id), ''lista_id'', i.lista_id,'],
    ['''sugerencias'',', '''listas'', (select coalesce(jsonb_agg(jsonb_build_object(''id'', l.id, ''nombre'', l.nombre, ''fecha'', l.fecha) order by l.fecha nulls last, l.nombre nulls first), ''[]'') from public.listas l where exists (select 1 from public.compra_items i where i.lista_id = l.id and i.estado = ''pendiente'')),
    ''sugerencias'','], ['and lista is null', 'and lista_id is null']];
  for i in 1..3 loop n := replace(v, pares[i][1], pares[i][2]); if n = v then raise exception 'estado %', i; end if; v := n; end loop; execute v;

  v := pg_get_functiondef('privado.programar_compras()'::regprocedure);
  n := replace(v, 'and lista is null', 'and lista_id is null'); if n = v then raise exception 'avisos'; end if; execute n;

  v := pg_get_functiondef('privado.ejecutar_compras(public.personas,text,jsonb,timestamptz)'::regprocedure);
  a := strpos(v, '    begin f := nullif(d->>''lista'''); z := strpos(v, '    for x in select value j, nullif(left(trim(value->>''nombre'')');
  if a = 0 or z < a then raise exception 'agregar'; end if;
  v := left(v, a - 1) || '    ' || elegir || E'\n' || substr(v, z);
  a := strpos(v, '  elsif p_accion = ''mover_compra'' then'); z := strpos(v, '  elsif p_accion = ''sacar_compra'' then');
  if a = 0 or z < a then raise exception 'mover'; end if;
  v := left(v, a - 1) || $n$  elsif p_accion = 'mover_compra' then
    if jsonb_typeof(d->'items') is distinct from 'array' or jsonb_array_length(d->'items') = 0 then return privado.no('Elegí qué productos'); end if;
    $n$ || elegir || $n$
    select string_agg(lower(coalesce(a.texto, p.nombre)), ', ') into txt from public.compra_items a join public.productos p on p.id = a.producto_id
      where a.estado = 'pendiente' and d->'items' ? a.id::text and a.lista_id is distinct from v_l
        and exists (select 1 from public.compra_items b where b.producto_id = a.producto_id and b.estado = 'pendiente' and b.id <> a.id and (b.lista_id is not distinct from v_l or d->'items' ? b.id::text));
    if txt is not null then return privado.no('Ya está en la otra lista: ' || txt); end if;
    update public.compra_items set lista_id = v_l where estado = 'pendiente' and d->'items' ? id::text and lista_id is distinct from v_l;
    get diagnostics n = row_count;
    if n = 0 then return privado.no('No había nada para cambiar'); end if;
    perform privado.programar_compras();
    txt := n || case when n = 1 then ' producto' else ' productos' end || ' a ' || privado.lista_txt(v_l);
    return privado.listo(privado.anotar(me.id, p_accion, 'compras', me.nombre || ' pasó ' || txt, p_en, 'editado', gen_random_uuid()::text), 'Listo, ' || txt);

  elsif p_accion = 'editar_lista' then
    begin select id into v_l from public.listas where id = (d->>'lista')::uuid; f := nullif(d->>'fecha', '')::date; exception when others then return privado.no('Revisá el día'); end;
    if v_l is null then return privado.no('Esa lista ya no está'); end if;
    txt := nullif(left(trim(d->>'nombre'), 40), '');
    if txt is null and f is null then return privado.no('Ponele un nombre o un día a la lista'); end if;
    if (f < privado.hoy() or f > privado.hoy() + 730) and f is distinct from (select fecha from public.listas where id = v_l) then return privado.no('Elegí un día de hoy en adelante'); end if;
    nombres := array[privado.lista_txt(v_l)];
    update public.listas set nombre = txt, fecha = f where id = v_l;
    return privado.listo(privado.anotar(me.id, p_accion, 'compras', me.nombre || ' cambió ' || nombres[1] || ': ahora es ' || privado.lista_txt(v_l), p_en, 'editado', v_l::text), 'Listo, ahora es ' || privado.lista_txt(v_l));

$n$ || substr(v, z);
  pares := array[
    ['cambios text[] := ''{}'';', 'cambios text[] := ''{}''; v_l uuid;'],
    ['(producto_id, lista, texto,', '(producto_id, lista_id, texto,'],
    ['select v, f, x.t,', 'select v, v_l, x.t,'],
    ['id <> i.id and lista is not distinct from i.lista)', 'id <> i.id and lista_id is not distinct from v_l)'],
    ['    v := privado.producto(txt, d->>''rubro''', '    v_l := i.lista_id; if d ? ''lista'' then ' || elegir || ' end if;
    v := privado.producto(txt, d->>''rubro'''],
    ['set producto_id = v, texto = txt,', 'set producto_id = v, lista_id = v_l, texto = txt,'],
    ['m := (d->>''total'')::numeric; f := nullif(d->>''lista'', '''')::date;', 'm := (d->>''total'')::numeric; ' || elegir],
    ['insert into public.compras (lista, en, persona_id, total, negocio) values (f,', 'insert into public.compras (lista_id, en, persona_id, total, negocio) values (v_l,'],
    ['lista = case when exists', 'lista_id = case when exists'], ['b.lista is null) then a.lista end', 'b.lista_id is null) then a.lista_id end'],
    ['b.lista is not distinct from a.lista)', 'b.lista_id is not distinct from a.lista_id)'],
    ['lista is not distinct from f', 'lista_id is not distinct from v_l']];
  for i in 1..12 loop n := replace(v, pares[i][1], pares[i][2]); if n = v then raise exception 'compras %', i; end if; v := n; end loop; execute v;
end $$;
drop index public.un_pendiente_por_producto;
create unique index un_pendiente_por_producto on public.compra_items (producto_id, coalesce(lista_id, '00000000-0000-0000-0000-000000000000'::uuid)) where estado = 'pendiente';
alter table public.compra_items drop column lista;
alter table public.compras drop column lista;
revoke all on all functions in schema privado from public, anon, authenticated;
