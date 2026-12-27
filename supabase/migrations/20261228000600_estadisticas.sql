-- Datos para las estadísticas: días e impuestos de cada factura, recargos, cuotas que faltan y cambios anotados en casa.
alter table public.pagos add column dias int check (dias between 1 and 120), add column impuestos numeric(14,2) check (impuestos >= 0), add column recargo numeric(14,2) check (recargo >= 0);
alter table public.conceptos add column ultima_cuota date;
create table public.anotaciones (
  id uuid primary key default gen_random_uuid(), fecha date not null, texto text not null check (length(texto) between 1 and 60),
  concepto_id text not null references public.conceptos(id), persona_id uuid references public.personas(id), anulada boolean not null default false);
alter table public.anotaciones enable row level security;
revoke all on public.anotaciones from anon, authenticated;
create trigger pulso_anotaciones after insert or update or delete on public.anotaciones for each statement execute function privado.latir_pulso();

create or replace function privado.generar_pagos() returns void language plpgsql set search_path = '' as $$
declare c record; m date; begin
  for m in select (date_trunc('month', privado.hoy()) + make_interval(months => i))::date from generate_series(0, 1) i loop
    continue when m < coalesce(privado.conf('inicio')::date, m);
    for c in select * from public.conceptos where activo and mensual order by orden loop
      continue when m < c.desde_mes or m > c.ultima_cuota;
      perform privado.crear_pago(c.id, m, privado.dia_de(m, c.dia_vence), c.id || ':' || to_char(m, 'YYYY-MM'));
    end loop;
  end loop;
end $$;

-- Cuotas que faltan, contando la próxima sin pagar. Después de la última no se crean más pagos.
create function privado.poner_cuotas(p_id text, p_n int) returns void language plpgsql set search_path = '' as $$
declare v date; x record; begin
  select coalesce((select min(periodo) from public.pagos where concepto_id = p_id and estado = 'pendiente'), (select max(periodo) + interval '1 month' from public.pagos where concepto_id = p_id and estado = 'pagado'), date_trunc('month', privado.hoy()))::date into v;
  update public.conceptos set ultima_cuota = case when p_n is null then null else (v + make_interval(months => p_n - 1))::date end where id = p_id;
  for x in select p.id from public.pagos p join public.conceptos c on c.id = p.concepto_id where c.id = p_id and p.estado = 'pendiente' and p.periodo > c.ultima_cuota loop
    perform privado.cancelar_avisos('pago', x.id::text); delete from public.pagos where id = x.id; end loop;
  perform privado.generar_pagos();
end $$;

alter function privado.ejecutar(public.personas, text, jsonb, timestamptz) rename to ejecutar_pagos_previo;
create function privado.ejecutar(me public.personas, p_accion text, d jsonb, p_en timestamptz) returns jsonb language plpgsql set search_path = '' as $$
declare r jsonb; c public.conceptos; v uuid; n int; begin
  if p_accion in ('anotar_cambio','quitar_cambio') then
    if not me.ve_importes then return privado.no('No tenés permiso para los pagos'); end if;
    if p_accion = 'quitar_cambio' then
      update public.anotaciones set anulada = true where id = (d->>'id')::uuid and not anulada returning id into v;
      if v is null then return privado.no('Ya no estaba'); end if;
      return privado.listo(privado.anotar(me.id, p_accion, 'pagos', me.nombre || ' quitó un cambio anotado', p_en, 'anotacion', v::text));
    end if;
    select * into c from public.conceptos where id = d->>'concepto' and activo and tipo = 'factura';
    if c.id is null then return privado.no('Elegí en qué factura se tiene que notar'); end if;
    if coalesce(trim(d->>'texto'), '') = '' then return privado.no('Escribí qué cambiaron'); end if;
    if coalesce((d->>'fecha')::date, privado.hoy()) > privado.hoy() then return privado.no('Revisá la fecha'); end if;
    insert into public.anotaciones (fecha, texto, concepto_id, persona_id) values (coalesce((d->>'fecha')::date, privado.hoy()), left(trim(d->>'texto'), 60), c.id, me.id) returning id into v;
    return privado.listo(privado.anotar(me.id, p_accion, 'pagos', me.nombre || ' anotó un cambio en casa: ' || left(trim(d->>'texto'), 60), p_en, 'anotacion', v::text), 'Listo. En unos meses vas a ver si sirvió');
  end if;
  if d ? 'cuotas' then n := nullif(d->>'cuotas', '')::int; if n not between 1 and 600 then return privado.no('Revisá cuántas cuotas faltan'); end if; end if;
  if p_accion = 'cargar_factura' and ((d->>'dias')::numeric not between 1 and 120 or (d->>'impuestos')::numeric < 0 or (d->>'impuestos')::numeric > coalesce((d->>'importe')::numeric, 0) or (d->>'recargo')::numeric < 0) then
    return privado.no('Revisá los días, los impuestos o el recargo'); end if;
  r := privado.ejecutar_pagos_previo(me, p_accion, d, p_en);
  if not (r->>'ok')::boolean then return r; end if;
  if p_accion = 'cargar_factura' then
    update public.pagos set dias = case when d ? 'dias' then round((d->>'dias')::numeric) else dias end, impuestos = case when d ? 'impuestos' then (d->>'impuestos')::numeric else impuestos end, recargo = case when d ? 'recargo' then (d->>'recargo')::numeric else recargo end where id = (d->>'pago')::uuid;
  elsif p_accion in ('guardar_concepto','agregar_concepto') and d ? 'cuotas' then
    perform privado.poner_cuotas(coalesce(d->>'id', (select entidad_id from public.historial where id = (r->>'historial_id')::bigint)), n);
  end if;
  return r;
