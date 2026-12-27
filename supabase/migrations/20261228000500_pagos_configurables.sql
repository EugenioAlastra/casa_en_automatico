-- Cada pago avisa dentro de sus días y nunca antes. Los días se cambian en Configurar, donde también se agregan y eliminan pagos.
-- Gas y luz avisan además en el momento en que llega la factura. El camión, cuando lo traen. Patentes, con las fechas que se cargan.
alter table public.conceptos drop constraint conceptos_dia_vence_check, drop constraint conceptos_dia_hasta_check,
  add check (dia_vence between 1 and 31), add check (dia_hasta between 1 and 31),
  add column dia_desde int check (dia_desde between 1 and 31), -- primer día en que se avisa
  add column dias_admin int not null default 1 check (dias_admin between 0 and 20), -- con cuántos días de anticipación se entera el administrador
  add column desde_mes date;
alter table public.pagos add column avisa_desde date;
update public.conceptos set dias_aviso = '{1,0}' where mensual;
update public.conceptos c set dia_desde = v.d, dias_admin = v.a from (values ('gas', 1, 1), ('luz', 10, 1), ('expensas', 1, 3), ('camioneta', 7, 0), ('auto', 10, 0), ('bidones', 10, 1)) v(id, d, a) where c.id = v.id;
update public.conceptos set dia_vence = 10, dia_hasta = null, vence_estimado = false where id = 'expensas';
update public.pagos set vence = periodo + 9, vence_estimado = false where concepto_id = 'expensas' and estado = 'pendiente' and vence_estimado;

-- Día del mes; si el mes es más corto, el último.
create function privado.dia_de(p_mes date, p_dia int) returns date language sql immutable set search_path = '' as $$
  select least(p_mes + p_dia - 1, (p_mes + interval '1 month')::date - 1) $$;
create function privado.espera_factura(p public.pagos) returns boolean language sql stable set search_path = '' as $$
  select p.vence_estimado and not p.importe_confirmado and exists (select 1 from public.conceptos where id = p.concepto_id and tipo = 'factura') $$;

