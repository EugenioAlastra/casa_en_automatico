-- Etapa 3: lista de compras compartida, sugerencias que aprenden y menú.
alter table public.personas add column avisa_compras boolean not null default true;
update public.personas set avisa_compras = false where nombre = 'Mamá';

create table public.productos (
  id uuid primary key default gen_random_uuid(),
  nombre text not null check (length(nombre) between 1 and 60),
  clave text not null unique, -- nombre normalizado: "Huevos" y "huevo" son lo mismo
  rubro text not null default 'Otros',
  basico boolean not null default false, -- sal, aceite: se revisa si hay antes de comprar
  cantidad text,
  callar_hasta date
);
create table public.compras (
  id uuid primary key default gen_random_uuid(),
  en timestamptz not null, persona_id uuid not null references public.personas(id),
  total numeric(14,2) check (total > 0), negocio text, anulada boolean not null default false
);
create table public.compra_items (
  id uuid primary key default gen_random_uuid(),
  producto_id uuid not null references public.productos(id),
  cantidad text, origen text not null default 'manual' check (origen in ('manual','habitual','menu')), motivo text,
  estado text not null default 'pendiente' check (estado in ('pendiente','comprado','sacado')),
  agregado_en timestamptz not null, agregado_por uuid references public.personas(id),
  resuelto_en timestamptz, resuelto_por uuid references public.personas(id),
  no_habia int not null default 0,
  compra_id uuid references public.compras(id)
);
create unique index un_pendiente_por_producto on public.compra_items (producto_id) where estado = 'pendiente';
create index items_comprados on public.compra_items (producto_id, resuelto_en) where estado = 'comprado';
create table public.turnos_compra (semana date primary key, persona_id uuid not null references public.personas(id), en timestamptz not null);
create table public.comidas (id uuid primary key default gen_random_uuid(), nombre text not null check (length(nombre) between 1 and 60), clave text not null unique, activa boolean not null default true);
create table public.comida_ingredientes (comida_id uuid references public.comidas(id) on delete cascade, producto_id uuid references public.productos(id), cantidad text, primary key (comida_id, producto_id));
create table public.menu (fecha date primary key, comida_id uuid not null references public.comidas(id));

