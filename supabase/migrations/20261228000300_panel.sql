-- Etapa 4: gastos sueltos, precios de tickets, inflación, clima y datos del panel. Etapa 5: producto elegido en el súper online.
alter table public.productos add column super_sku text check (super_sku ~ '^\d{1,12}$'), add column super_nombre text;
create table public.gastos (
  id uuid primary key default gen_random_uuid(), fecha date not null, nombre text not null check (length(nombre) between 1 and 60),
  categoria text not null check (categoria in ('servicios','agua','autos','expensas','patentes','comida','otros')),
  importe numeric(14,2) not null check (importe > 0), persona_id uuid references public.personas(id), lote uuid, huella text unique, anulado boolean not null default false);
create table public.compra_precios (
  id uuid primary key default gen_random_uuid(), compra_id uuid not null references public.compras(id), producto_id uuid not null references public.productos(id),
  texto text, importe numeric(14,2) not null check (importe > 0), cantidad numeric(10,3) not null default 1 check (cantidad > 0), unidad text);
create index precios_compra on public.compra_precios (compra_id);
create table public.ticket_alias (texto text primary key, producto_id uuid not null references public.productos(id));
create table public.ipc (mes date primary key, valor numeric not null);
create table public.clima (dia date primary key, media numeric not null);
create table public.presupuestos (categoria text primary key, importe numeric(14,2) not null check (importe > 0));
do $$ declare t text; begin
  foreach t in array array['gastos','compra_precios','ticket_alias','ipc','clima','presupuestos'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
  foreach t in array array['gastos','compra_precios','presupuestos'] loop
    execute format('create trigger pulso_%1$s after insert or update or delete on public.%1$I for each statement execute function privado.latir_pulso()', t);
  end loop;
end $$;

create function privado.guardar_precios(p_compra uuid, p_items jsonb) returns int language plpgsql set search_path = '' as $$
declare x record; v uuid; k text; n int := 0; m numeric; q numeric; begin
  delete from public.compra_precios where compra_id = p_compra;
  for x in select value j from jsonb_array_elements(coalesce(p_items, '[]')) limit 120 loop
    m := (x.j->>'importe')::numeric; q := coalesce((x.j->>'cantidad')::numeric, 1);
    continue when m is null or m <= 0 or m > 1e8 or q <= 0;
    v := privado.producto(x.j->>'nombre', x.j->>'rubro', false);
    continue when v is null;
    k := nullif(privado.clave_producto(left(x.j->>'texto', 80)), '');
    insert into public.compra_precios (compra_id, producto_id, texto, importe, cantidad, unidad) values (p_compra, v, left(x.j->>'texto', 80), m, q, nullif(left(x.j->>'unidad', 5), ''));
    if k is not null then insert into public.ticket_alias values (k, v) on conflict (texto) do update set producto_id = excluded.producto_id; end if;
    n := n + 1;
  end loop;
  return n;
end $$;

create function privado.ejecutar_panel(me public.personas, p_accion text, d jsonb, p_en timestamptz) returns jsonb language plpgsql set search_path = '' as $$
declare v uuid; m numeric; f date; txt text; x record; n int := 0; v_mal int := 0; v_lote uuid := gen_random_uuid(); h public.historial; c public.conceptos; cat text; begin
  if p_accion = 'agregar_gasto' then
    m := (d->>'importe')::numeric; f := coalesce((d->>'fecha')::date, privado.hoy()); txt := left(trim(d->>'nombre'), 60);
    if coalesce(txt, '') = '' then return privado.no('Escribí en qué se gastó'); end if;
    if m is null or m <= 0 or m > 1e9 then return privado.no('Revisá el importe'); end if;
    if f > privado.hoy() or f < privado.hoy() - 3650 then return privado.no('Revisá la fecha'); end if;
    insert into public.gastos (fecha, nombre, categoria, importe, persona_id) values (f, txt, coalesce(d->>'categoria', 'otros'), m, me.id) returning id into v;
    return privado.listo(privado.anotar(me.id, p_accion, 'pagos', me.nombre || ' agregó un gasto: ' || txt, p_en, 'gasto', v::text, m, '{}', true));

  elsif p_accion = 'importar_gastos' then
    if not me.es_admin then return privado.no('Eso lo hace ' || privado.nombre(privado.admin())); end if;
    for x in select value j from jsonb_array_elements(coalesce(d->'filas', '[]')) limit 3000 loop
      begin
        f := (x.j->>'fecha')::date; m := (x.j->>'importe')::numeric; txt := left(trim(x.j->>'nombre'), 60); cat := lower(coalesce(nullif(trim(x.j->>'categoria'), ''), 'otros'));
        if m is null or m <= 0 or f is null or f > privado.hoy() or coalesce(txt, '') = '' then raise exception 'fila'; end if;
        select * into c from public.conceptos where privado.clave_producto(nombre) = privado.clave_producto(txt) or id = lower(txt) limit 1;
        if c.id is not null and c.mensual then
          insert into public.pagos (clave, concepto_id, periodo, vence, importe, importe_confirmado, estado, pagado_en, consumo, consumo_unidad, detalle, creado_en)
            values (c.id || ':' || to_char(f, 'YYYY-MM'), c.id, date_trunc('month', f)::date, f, m, true, 'pagado', privado.a_las(f, 12), (x.j->>'consumo')::numeric, nullif(left(x.j->>'unidad', 5), ''), jsonb_build_object('lote', v_lote), privado.ahora()) on conflict (clave) do nothing;
        else
          insert into public.gastos (fecha, nombre, categoria, importe, persona_id, lote, huella) values (f, txt, coalesce(c.categoria, cat), m, me.id, v_lote, md5(f || '|' || lower(txt) || '|' || m)) on conflict (huella) do nothing;
        end if;
        if found then n := n + 1; end if;
      exception when others then v_mal := v_mal + 1;
      end;
    end loop;
    if n = 0 then return privado.no(case when v_mal > 0 then 'No entendí ninguna fila. Revisá las columnas' else 'Esos gastos ya estaban cargados' end); end if;
    return privado.listo(privado.anotar(me.id, p_accion, 'pagos', me.nombre || ' importó ' || n || ' gastos', p_en, 'lote', v_lote::text, null, '{}', true), 'Listo, se cargaron ' || n || case when v_mal > 0 then '. ' || v_mal || ' filas no se entendieron' else '' end);

  elsif p_accion = 'guardar_ticket' then
    v := (d->>'compra')::uuid; m := (d->>'total')::numeric;
    if m <= 0 or m > 1e9 then return privado.no('Revisá el total'); end if;
    update public.compras set total = coalesce(m, total), negocio = coalesce(nullif(left(trim(d->>'negocio'), 40), ''), negocio) where id = v and not anulada;
    if not found then return privado.no('No encontré esa compra'); end if;
    n := privado.guardar_precios(v, d->'precios');
    return privado.listo(privado.anotar(me.id, p_accion, 'compras', me.nombre || ' cargó un ticket' || case when n > 0 then ' con ' || n || ' precios' else '' end, p_en, 'ticket', v::text, m));

  elsif p_accion = 'elegir_super' then
    update public.productos set super_sku = d->>'sku', super_nombre = left(d->>'nombre', 120) where id = (d->>'producto')::uuid returning lower(nombre) into txt;
    if txt is null then return privado.no('No encontré ese producto'); end if;
    return privado.listo(privado.anotar(me.id, p_accion, 'compras', me.nombre || ' eligió para comprar por internet: ' || coalesce(left(d->>'nombre', 120), txt || ', ninguno'), p_en, 'super', d->>'producto'));

  elsif p_accion = 'guardar_presupuesto' then
    if not me.es_admin then return privado.no('Eso lo configura ' || privado.nombre(privado.admin())); end if;
    if nullif(d->>'importe', '') is null then delete from public.presupuestos where categoria = d->>'categoria';
    else insert into public.presupuestos values (d->>'categoria', (d->>'importe')::numeric) on conflict (categoria) do update set importe = excluded.importe; end if;
    return privado.listo(privado.anotar(me.id, p_accion, 'config', me.nombre || ' cambió el presupuesto de ' || (d->>'categoria'), p_en, null, null, (d->>'importe')::numeric));

  elsif p_accion = 'deshacer' then
    select * into h from public.historial where id = (d->>'historial_id')::bigint;
    if not h.deshacible then return privado.no('Eso no se puede deshacer'); end if;
    if h.persona_id <> me.id and not me.es_admin then return privado.no('Eso lo hizo ' || privado.nombre(h.persona_id)); end if;
    if h.registrado_en < privado.ahora() - interval '24 hours' and not me.es_admin then return privado.no('Pasó más de un día. Pedile a ' || privado.nombre(privado.admin()) || ' que lo corrija'); end if;
    if exists (select 1 from public.historial where entidad = h.entidad and entidad_id = h.entidad_id and id > h.id) then return privado.no('Eso ya se deshizo'); end if;
    if h.entidad = 'gasto' then update public.gastos set anulado = true where id = h.entidad_id::uuid;
    else delete from public.gastos where lote = h.entidad_id::uuid; delete from public.pagos where detalle->>'lote' = h.entidad_id; end if;
    return privado.listo(privado.anotar(me.id, 'deshacer', 'pagos', me.nombre || ' deshizo: ' || h.texto, p_en, h.entidad, h.entidad_id, h.importe, null, false, jsonb_build_object('deshace', h.id)), 'Listo, quedó como antes');
  end if;
  return privado.no('No conozco esa acción');
end $$;

alter function privado.ejecutar(public.personas, text, jsonb, timestamptz) rename to ejecutar_etapa_3;
create function privado.ejecutar(me public.personas, p_accion text, d jsonb, p_en timestamptz) returns jsonb language plpgsql set search_path = '' as $$
declare r jsonb; begin
  if p_accion in ('agregar_gasto','importar_gastos','guardar_ticket','elegir_super','guardar_presupuesto')
    or (p_accion = 'deshacer' and exists (select 1 from public.historial where id = (d->>'historial_id')::bigint and entidad in ('gasto','lote'))) then
    return privado.ejecutar_panel(me, p_accion, d, p_en);
  end if;
  r := privado.ejecutar_etapa_3(me, p_accion, d, p_en);
  if p_accion = 'compra_hecha' and (r->>'ok')::boolean and jsonb_typeof(d->'precios') = 'array' then
    perform privado.guardar_precios((select entidad_id::uuid from public.historial where id = (r->>'historial_id')::bigint), d->'precios');
  end if;
  return r;
end $$;

-- Inflación oficial y temperatura: las trae la función "avisos".
create function public.tareas_fuentes(p_ipc jsonb, p_clima jsonb, p_error text default null) returns jsonb language plpgsql security definer set search_path = '' as $$
declare n int; begin
  insert into public.ipc select date_trunc('month', (j->>'fecha')::date)::date, (j->>'valor')::numeric from jsonb_array_elements(coalesce(p_ipc, '[]')) j
    where (j->>'fecha')::date > privado.hoy() - 1200 and (j->>'valor')::numeric between -20 and 200 on conflict (mes) do update set valor = excluded.valor;
  insert into public.clima select (p_clima->'time'->>i)::date, (p_clima->'temperature_2m_mean'->>i)::numeric from generate_series(0, coalesce(jsonb_array_length(p_clima->'time'), 0) - 1) i
    where p_clima->'temperature_2m_mean'->>i is not null on conflict (dia) do update set media = excluded.media;
  insert into public.latidos values ('fuentes', privado.ahora(), p_error is null, p_error) on conflict (proceso) do update set ultimo = excluded.ultimo, ok = excluded.ok, detalle = excluded.detalle;
  if p_error is not null then perform privado.poner_aviso('falla:fuentes:' || date_trunc('month', privado.hoy())::date, privado.admin(), 'falla', 'No se actualizó la inflación o el clima', 'Las estadísticas siguen con el último dato guardado.', privado.ahora(), '[]', '{}', null, null, true); end if;
  select count(*) into n from public.clima;
  return jsonb_build_object('ipc', (select max(mes) from public.ipc), 'clima', (select max(dia) from public.clima), 'dias', n);
end $$;

alter function privado.diaria() rename to diaria_etapa_3;
create function privado.diaria() returns void language plpgsql set search_path = '' as $$
declare a date := (date_trunc('month', privado.hoy()) - interval '1 month')::date; begin
  perform privado.diaria_etapa_3();
  if extract(day from privado.hoy()) = 2 and (exists (select 1 from public.pagos where estado = 'pagado' and pagado_en >= privado.a_las(a, 0)) or exists (select 1 from public.gastos where fecha >= a and not anulado)) then
    perform privado.poner_aviso('resumen:' || to_char(a, 'YYYY-MM'), privado.admin(), 'resumen', 'Ya está el resumen de ' || privado.mes_txt(a), 'Lo más importante del mes, en tres líneas.', privado.a_las(privado.hoy(), 11), '[]', '{}', 'resumen', to_char(a, 'YYYY-MM'));
  end if;
end $$;

create function public.datos_panel() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare me public.personas := privado.yo(); d date := (date_trunc('month', privado.hoy()) - interval '36 months')::date; begin
  if me.id is null then raise exception 'Sin permiso' using errcode = '42501'; end if;
  return jsonb_build_object('hoy', privado.hoy(),
    'pagos', case when me.ve_importes then (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'concepto', p.concepto_id, 'periodo', p.periodo, 'vence', p.vence, 'estimado', p.vence_estimado, 'estado', p.estado,
        'importe', p.importe, 'firme', p.importe_confirmado, 'pagado', (p.pagado_en at time zone 'America/Argentina/Mendoza')::date, 'persona', p.pagado_por, 'consumo', p.consumo, 'unidad', p.consumo_unidad) order by p.periodo, p.vence), '[]')
      from public.pagos p where p.estado <> 'anulado' and p.periodo >= d) else '[]' end,
    'gastos', case when me.ve_importes then (select coalesce(jsonb_agg(jsonb_build_object('id', g.id, 'fecha', g.fecha, 'nombre', g.nombre, 'categoria', g.categoria, 'importe', g.importe, 'persona', g.persona_id)), '[]') from public.gastos g where not anulado and fecha >= d) else '[]' end,
    'compras', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'fecha', (c.en at time zone 'America/Argentina/Mendoza')::date, 'persona', c.persona_id, 'total', c.total, 'negocio', c.negocio) order by c.en), '[]') from public.compras c where not anulada and en >= d),
    'comprados', (select coalesce(jsonb_agg(jsonb_build_object('producto', p.nombre, 'rubro', p.rubro, 'fecha', (i.resuelto_en at time zone 'America/Argentina/Mendoza')::date, 'compra', i.compra_id)), '[]') from public.compra_items i join public.productos p on p.id = i.producto_id where i.estado = 'comprado' and i.resuelto_en >= d),
    'precios', (select coalesce(jsonb_agg(jsonb_build_object('producto', p.nombre, 'rubro', p.rubro, 'fecha', (c.en at time zone 'America/Argentina/Mendoza')::date, 'negocio', c.negocio, 'importe', x.importe, 'cantidad', x.cantidad, 'unidad', x.unidad, 'compra', c.id,
        'fuera', not exists (select 1 from public.compra_items i where i.compra_id = c.id and i.producto_id = x.producto_id)) order by c.en), '[]')
      from public.compra_precios x join public.compras c on c.id = x.compra_id join public.productos p on p.id = x.producto_id where not c.anulada and c.en >= d),
    'alias', (select coalesce(jsonb_object_agg(a.texto, p.nombre), '{}') from public.ticket_alias a join public.productos p on p.id = a.producto_id),
    'menu', (select coalesce(jsonb_agg(jsonb_build_object('fecha', m.fecha, 'comida', c.nombre)), '[]') from public.menu m join public.comidas c on c.id = m.comida_id where m.fecha between d and privado.hoy()),
    'ipc', (select coalesce(jsonb_object_agg(to_char(mes, 'YYYY-MM'), valor), '{}') from public.ipc),
    'clima', (select coalesce(jsonb_object_agg(dia, media), '{}') from public.clima where dia >= privado.hoy() - 800),
    'pedidos', (select coalesce(jsonb_agg(jsonb_build_object('pedida', q.pedida_en, 'cargada', q.cargada_en) order by q.cargada_en), '[]') from public.pedidos_agua q where q.cargada_en >= d),
    'cambios', (select coalesce(jsonb_agg((t.cambiados_en at time zone 'America/Argentina/Mendoza')::date order by t.cambiados_en), '[]') from public.tandas_bidones t where t.cambiados_en >= d),
    'tareas', (select coalesce(jsonb_agg(to_jsonb(z)), '[]') from (select to_char(h.en at time zone 'America/Argentina/Mendoza', 'YYYY-MM') mes, h.persona_id persona, h.accion, count(*) n from public.historial h
      where h.en >= d and h.tema <> 'config' and h.accion not in ('deshacer','abrio_pago','recordar_manana') and not exists (select 1 from public.historial s where s.accion = 'deshacer' and s.detalle->>'deshace' = h.id::text) group by 1, 2, 3) z),
    'toques', (select coalesce(jsonb_agg(to_jsonb(z)), '[]') from (select to_char(en at time zone 'America/Argentina/Mendoza', 'YYYY-MM') mes, persona_id persona, count(*) n from public.toques where en >= d group by 1, 2) z),
    'presupuestos', case when me.ve_importes then (select coalesce(jsonb_object_agg(categoria, importe), '{}') from public.presupuestos) else '{}' end);