create or replace function privado.programar_pago(p_id uuid) returns void language plpgsql set search_path = '' as $$
declare p public.pagos; c public.conceptos; v date; n int; adm uuid := privado.admin(); x uuid; f date; v_llego boolean := false; v_desde date; begin
  perform privado.cancelar_avisos('pago', p_id::text);
  select * into p from public.pagos where id = p_id;
  if p.estado is distinct from 'pendiente' then return; end if;
  select * into c from public.conceptos where id = p.concepto_id;

  if c.tipo = 'debito' then
    f := privado.habil_anterior(p.vence); v_desde := least(privado.dia_de(p.periodo, coalesce(c.dia_desde, c.dia_vence)), f);
    update public.pagos set avisa_desde = v_desde where id = p.id;
    if p.saldo_ok_en is null then
      foreach v in array case when v_desde = f then array[f] else array[v_desde, f] end loop
        perform privado.poner_aviso(format('pago:%s:saldo:%s', p.id, v), c.responsable, 'saldo', c.nombre,
          format('El %s se debita: %s%s. Fijate que haya saldo en la cuenta del %s.', extract(day from p.vence)::int, privado.pesos(p.importe),
            case when p.importe is not null then ' (puede cambiar)' else '' end, coalesce(c.cuenta, 'banco')),
          privado.a_las(v, 9), '[{"id":"hay_saldo","titulo":"Hay saldo"}]', jsonb_build_object('pago', p.id), 'pago', p.id::text);
      end loop;
      v := greatest(f - c.dias_admin, v_desde);
      perform privado.poner_aviso(format('pago:%s:saldo_admin:%s', p.id, v), adm, 'saldo', c.nombre,
        'Nadie confirmó que haya saldo para el débito del ' || privado.dia_txt(p.vence) || '.',
        privado.a_las(v, 18), '[{"id":"hay_saldo","titulo":"Hay saldo"}]', jsonb_build_object('pago', p.id), 'pago', p.id::text);
    end if;
    perform privado.preguntar_debito(p, privado.habil_siguiente(p.vence) + 1);
    return;
  end if;

  if c.id = 'camion' then return; end if; -- nace con aviso inmediato y sigue con la repetición diaria

  -- Luz y gas: hasta que llegue la factura no hay nada para pagar. Recién ahí se avisa, y en el momento.
  if privado.espera_factura(p) then return; end if;
  if c.tipo = 'factura' then
    v_llego := not exists (select 1 from public.avisos where clave = format('pago:%s:llego', p.id) and estado in ('enviando','enviado','fallo'));
    perform privado.avisar_pago(p, format('pago:%s:llego', p.id), c.responsable, privado.ahora(), true);
  end if;
  -- Si vence en fin de semana o feriado, todo se adelanta al día hábil anterior.
  v := privado.habil_anterior(p.vence);
  if c.dia_desde is not null then
    v_desde := least(privado.dia_de(p.periodo, c.dia_desde), v);
    update public.pagos set avisa_desde = case when c.tipo = 'factura' then least(avisa_desde, v_desde, privado.hoy()) else v_desde end where id = p.id;
    -- El primer día, salvo que ya haya otro aviso para ese mismo día.
    if not (v - v_desde = any(c.dias_aviso)) and not (v_llego and v_desde = privado.hoy()) then
      perform privado.avisar_pago(p, format('pago:%s:desde:%s', p.id, v_desde), c.responsable, privado.a_las(v_desde, 10));
    end if;
    f := greatest(v - c.dias_admin, v_desde);
    if adm is distinct from coalesce(p.anotado, c.responsable) then
      perform privado.avisar_pago(p, format('pago:%s:admin:%s', p.id, f), adm, privado.a_las(f, case when f = v then 18 else 10 end));
    end if;
  end if;
  foreach n in array c.dias_aviso loop
    continue when n > 0 and (v - n < v_desde or (v_llego and v - n = privado.hoy()));
    if c.id = 'patentes' and p.anotado is null then
      for x in select id from public.personas where activo and avisa_patentes loop
        perform privado.avisar_pago(p, format('pago:%s:%s:%s:%s', p.id, n, v, x), x, privado.a_las(v - n, 10));
      end loop;
    else
      x := coalesce(p.anotado, c.responsable);
      perform privado.avisar_pago(p, format('pago:%s:%s:%s:%s', p.id, n, v, x), x, privado.a_las(v - n, case when n = 0 then 9 else 10 end));
      if n = 0 then perform privado.avisar_pago(p, format('pago:%s:0b:%s:%s', p.id, v, x), x, privado.a_las(v, 18)); end if;
    end if;
  end loop;
end $$;

create or replace function privado.diaria_base() returns void language plpgsql set search_path = '' as $$
declare p public.pagos; c public.conceptos; d date := privado.hoy(); adm uuid := privado.admin(); x uuid; begin
  perform privado.generar_pagos();
  perform privado.programar_bidones();
  for p in select * from public.pagos where estado = 'pendiente' and vence < d loop
    select * into c from public.conceptos where id = p.concepto_id;
    if c.tipo = 'debito' then
      if d > privado.habil_siguiente(p.vence) then perform privado.preguntar_debito(p, d); end if;
      continue;
    end if;
    if privado.espera_factura(p) then
      perform privado.poner_aviso(format('pago:%s:espera:%s', p.id, d), adm, 'revision', 'No llegó la factura de ' || lower(c.nombre),
        'Ya puede estar por vencer. Si la tenés, cargala en Configurar.', privado.a_las(d, 10), '[]', '{}', 'pago', p.id::text);
      continue;
    end if;
    x := coalesce(p.anotado, c.responsable);
    perform privado.avisar_pago(p, format('pago:%s:dia:%s', p.id, d), x, privado.a_las(d, 10));
    if adm is distinct from x and (c.id <> 'camion' or d >= p.vence + 2) then
      perform privado.avisar_pago(p, format('pago:%s:dia_admin:%s', p.id, d), adm, privado.a_las(d, 10));
    end if;
  end loop;
  if extract(month from d) = 2 and not exists (select 1 from public.pagos where concepto_id = 'patentes' and estado <> 'anulado' and extract(year from vence) = extract(year from d))
     and extract(day from d)::int in (1, 8, 15, 22) then
    perform privado.poner_aviso('patentes:consulta:' || d, adm, 'patentes', 'Fechas de las patentes',
      'Consultá las fechas de este año y cargalas en Configuración.', privado.a_las(d, 10));
  end if;
  delete from public.avisos where momento < privado.ahora() - interval '400 days';