end $$;

-- La factura del correo también trae, cuando se puede leer, cuántos días cubre.
alter function privado.recibir_factura(jsonb) rename to recibir_factura_base;
create function privado.recibir_factura(f jsonb) returns text language plpgsql set search_path = '' as $$
declare r text := privado.recibir_factura_base(f); begin
  if r = 'cargada' and f->>'dias' ~ '^\d{1,3}$' and (f->>'dias')::int between 15 and 100 then
    update public.pagos set dias = (f->>'dias')::int where clave = (f->>'concepto') || ':' || left(f->>'vence', 7); end if;
  return r;
end $$;

create or replace function public.datos_panel() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare me public.personas := privado.yo(); d date := (date_trunc('month', privado.hoy()) - interval '36 months')::date; begin
  if me.id is null then raise exception 'Sin permiso' using errcode = '42501'; end if;
  return jsonb_build_object('hoy', privado.hoy(),
    'pagos', case when me.ve_importes then (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'concepto', p.concepto_id, 'periodo', p.periodo, 'vence', p.vence, 'estimado', p.vence_estimado, 'estado', p.estado,
        'importe', p.importe, 'firme', p.importe_confirmado, 'pagado', (p.pagado_en at time zone 'America/Argentina/Mendoza')::date, 'persona', p.pagado_por, 'consumo', p.consumo, 'unidad', p.consumo_unidad, 'dias', p.dias, 'impuestos', p.impuestos, 'recargo', p.recargo) order by p.periodo, p.vence), '[]')
      from public.pagos p where p.estado <> 'anulado' and p.periodo >= d) else '[]' end,
    'gastos', case when me.ve_importes then (select coalesce(jsonb_agg(jsonb_build_object('id', g.id, 'fecha', g.fecha, 'nombre', g.nombre, 'categoria', g.categoria, 'importe', g.importe, 'persona', g.persona_id)), '[]') from public.gastos g where not anulado and fecha >= d) else '[]' end,
    'compras', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'fecha', (c.en at time zone 'America/Argentina/Mendoza')::date, 'persona', c.persona_id, 'total', c.total, 'negocio', c.negocio) order by c.en), '[]') from public.compras c where not anulada and en >= d),
    'comprados', (select coalesce(jsonb_agg(jsonb_build_object('producto', p.nombre, 'rubro', p.rubro, 'fecha', (i.resuelto_en at time zone 'America/Argentina/Mendoza')::date, 'compra', i.compra_id)), '[]') from public.compra_items i join public.productos p on p.id = i.producto_id where i.estado = 'comprado' and i.resuelto_en >= d),
    'precios', (select coalesce(jsonb_agg(jsonb_build_object('producto', p.nombre, 'rubro', p.rubro, 'fecha', (c.en at time zone 'America/Argentina/Mendoza')::date, 'negocio', c.negocio, 'importe', x.importe, 'cantidad', x.cantidad, 'unidad', x.unidad, 'compra', c.id, 'texto', x.texto, 'sku', p.super_sku,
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
    'anotaciones', case when me.ve_importes then (select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'fecha', a.fecha, 'texto', a.texto, 'concepto', a.concepto_id) order by a.fecha), '[]') from public.anotaciones a where not a.anulada) else '[]' end,
    'presupuestos', case when me.ve_importes then (select coalesce(jsonb_object_agg(categoria, importe), '{}') from public.presupuestos) else '{}' end);
end $$;
revoke all on all functions in schema privado from public, anon, authenticated;