end $$;

create or replace function privado.estado_compras() returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'items', (select coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'producto', p.id, 'nombre', p.nombre, 'rubro', p.rubro, 'cantidad', i.cantidad, 'motivo', i.motivo, 'por', i.agregado_por, 'no_habia', i.no_habia > 0, 'sku', p.super_sku) order by p.nombre), '[]')
      from public.compra_items i join public.productos p on p.id = i.producto_id where i.estado = 'pendiente'),
    'sugerencias', (select coalesce(jsonb_agg(jsonb_build_object('producto', p.id, 'nombre', p.nombre, 'rubro', p.rubro, 'cantidad', p.cantidad, 'origen', s.origen, 'motivo', s.motivo) order by p.nombre), '[]')
      from privado.sugerencias() s join public.productos p on p.id = s.producto_id),
    'frecuentes', (select coalesce(jsonb_agg(z.nombre order by z.n desc, z.nombre), '[]') from (select p.nombre, count(i.id) n from public.productos p join public.compra_items i on i.producto_id = p.id
      where i.estado <> 'sacado' and not exists (select 1 from public.compra_items q where q.producto_id = p.id and q.estado = 'pendiente') group by p.id order by count(i.id) desc, p.nombre limit 12) z),
    'aprendiendo', not exists (select 1 from privado.habitos()),
    'semana', privado.semana_compra(privado.hoy()),
    'turno', (select persona_id from public.turnos_compra where semana = privado.semana_compra(privado.hoy())),
    'hecha', exists (select 1 from public.compras where not anulada and (en at time zone 'America/Argentina/Mendoza')::date >= privado.semana_compra(privado.hoy())),
    'compras', (select coalesce(jsonb_agg(to_jsonb(c) - 'anulada' || jsonb_build_object('productos', (select count(*) from public.compra_items i where i.compra_id = c.id), 'con_precios', exists (select 1 from public.compra_precios x where x.compra_id = c.id)) order by c.en desc), '[]')
      from public.compras c where not anulada and en > privado.ahora() - interval '400 days'),
    'negocios', (select coalesce(jsonb_agg(z.negocio), '[]') from (select negocio from public.compras where negocio is not null and not anulada group by negocio order by count(*) desc limit 8) z),
    'comidas', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'nombre', c.nombre, 'ingredientes', (select coalesce(jsonb_agg(jsonb_build_object('nombre', p.nombre, 'cantidad', g.cantidad) order by p.nombre), '[]')
      from public.comida_ingredientes g join public.productos p on p.id = g.producto_id where g.comida_id = c.id)) order by c.nombre), '[]') from public.comidas c where c.activa),
    'menu', (select coalesce(jsonb_object_agg(m.fecha, m.comida_id), '{}') from public.menu m where m.fecha between privado.hoy() and privado.hoy() + 6)) $$;

-- Consumo de los límites gratuitos, para el administrador.
create or replace function public.estado_app() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare r jsonb := privado.estado_base(); begin
  if r is null then return null; end if;
  r := r || jsonb_build_object('compras', privado.estado_compras(), 'tope_aumento', coalesce(privado.conf('tope_aumento')::int, 15));
  if (r->'yo'->>'es_admin')::boolean then
    r := jsonb_set(r, '{admin,uso}', jsonb_build_object('mb', round(pg_database_size(current_database()) / 1048576.0),
      'avisos', (select count(*) from public.avisos where enviado_en >= privado.a_las(date_trunc('month', privado.hoy())::date, 0))));
  end if;
  return r;
end $$;

revoke all on all functions in schema privado from public, anon, authenticated;
revoke execute on function public.estado_app(), public.datos_panel(), public.tareas_fuentes(jsonb, jsonb, text) from public, anon, authenticated;
grant execute on function public.estado_app(), public.datos_panel() to authenticated;
grant execute on function public.tareas_fuentes(jsonb, jsonb, text) to service_role;