end $$;

create or replace function privado.diaria_etapa_3() returns void language plpgsql set search_path = '' as $$
declare p record; begin
  perform privado.diaria_base();
  if extract(isodow from privado.hoy()) = 4 and privado.conf('menu_activo') = 'si' then
    if privado.proponer_menu(privado.hoy() + 1, 7) > 0 then perform privado.anotar(null, 'proponer_menu', 'compras', 'Se propuso el menú de la semana'); end if;
  end if;
  perform privado.programar_compras();
  -- Empezaron los días de pago y la factura no llegó.
  for p in select g.id, g.vence, c.nombre from public.pagos g join public.conceptos c on c.id = g.concepto_id where g.estado = 'pendiente' and c.tipo = 'factura' and not g.importe_confirmado and g.vence_estimado and g.vence = privado.hoy() loop
    perform privado.poner_aviso('sin_factura:' || p.id, privado.admin(), 'revision', 'No llegó la factura de ' || lower(p.nombre),
      'Puede vencer desde hoy. Si la tenés, cargala en Configurar.', privado.a_las(privado.hoy(), 10));
  end loop;
  if exists (select 1 from public.latidos where proceso = 'correo' and ultimo < privado.ahora() - interval '30 hours') then
    update public.latidos set ok = false, detalle = 'Hace más de un día que no se leen los correos' where proceso = 'correo';
    perform privado.poner_aviso('falla:correo:' || privado.hoy(), privado.admin(), 'falla', 'No se están leyendo los correos', 'Las facturas de luz y gas hay que cargarlas a mano hasta arreglarlo.', privado.a_las(privado.hoy(), 9));
  end if;
end $$;

create or replace function privado.crear_pago(p_concepto text, p_periodo date, p_vence date, p_clave text, p_pedido uuid default null) returns uuid
language plpgsql set search_path = '' as $$
declare c public.conceptos; v_id uuid; begin
  select * into c from public.conceptos where id = p_concepto;
  if not c.activo then return null; end if;
  insert into public.pagos as p (clave, concepto_id, periodo, vence, vence_estimado, importe, importe_confirmado, cuenta, pedido_id, creado_en)
  values (p_clave, c.id, p_periodo, p_vence, c.vence_estimado, c.importe, c.importe_fijo and c.importe is not null, c.cuenta, p_pedido, privado.ahora())
  on conflict (clave) do update set estado = 'pendiente' where p.estado = 'anulado' and p_pedido is not null
  returning id into v_id;
  if v_id is null then return null; end if;
  perform privado.anotar(null, 'pago_creado', 'pagos', c.nombre || ': se creó el pago de ' || privado.mes_txt(p_periodo), null, 'pago', v_id::text, c.importe);
  perform privado.programar_pago(v_id);
  return v_id;
end $$;

create or replace function privado.generar_pagos() returns void language plpgsql set search_path = '' as $$
declare c record; m date; begin
  for m in select (date_trunc('month', privado.hoy()) + make_interval(months => i))::date from generate_series(0, 1) i loop
    continue when m < coalesce(privado.conf('inicio')::date, m);
    for c in select * from public.conceptos where activo and mensual order by orden loop
      continue when m < c.desde_mes;
      perform privado.crear_pago(c.id, m, privado.dia_de(m, c.dia_vence), c.id || ':' || to_char(m, 'YYYY-MM'));
    end loop;
  end loop;
end $$;