do $$ declare t text; begin
  foreach t in array array['productos','compras','compra_items','turnos_compra','comidas','comida_ingredientes','menu'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('create trigger pulso_%1$s after insert or update or delete on public.%1$I for each statement execute function privado.latir_pulso()', t);
  end loop;
end $$;

create function privado.clave_producto(t text) returns text language sql immutable set search_path = '' as $$
  select string_agg(case when length(w) > 3 and right(w, 1) = 's' then left(w, -1) else w end, ' ' order by i)
  from unnest(string_to_array(trim(regexp_replace(translate(lower(t), 'áéíóúü', 'aeiouu'), '\s+', ' ', 'g')), ' ')) with ordinality x(w, i) $$;

-- La semana de compras va de jueves a miércoles.
create function privado.semana_compra(d date) returns date language sql immutable set search_path = '' as
$$ select d - ((extract(isodow from d)::int + 3) % 7) $$;

create function privado.producto(p_nombre text, p_rubro text, p_basico boolean) returns uuid language plpgsql set search_path = '' as $$
declare v uuid; n text := left(trim(p_nombre), 60); begin
  if coalesce(n, '') = '' then return null; end if;
  insert into public.productos (nombre, clave, rubro, basico) values (upper(left(n, 1)) || substr(n, 2), privado.clave_producto(n), coalesce(left(p_rubro, 30), 'Otros'), coalesce(p_basico, false))
    on conflict (clave) do nothing returning id into v;
  if v is null then select id into v from public.productos where clave = privado.clave_producto(n); end if;
  return v;
end $$;

-- Cada cuánto se compra: mediana de los últimos intervalos. Con menos de 3 compras no se saca ninguna conclusión.
create function privado.habitos() returns table (producto_id uuid, ultima date, cada int, veces int) language sql stable set search_path = '' as $$
  with dias as (select distinct i.producto_id, (i.resuelto_en at time zone 'America/Argentina/Mendoza')::date d from public.compra_items i where i.estado = 'comprado'),
  pasos as (select producto_id, d, d - lag(d) over w paso, row_number() over (partition by producto_id order by d desc) n from dias window w as (partition by producto_id order by d))
  select producto_id, max(d), greatest(1, round(percentile_cont(0.5) within group (order by paso) filter (where n <= 8)))::int, count(*)::int
  from pasos group by 1 having count(*) >= 3 $$;

create function privado.sugerencias() returns table (producto_id uuid, origen text, motivo text) language sql stable set search_path = '' as $$
  with h as (select * from privado.habitos()),
  fin as (select privado.hoy() + (7 - extract(isodow from privado.hoy())::int) d), -- domingo de esta semana
  todas as (
    select h.producto_id, 'habitual' origen, 'Se compra cada ' || case when h.cada = 1 then 'día' when h.cada between 6 and 8 then 'semana' when h.cada between 13 and 16 then '2 semanas' when h.cada between 27 and 33 then 'mes' else h.cada || ' días' end motivo, 2 orden
      from h, fin where h.ultima + h.cada <= fin.d
    union all
    select g.producto_id, 'menu', case when p.basico then 'Fijate si hay, para ' else 'Para ' end || lower(c.nombre) || ' del ' || privado.dia_txt(m.fecha), 1
      from public.menu m join public.comidas c on c.id = m.comida_id join public.comida_ingredientes g on g.comida_id = c.id join public.productos p on p.id = g.producto_id
      where m.fecha between privado.hoy() and privado.hoy() + 9
        and not exists (select 1 from public.compra_items i where i.producto_id = g.producto_id and i.estado = 'comprado' and i.resuelto_en > privado.ahora() - interval '5 days'))
  select distinct on (t.producto_id) t.producto_id, t.origen, t.motivo from todas t join public.productos p on p.id = t.producto_id
  where coalesce(p.callar_hasta, '-infinity') <= privado.hoy()
    and not exists (select 1 from public.compra_items i where i.producto_id = t.producto_id and i.estado = 'pendiente')
  order by t.producto_id, t.orden $$;

-- Completa los días sin comida, empezando por las que hace más que no se hacen.
create function privado.proponer_menu(p_desde date, p_dias int) returns int language plpgsql set search_path = '' as $$
declare f date; v uuid; n int := 0; begin
  if (select count(*) from public.comidas where activa) < 3 then return 0; end if;
  for f in select p_desde + i from generate_series(0, p_dias - 1) i loop
    continue when exists (select 1 from public.menu where fecha = f);
    select c.id into v from public.comidas c left join public.menu m on m.comida_id = c.id where c.activa
      group by c.id order by max(m.fecha) nulls first, md5(c.id::text || f) limit 1;
    insert into public.menu values (f, v); n := n + 1;
  end loop;
  return n;
end $$;

create function privado.programar_compras() returns void language plpgsql set search_path = '' as $$
declare d date := privado.hoy(); s date := privado.semana_compra(d); dow int := extract(isodow from d); x record; n int; t uuid; v_hecha boolean; v_t text; v_c text; h int; begin
  update public.avisos set estado = 'cancelado' where entidad = 'compras' and estado = 'pendiente';
  select count(*) into n from public.compra_items where estado = 'pendiente';
  if n = 0 and dow = 4 then select count(*) into n from privado.sugerencias(); end if;
  select persona_id into t from public.turnos_compra where semana = s;
  v_hecha := exists (select 1 from public.compras where not anulada and (en at time zone 'America/Argentina/Mendoza')::date >= s);
  if n = 0 or v_hecha then return; end if;
  if dow = 4 then v_t := 'La lista está lista'; v_c := '¿Quién compra este fin de semana?'; h := 19;
  elsif dow = 5 and t is null then v_t := '¿Quién compra?'; v_c := 'Todavía no se anotó nadie para este fin de semana.'; h := 19;
  elsif dow in (1, 3) then v_t := 'Falta hacer la compra'; v_c := 'Hay ' || n || case when n = 1 then ' producto' else ' productos' end || ' en la lista.'; h := 10;
  else return; end if;
  for x in select id from public.personas where activo and avisa_compras and (t is null or id = t) loop
    perform privado.poner_aviso(format('compras:%s:%s', d, x.id), x.id, 'compras', v_t, v_c, privado.a_las(d, h),
      case when t is null then '[{"id":"compro_yo","titulo":"Compro yo"},{"id":"ver","titulo":"Ver la lista"}]'::jsonb else '[{"id":"ver","titulo":"Ver la lista"}]'::jsonb end, '{}', 'compras', s::text);
  end loop;
end $$;

create function privado.ejecutar_compras(me public.personas, p_accion text, d jsonb, p_en timestamptz) returns jsonb language plpgsql set search_path = '' as $$
declare v_id bigint; v uuid; v_i uuid; ids uuid[] := '{}'; nombres text[] := '{}'; x record; s date := privado.semana_compra(privado.hoy());
  h public.historial; i public.compra_items; n int; m numeric; f date; txt text; c public.compras; begin

  if p_accion = 'agregar_compra' then
    if jsonb_typeof(d->'items') is distinct from 'array' or jsonb_array_length(d->'items') not between 1 and 60 then return privado.no('Escribí qué falta comprar'); end if;
    for x in select value j from jsonb_array_elements(d->'items') loop
      v := coalesce((x.j->>'producto')::uuid, privado.producto(x.j->>'nombre', x.j->>'rubro', (x.j->>'basico')::boolean));
      continue when v is null;
      insert into public.compra_items (producto_id, cantidad, origen, motivo, agregado_en, agregado_por)
        values (v, coalesce(nullif(left(trim(x.j->>'cantidad'), 30), ''), (select cantidad from public.productos where id = v)), coalesce(x.j->>'origen', 'manual'), left(x.j->>'motivo', 120), p_en, me.id)
        on conflict do nothing returning id into v_i;
      if v_i is null then
        if nullif(trim(x.j->>'cantidad'), '') is not null then update public.compra_items set cantidad = left(trim(x.j->>'cantidad'), 30) where producto_id = v and estado = 'pendiente'; end if;
      else ids := ids || v_i; nombres := nombres || (select nombre from public.productos where id = v); end if;
      if nullif(trim(x.j->>'cantidad'), '') is not null then update public.productos set cantidad = left(trim(x.j->>'cantidad'), 30) where id = v; end if;
      v_i := null;
    end loop;
    if cardinality(ids) = 0 then return privado.no('Ya estaba en la lista'); end if;
    txt := array_to_string(nombres, ', ');
    v_id := privado.anotar(me.id, p_accion, 'compras', me.nombre || ' agregó a la lista: ' || left(txt, 400), p_en, 'agregado', gen_random_uuid()::text, null, jsonb_build_object('items', ids), true);
    return privado.listo(v_id, case when cardinality(ids) = 1 then 'Listo, se agregó ' || lower(txt) else 'Listo, se agregaron ' || cardinality(ids) || ' productos' end);

  elsif p_accion = 'sacar_compra' then
    update public.compra_items set estado = 'sacado', resuelto_en = p_en, resuelto_por = me.id where id = (d->>'item')::uuid and estado = 'pendiente' returning * into i;
    if i.id is null then return privado.no('Ya no estaba en la lista'); end if;
    select lower(nombre) into txt from public.productos where id = i.producto_id;
    return privado.listo(privado.anotar(me.id, p_accion, 'compras', me.nombre || ' sacó de la lista: ' || txt, p_en, 'item', i.id::text, null, null, true), 'Listo, se sacó ' || txt);

  elsif p_accion = 'callar_sugerencia' then
    select coalesce((select cada from privado.habitos() where producto_id = (d->>'producto')::uuid), 7) into n;
    update public.productos set callar_hasta = privado.hoy() + least(greatest(n, 3), 30) where id = (d->>'producto')::uuid returning lower(nombre) into txt;
    if txt is null then return privado.no('No encontré ese producto'); end if;
    return privado.listo(privado.anotar(me.id, p_accion, 'compras', me.nombre || ' avisó que ya hay: ' || txt, p_en, 'producto', d->>'producto', null, '{}', true));

  elsif p_accion = 'cambiar_rubro' then
    update public.productos set rubro = left(d->>'rubro', 30) where id = (d->>'producto')::uuid and nullif(d->>'rubro', '') is not null returning lower(nombre) into txt;
    if txt is null then return privado.no('No encontré ese producto'); end if;
    return privado.listo(privado.anotar(me.id, p_accion, 'compras', me.nombre || ' pasó ' || txt || ' a ' || lower(d->>'rubro'), p_en, 'rubro', d->>'producto'));

  elsif p_accion = 'compro_yo' then
    insert into public.turnos_compra values (s, me.id, p_en) on conflict do nothing;
    if not found then return privado.no('Ya se anotó ' || (select privado.quien(persona_id, en) from public.turnos_compra where semana = s)); end if;
    v_id := privado.anotar(me.id, p_accion, 'compras', me.nombre || ' se anotó para comprar', p_en, 'turno', s::text, null, null, true);
    perform privado.programar_compras();
    return privado.listo(v_id, 'Listo, comprás vos');

  elsif p_accion = 'compra_hecha' then
    m := (d->>'total')::numeric;
    if m <= 0 or m > 1e9 then return privado.no('Revisá el total'); end if;
    select count(*) into n from public.compra_items where estado = 'pendiente' and not coalesce(d->'faltaron', '[]') ? id::text;
    if n = 0 and m is null then return privado.no('No hay nada para marcar como comprado'); end if;
    insert into public.compras (en, persona_id, total, negocio) values (p_en, me.id, m, nullif(left(trim(d->>'negocio'), 40), '')) returning * into c;
    update public.compra_items set no_habia = no_habia + 1 where estado = 'pendiente' and coalesce(d->'faltaron', '[]') ? id::text;
    -- Lo agregado después de una compra hecha sin internet no se da por comprado.
    update public.compra_items set estado = 'comprado', resuelto_en = p_en, resuelto_por = me.id, compra_id = c.id
      where estado = 'pendiente' and agregado_en <= p_en and not coalesce(d->'faltaron', '[]') ? id::text;
    get diagnostics n = row_count;
    v_id := privado.anotar(me.id, p_accion, 'compras', me.nombre || ' hizo la compra: ' || n || case when n = 1 then ' producto' else ' productos' end || coalesce(' en ' || c.negocio, ''), p_en, 'compra', c.id::text, m, '{}', true);
    perform privado.programar_compras();
    return privado.listo(v_id);

  -- ===== Menú =====
  elsif p_accion = 'guardar_comida' then
    txt := left(trim(d->>'nombre'), 60);
    if coalesce(txt, '') = '' then return privado.no('Escribí el nombre de la comida'); end if;
    v := (d->>'id')::uuid;
    begin
      if v is null then
        insert into public.comidas (nombre, clave) values (upper(left(txt, 1)) || substr(txt, 2), privado.clave_producto(txt))
          on conflict (clave) do update set activa = true returning id into v;
      else update public.comidas set nombre = upper(left(txt, 1)) || substr(txt, 2), clave = privado.clave_producto(txt) where id = v; end if;
    exception when unique_violation then return privado.no('Ya hay una comida con ese nombre');
    end;
    delete from public.comida_ingredientes where comida_id = v;
    for x in select value j from jsonb_array_elements(coalesce(d->'ingredientes', '[]')) limit 40 loop
      insert into public.comida_ingredientes select v, z, nullif(left(trim(x.j->>'cantidad'), 30), '') from privado.producto(x.j->>'nombre', x.j->>'rubro', (x.j->>'basico')::boolean) z where z is not null on conflict do nothing;
    end loop;
    return privado.listo(privado.anotar(me.id, p_accion, 'compras', me.nombre || ' guardó la comida: ' || lower(txt), p_en, 'comida', v::text));

  elsif p_accion = 'quitar_comida' then
    update public.comidas set activa = false where id = (d->>'id')::uuid and activa returning lower(nombre) into txt;
    if txt is null then return privado.no('Esa comida ya no estaba'); end if;
    delete from public.menu where comida_id = (d->>'id')::uuid and fecha >= privado.hoy();
    return privado.listo(privado.anotar(me.id, p_accion, 'compras', me.nombre || ' quitó la comida: ' || txt, p_en, 'comida', d->>'id', null, '{}', true));

  elsif p_accion = 'elegir_menu' then
    f := (d->>'fecha')::date; v := (d->>'comida')::uuid;
    if f is null or f not between privado.hoy() and privado.hoy() + 30 then return privado.no('Elegí un día de las próximas semanas'); end if;
    select comida_id into v_i from public.menu where fecha = f;
    if v is null then delete from public.menu where fecha = f;
    else insert into public.menu select f, id from public.comidas where id = v and activa on conflict (fecha) do update set comida_id = excluded.comida_id; end if;
    return privado.listo(privado.anotar(me.id, p_accion, 'compras', me.nombre || ' cambió el menú del ' || privado.dia_txt(f) || ': ' || coalesce((select lower(nombre) from public.comidas where id = v), 'sin comida'), p_en, 'menu', f::text, null, jsonb_build_object('comida', v_i), true));

  elsif p_accion = 'proponer_menu' then
    n := privado.proponer_menu(privado.hoy(), 7);
    if n = 0 then return privado.no(case when (select count(*) from public.comidas where activa) < 3 then 'Cargá al menos 3 comidas para armar el menú' else 'La semana ya está completa' end); end if;
    return privado.listo(privado.anotar(me.id, p_accion, 'compras', me.nombre || ' completó el menú de la semana', p_en), 'Listo, el menú está armado');

  -- ===== Deshacer =====
  elsif p_accion = 'deshacer' then
    select * into h from public.historial where id = (d->>'historial_id')::bigint;
    if not h.deshacible then return privado.no('Eso no se puede deshacer'); end if;
    if h.persona_id <> me.id and not me.es_admin then return privado.no('Eso lo hizo ' || privado.nombre(h.persona_id)); end if;
    if h.registrado_en < privado.ahora() - interval '24 hours' and not me.es_admin then return privado.no('Pasó más de un día. Pedile a ' || privado.nombre(privado.admin()) || ' que lo corrija'); end if;
    if exists (select 1 from public.historial where entidad = h.entidad and entidad_id = h.entidad_id and id > h.id and persona_id is not null) then return privado.no('Ya no se puede deshacer: hubo un cambio posterior'); end if;
    if h.entidad = 'agregado' then
      update public.compra_items set estado = 'sacado', resuelto_en = p_en, resuelto_por = me.id where estado = 'pendiente' and h.previo->'items' ? id::text;
      if not found then return privado.no('Eso ya no está en la lista'); end if;
    elsif h.entidad = 'item' then
      update public.compra_items a set estado = 'pendiente', resuelto_en = null, resuelto_por = null where id = h.entidad_id::uuid
        and not exists (select 1 from public.compra_items b where b.producto_id = a.producto_id and b.estado = 'pendiente');
    elsif h.entidad = 'compra' then
      update public.compras set anulada = true where id = h.entidad_id::uuid;
      update public.compra_items a set estado = case when exists (select 1 from public.compra_items b where b.producto_id = a.producto_id and b.estado = 'pendiente') then 'sacado' else 'pendiente' end,
        resuelto_en = null, resuelto_por = null, compra_id = null where compra_id = h.entidad_id::uuid;
    elsif h.entidad = 'turno' then delete from public.turnos_compra where semana = h.entidad_id::date;
    elsif h.entidad = 'producto' then update public.productos set callar_hasta = null where id = h.entidad_id::uuid;
    elsif h.entidad = 'comida' then update public.comidas set activa = true where id = h.entidad_id::uuid;
    elsif h.entidad = 'menu' then
      delete from public.menu where fecha = h.entidad_id::date;
      if h.previo->>'comida' is not null then insert into public.menu values (h.entidad_id::date, (h.previo->>'comida')::uuid); end if;
    end if;
    perform privado.programar_compras();
    return privado.listo(privado.anotar(me.id, 'deshacer', 'compras', me.nombre || ' deshizo: ' || h.texto, p_en, h.entidad, h.entidad_id, h.importe, null, false, jsonb_build_object('deshace', h.id)), 'Listo, quedó como antes');
  end if;
  return privado.no('No conozco esa acción');
end $$;

create function privado.estado_compras() returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'items', (select coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'producto', p.id, 'nombre', p.nombre, 'rubro', p.rubro, 'cantidad', i.cantidad, 'motivo', i.motivo, 'por', i.agregado_por, 'no_habia', i.no_habia > 0) order by p.nombre), '[]')
      from public.compra_items i join public.productos p on p.id = i.producto_id where i.estado = 'pendiente'),
    'sugerencias', (select coalesce(jsonb_agg(jsonb_build_object('producto', p.id, 'nombre', p.nombre, 'rubro', p.rubro, 'cantidad', p.cantidad, 'origen', s.origen, 'motivo', s.motivo) order by p.nombre), '[]')
      from privado.sugerencias() s join public.productos p on p.id = s.producto_id),
    'frecuentes', (select coalesce(jsonb_agg(z.nombre order by z.n desc, z.nombre), '[]') from (select p.nombre, count(i.id) n from public.productos p join public.compra_items i on i.producto_id = p.id
      where i.estado <> 'sacado' and not exists (select 1 from public.compra_items q where q.producto_id = p.id and q.estado = 'pendiente') group by p.id order by count(i.id) desc, p.nombre limit 12) z),
    'aprendiendo', not exists (select 1 from privado.habitos()),
    'semana', privado.semana_compra(privado.hoy()),
    'turno', (select persona_id from public.turnos_compra where semana = privado.semana_compra(privado.hoy())),
    'hecha', exists (select 1 from public.compras where not anulada and (en at time zone 'America/Argentina/Mendoza')::date >= privado.semana_compra(privado.hoy())),
    'compras', (select coalesce(jsonb_agg(to_jsonb(c) - 'anulada' || jsonb_build_object('productos', (select count(*) from public.compra_items i where i.compra_id = c.id)) order by c.en desc), '[]')
      from public.compras c where not anulada and en > privado.ahora() - interval '400 days'),
    'negocios', (select coalesce(jsonb_agg(z.negocio), '[]') from (select negocio from public.compras where negocio is not null and not anulada group by negocio order by count(*) desc limit 8) z),
    'comidas', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'nombre', c.nombre, 'ingredientes', (select coalesce(jsonb_agg(jsonb_build_object('nombre', p.nombre, 'cantidad', g.cantidad) order by p.nombre), '[]')
      from public.comida_ingredientes g join public.productos p on p.id = g.producto_id where g.comida_id = c.id)) order by c.nombre), '[]') from public.comidas c where c.activa),
    'menu', (select coalesce(jsonb_object_agg(m.fecha, m.comida_id), '{}') from public.menu m where m.fecha between privado.hoy() and privado.hoy() + 6)) $$;