create or replace function public.correo_sincronizar(p_clave text, p_facturas jsonb default null) returns jsonb language plpgsql security definer set search_path = '' as $$
declare r jsonb := '{}'; v_mails jsonb; f jsonb; begin
  if p_clave is null or p_clave is distinct from (select valor from privado.ajustes where clave = 'clave_correo') then raise exception 'Clave incorrecta' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(4200);
  if p_facturas is not null then
    if jsonb_typeof(p_facturas) <> 'array' or jsonb_array_length(p_facturas) > 50 then raise exception 'Formato incorrecto'; end if;
    for f in select value from jsonb_array_elements(p_facturas) loop r := r || jsonb_build_object(coalesce(f->>'id', '?'), privado.recibir_factura(f)); end loop;
    insert into public.latidos values ('correo', privado.ahora(), true, null) on conflict (proceso) do update set ultimo = excluded.ultimo, ok = true, detalle = null;
    perform privado.despachar();
    return jsonb_build_object('resultado', r);
  end if;
  -- Respaldo por correo: avisos de pago que no llegaron, o que vencen hoy y nadie respondió en 3 horas.
  with t as (
    update public.avisos a set respaldo_en = privado.ahora() from public.pagos p, public.personas x
    where a.respaldo_en is null and a.entidad = 'pago' and a.entidad_id = p.id::text and p.estado = 'pendiente' and x.id = a.para and x.email is not null
      and a.momento > privado.ahora() - interval '2 days'
      and (a.estado = 'fallo' or (a.estado = 'enviado' and a.respondido_en is null and a.enviado_en < privado.ahora() - interval '3 hours' and privado.habil_anterior(p.vence) <= privado.hoy() and not p.vence_estimado))
    returning x.email, p.id pago, a.titulo, a.cuerpo, a.momento)
  select coalesce(jsonb_agg(jsonb_build_object('para', email, 'asunto', titulo, 'texto', cuerpo)), '[]') into v_mails from (select distinct on (email, pago) * from t order by email, pago, momento desc) z;
  return jsonb_build_object('correos', v_mails, 'admin', (select email from public.personas where id = privado.admin()),
    'remitentes', (select coalesce(jsonb_object_agg(id, privado.conf('correo_' || id)), '{}') from public.conceptos where activo and tipo = 'factura'),
    'cron_ok', coalesce((select ok and ultimo > privado.ahora() - interval '150 minutes' from public.latidos where proceso = 'cada_hora'), false),
    -- Solo se revisa cada 4 horas cuando se está esperando una factura.
    'seguido', exists (select 1 from public.pagos p join public.conceptos c on c.id = p.concepto_id where c.tipo = 'factura' and p.estado = 'pendiente' and not p.importe_confirmado and p.vence between privado.hoy() - 10 and privado.hoy() + 12));
end $$;

-- ---------- Agregar, cambiar y eliminar pagos ----------
create function privado.ejecutar_conceptos(me public.personas, p_accion text, d jsonb, p_en timestamptz) returns jsonb language plpgsql set search_path = '' as $$
declare c public.conceptos; r jsonb; x record; v_nombre text := nullif(trim(d->>'nombre'), ''); v_tipo text := d->>'tipo'; v_id text; m date;
  v_desde int := nullif(d->>'desde', '')::int; v_hasta int := nullif(d->>'hasta', '')::int; v_admin int := nullif(d->>'dias_admin', '')::int; n numeric := (d->>'importe')::numeric; begin
  if not me.es_admin then return privado.no('Eso lo configura ' || privado.nombre(privado.admin())); end if;
  if v_nombre is not null and (length(v_nombre) > 40 or exists (select 1 from public.conceptos where activo and lower(nombre) = lower(v_nombre) and id is distinct from d->>'id')) then
    return privado.no('Ya hay un pago con ese nombre, o es muy largo'); end if;
  if v_desde not between 1 and 31 or v_hasta not between 1 and 31 or v_admin not between 0 and 20 then return privado.no('Los días van del 1 al 31'); end if;
  if v_desde > v_hasta then return privado.no('El primer día no puede ser posterior al vencimiento'); end if;
  if p_accion <> 'agregar_concepto' then
    select * into c from public.conceptos where id = d->>'id';
    if c.id is null then return privado.no('No encontré ese pago'); end if;
  end if;

  if p_accion = 'agregar_concepto' then
    if v_nombre is null or v_desde is null or v_hasta is null then return privado.no('Faltan el nombre o las fechas'); end if;
    if v_tipo not in ('transferencia','factura','aprobacion','debito','presencial') or v_tipo is null then return privado.no('Elegí cómo se paga'); end if;
    if coalesce(d->>'categoria', '') not in ('servicios','agua','autos','expensas','patentes','otros') then return privado.no('Elegí una categoría'); end if;
    v_id := 'p' || substr(md5(gen_random_uuid()::text), 1, 8); m := date_trunc('month', privado.hoy())::date;
    if privado.dia_de(m, v_hasta) < privado.hoy() then m := (m + interval '1 month')::date; end if; -- este mes ya pasó
    insert into public.conceptos (id, nombre, tipo, categoria, mensual, dia_desde, dia_vence, dia_hasta, vence_estimado, dias_aviso, dias_admin, desde_mes, importe, importe_fijo, alias, titular, cuenta, permite_efectivo, responsable, orden)
    values (v_id, v_nombre, v_tipo, d->>'categoria', true, v_desde, case when v_tipo = 'factura' then v_desde else v_hasta end, case when v_tipo = 'factura' then v_hasta end, v_tipo = 'factura', '{1,0}', coalesce(v_admin, 1), m,
      case when v_tipo <> 'factura' then n end, v_tipo = 'transferencia', nullif(trim(d->>'alias'), ''), nullif(trim(d->>'titular'), ''), nullif(trim(d->>'cuenta'), ''), coalesce((d->>'permite_efectivo')::boolean, false),
      coalesce((d->>'responsable')::uuid, me.id), (select max(orden) + 1 from public.conceptos));
    if n is not null and v_tipo <> 'factura' then insert into public.precios_historial (concepto_id, importe, desde, persona_id) values (v_id, n, p_en, me.id); end if;
    perform privado.generar_pagos();
    return privado.listo(privado.anotar(me.id, p_accion, 'config', me.nombre || ' agregó un pago: ' || v_nombre, p_en, 'configuracion', v_id, n), 'Listo, se agregó ' || v_nombre);

  elsif p_accion = 'eliminar_concepto' then
    if not c.activo then return privado.no('Ese pago ya estaba eliminado'); end if;
    update public.conceptos set activo = false where id = c.id;
    for x in update public.pagos set estado = 'anulado' where concepto_id = c.id and estado = 'pendiente' returning id loop perform privado.cancelar_avisos('pago', x.id::text); end loop;
    return privado.listo(privado.anotar(me.id, p_accion, 'config', me.nombre || ' eliminó un pago: ' || c.nombre, p_en, 'configuracion', c.id), 'Listo, se eliminó. El historial queda guardado');

  elsif p_accion = 'recuperar_concepto' then
    if c.activo then return privado.no('Ese pago ya está en la lista'); end if;
    if exists (select 1 from public.conceptos where activo and lower(nombre) = lower(c.nombre)) then return privado.no('Ya hay otro pago con ese nombre'); end if;
    m := date_trunc('month', privado.hoy())::date;
    if c.mensual and privado.dia_de(m, coalesce(c.dia_hasta, c.dia_vence)) < privado.hoy() then m := (m + interval '1 month')::date; end if;
    update public.conceptos set activo = true, desde_mes = case when mensual then m end where id = c.id;
    for x in update public.pagos set estado = 'pendiente' where concepto_id = c.id and estado = 'anulado' and (case when c.mensual then periodo >= m else vence >= privado.hoy() end) returning id loop perform privado.programar_pago(x.id); end loop;
    perform privado.generar_pagos();
    return privado.listo(privado.anotar(me.id, p_accion, 'config', me.nombre || ' volvió a agregar un pago: ' || c.nombre, p_en, 'configuracion', c.id), 'Listo, volvió a la lista');
  end if;

  -- guardar_concepto: alias, importe y responsable como siempre, más nombre y días.
  if not c.activo then return privado.no('Ese pago está eliminado'); end if;
  if c.mensual and coalesce(v_desde, c.dia_desde) > coalesce(v_hasta, c.dia_hasta, c.dia_vence) then return privado.no('El primer día no puede ser posterior al vencimiento'); end if;
  update public.conceptos set nombre = coalesce(v_nombre, nombre), dias_admin = coalesce(v_admin, dias_admin) where id = c.id;
  if c.mensual then
    update public.conceptos set dia_desde = coalesce(v_desde, dia_desde), dia_vence = case when tipo = 'factura' then coalesce(v_desde, dia_vence) else coalesce(v_hasta, dia_vence) end,
      dia_hasta = case when tipo = 'factura' then coalesce(v_hasta, dia_hasta) end where id = c.id;
    -- Los pagos ya creados se corren, salvo los que tienen una fecha propia (de la factura o cargada a mano).
    update public.pagos p set vence = privado.dia_de(p.periodo, k.dia_vence) from public.conceptos k where k.id = c.id and p.concepto_id = c.id and p.estado = 'pendiente'
      and p.vence = privado.dia_de(p.periodo, c.dia_vence) and (c.tipo <> 'factura' or p.vence_estimado);
  end if;
  return privado.ejecutar_panel_previo(me, p_accion, d - 'dia_vence', p_en);
end $$;

alter function privado.ejecutar(public.personas, text, jsonb, timestamptz) rename to ejecutar_panel_previo;
create function privado.ejecutar(me public.personas, p_accion text, d jsonb, p_en timestamptz) returns jsonb language plpgsql set search_path = '' as $$
declare x record; r jsonb; begin
  if p_accion in ('agregar_concepto','eliminar_concepto','recuperar_concepto','guardar_concepto') then return privado.ejecutar_conceptos(me, p_accion, d, p_en); end if;
  if p_accion = 'guardar_ajustes' and me.es_admin then -- el correo de cada factura, también de las agregadas
    for x in select e.key, trim(e.value) v from jsonb_each_text(d) e join public.conceptos c on c.tipo = 'factura' and e.key in ('correo_' || c.id, 'enlace_' || c.id) loop
      insert into public.config values (x.key, nullif(x.v, '')) on conflict (clave) do update set valor = excluded.valor; d := d - x.key;
    end loop;
  end if;
  r := privado.ejecutar_panel_previo(me, p_accion, d, p_en);
  -- Confirmar el cambio de bidones no adelanta el aviso de pago: sale en sus días.
  update public.avisos a set estado = 'cancelado' from public.pagos p where a.estado = 'pendiente' and a.clave = format('pago:%s:entrega', p.id) and p.concepto_id = 'bidones' and p.avisa_desde > privado.hoy();
  return r;
end $$;

create or replace function public.estado_app() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare r jsonb := privado.estado_base(); begin
  if r is null then return null; end if;
  r := r || jsonb_build_object('compras', privado.estado_compras(), 'tope_aumento', coalesce(privado.conf('tope_aumento')::int, 15),
    'eliminados', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'nombre', nombre, 'tipo', tipo, 'categoria', categoria, 'orden', orden, 'responsable', responsable) order by orden), '[]') from public.conceptos where not activo));
  if (r->'yo'->>'es_admin')::boolean then
    r := jsonb_set(r, '{admin,uso}', jsonb_build_object('mb', round(pg_database_size(current_database()) / 1048576.0),
      'avisos', (select count(*) from public.avisos where enviado_en >= privado.a_las(date_trunc('month', privado.hoy())::date, 0))));
  end if;
  return r;
end $$;
revoke all on all functions in schema privado from public, anon, authenticated;

update public.avisos set estado = 'cancelado' where estado = 'pendiente' and clave like 'sin_factura:%';

do $$ declare v uuid; begin
  for v in select id from public.pagos where estado = 'pendiente' loop perform privado.programar_pago(v); end loop;
end $$;
