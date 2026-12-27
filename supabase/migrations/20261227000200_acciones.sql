-- Acciones de la familia. Una sola puerta de entrada: public.hacer().

create function privado.listo(p_id bigint, p_mensaje text default 'Listo, quedó registrado') returns jsonb language sql immutable set search_path = '' as
$$ select jsonb_build_object('ok', true, 'mensaje', p_mensaje, 'historial_id', p_id) $$;
create function privado.no(p_mensaje text) returns jsonb language sql immutable set search_path = '' as
$$ select jsonb_build_object('ok', false, 'mensaje', p_mensaje) $$;
create function privado.quien(p uuid, t timestamptz) returns text language sql stable set search_path = '' as
$$ select privado.nombre(p) || ' (' || privado.dia_txt((t at time zone 'America/Argentina/Mendoza')::date) || ', ' || to_char(t at time zone 'America/Argentina/Mendoza', 'HH24:MI') || ')' $$;

create function privado.cambiar_precio(p_concepto text, p_importe numeric, p_persona uuid) returns void language plpgsql set search_path = '' as $$
begin
  if p_importe is not distinct from (select importe from public.conceptos where id = p_concepto) then return; end if;
  update public.conceptos set importe = p_importe where id = p_concepto;
  insert into public.precios_historial (concepto_id, importe, desde, persona_id) values (p_concepto, p_importe, privado.ahora(), p_persona);
end $$;

create function privado.aplicar_importe(p_concepto text, p_importe numeric, p_persona uuid) returns void language plpgsql set search_path = '' as $$
declare v uuid; begin
  perform privado.cambiar_precio(p_concepto, p_importe, p_persona);
  -- Los pagos que todavía no se hicieron pasan al importe nuevo.
  for v in update public.pagos set importe = p_importe,
      importe_confirmado = p_importe is not null and (select importe_fijo from public.conceptos where id = p_concepto)
    where concepto_id = p_concepto and estado = 'pendiente' returning id loop
    perform privado.programar_pago(v);
  end loop;
end $$;

create function privado.ejecutar(me public.personas, p_accion text, d jsonb, p_en timestamptz) returns jsonb
language plpgsql set search_path = '' as $$
declare
  p public.pagos; c public.conceptos; q public.pedidos_agua; t public.tandas_bidones; h public.historial;
  v_id bigint; v uuid; n numeric; f date; txt text; r jsonb; medio_v text; x record;
begin
  -- ===== Bidones =====
  if p_accion = 'se_acabo' then
    select * into t from public.tandas_bidones where estado in ('acabo','afuera');
    if t.estado = 'acabo' then return privado.no('Ya lo avisó ' || privado.quien(t.acabo_por, t.acabo_en)); end if;
    if t.estado = 'afuera' then return privado.no('Los bidones ya están afuera: los sacó ' || privado.quien(t.afuera_por, t.afuera_en)); end if;
    insert into public.tandas_bidones (estado, fecha_prevista, acabo_en, acabo_por)
      values ('acabo', privado.reparto_util(), p_en, me.id) returning * into t;
    delete from public.repartos_salteados where fecha = t.fecha_prevista;
    v_id := privado.anotar(me.id, p_accion, 'agua', me.nombre || ' avisó que se acabó el agua de los bidones', p_en, 'tanda', t.id::text, null, null, true);
    perform privado.programar_bidones();
    return privado.listo(v_id, 'Listo. Hay que sacarlos el ' || privado.dia_txt(t.fecha_prevista));

  elsif p_accion = 'ya_saque' then
    select * into t from public.tandas_bidones where estado in ('acabo','afuera');
    if t.estado = 'afuera' then return privado.no('Ya los sacó ' || privado.quien(t.afuera_por, t.afuera_en)); end if;
    r := case when t.id is not null then to_jsonb(t) end;
    if t.id is null then
      insert into public.tandas_bidones (estado, fecha_prevista, afuera_en, afuera_por)
        values ('afuera', privado.reparto_util(), p_en, me.id) returning * into t;
    else
      update public.tandas_bidones set estado = 'afuera', afuera_en = p_en, afuera_por = me.id, fecha_prevista = privado.reparto_util() where id = t.id returning * into t;
    end if;
    -- Si se marcó después de las 08:00 de un día de reparto, igual se pregunta esa tarde.
    if privado.es_reparto(privado.hoy()) and (p_en at time zone 'America/Argentina/Mendoza')::time < '18:00' then
      update public.tandas_bidones set fecha_prevista = privado.hoy() where id = t.id;
    end if;
    v_id := privado.anotar(me.id, p_accion, 'agua', me.nombre || ' sacó los bidones vacíos', p_en, 'tanda', t.id::text, null, r, true);
    perform privado.programar_bidones();
    return privado.listo(v_id);

  elsif p_accion = 'no_hace_falta' then
    f := coalesce((d->>'fecha')::date, privado.reparto_util());
    if exists (select 1 from public.tandas_bidones where estado = 'acabo') then return privado.no('Alguien avisó que se acabó el agua: hay que sacarlos'); end if;
    insert into public.repartos_salteados values (f, me.id) on conflict do nothing;
    if not found then return privado.no('Ya estaba avisado'); end if;
    v_id := privado.anotar(me.id, p_accion, 'agua', me.nombre || ' avisó que no hace falta sacar bidones el ' || privado.dia_txt(f), p_en, 'reparto', f::text, null, null, true);
    perform privado.programar_bidones();
    return privado.listo(v_id);

  elsif p_accion in ('ya_cambiaron','no_paso') then
    select * into t from public.tandas_bidones where estado = 'afuera';
    if t.id is null then
      select * into t from public.tandas_bidones where estado = 'cambiados' order by cambiados_en desc limit 1;
      if t.id is not null then return privado.no('Ya lo confirmó ' || privado.quien(t.cambiados_por, t.cambiados_en)); end if;
      return privado.no('No hay bidones afuera');
    end if;
    r := to_jsonb(t);
    perform privado.cancelar_avisos('tanda', t.id::text);
    if p_accion = 'no_paso' then
      update public.tandas_bidones set estado = 'acabo', fecha_prevista = privado.proximo_reparto(privado.hoy() + 1),
        acabo_en = coalesce(acabo_en, p_en), acabo_por = coalesce(acabo_por, me.id), afuera_en = null, afuera_por = null where id = t.id returning * into t;
      v_id := privado.anotar(me.id, p_accion, 'agua', me.nombre || ' avisó que el repartidor no pasó', p_en, 'tanda', t.id::text, null, r, true);
      perform privado.programar_bidones();
      return privado.listo(v_id, 'Listo. Quedó para el ' || privado.dia_txt(t.fecha_prevista));
    end if;
    update public.tandas_bidones set estado = 'cambiados', cambiados_en = p_en, cambiados_por = me.id where id = t.id;
    v_id := privado.anotar(me.id, p_accion, 'agua', me.nombre || ' confirmó que cambiaron los bidones', p_en, 'tanda', t.id::text, null, r, true);
    perform privado.programar_bidones();
    -- El pago es uno por mes. Se avisa en el primer cambio, sin esperar la boleta.
    select * into p from public.pagos where clave = 'bidones:' || to_char(privado.hoy(), 'YYYY-MM') and estado = 'pendiente';
    if p.id is not null then
      select * into c from public.conceptos where id = 'bidones';
      perform privado.avisar_pago(p, format('pago:%s:entrega', p.id), c.responsable, privado.ahora(), true);
    end if;
    return privado.listo(v_id);

  -- ===== Cisterna =====
  elsif p_accion = 'cisterna_baja' then
    select * into q from public.pedidos_agua where estado in ('baja','pedida');
    if q.estado = 'baja' then return privado.no('Ya lo avisó ' || privado.quien(q.baja_por, q.baja_en)); end if;
    if q.estado = 'pedida' then return privado.no('El camión ya lo pidió ' || privado.quien(q.pedida_por, q.pedida_en)); end if;
    insert into public.pedidos_agua (baja_en, baja_por) values (p_en, me.id) returning * into q;
    v_id := privado.anotar(me.id, p_accion, 'agua', me.nombre || ' avisó que la cisterna está baja', p_en, 'pedido', q.id::text, null, null, true);
    perform privado.programar_pedido(q.id);
    return privado.listo(v_id, 'Listo. Ya se avisó para que pidan el camión');

  elsif p_accion = 'agua_pedida' then
    select * into q from public.pedidos_agua where estado in ('baja','pedida');
    if q.id is null then return privado.no('No hay ningún pedido de agua pendiente'); end if;
    if q.estado = 'pedida' then return privado.no('Ya lo pidió ' || privado.quien(q.pedida_por, q.pedida_en)); end if;
    if not me.es_admin and me.id is distinct from privado.conf('responsable_cisterna')::uuid then return privado.no('El camión lo pide ' || privado.nombre(privado.conf('responsable_cisterna')::uuid)); end if;
    update public.pedidos_agua set estado = 'pedida', pedida_en = p_en, pedida_por = me.id where id = q.id;
    v_id := privado.anotar(me.id, p_accion, 'agua', me.nombre || ' pidió el camión de agua', p_en, 'pedido', q.id::text, null, to_jsonb(q), true);
    perform privado.programar_pedido(q.id);
    return privado.listo(v_id);

  elsif p_accion = 'ya_cargaron' then
    select * into q from public.pedidos_agua where estado in ('baja','pedida');
    if q.id is null then
      select * into q from public.pedidos_agua where estado = 'cargada' order by cargada_en desc limit 1;
      return privado.no(case when q.id is null then 'No hay ningún pedido de agua pendiente' else 'Ya lo confirmó ' || privado.quien(q.cargada_por, q.cargada_en) end);
    end if;
    update public.pedidos_agua set estado = 'cargada', cargada_en = p_en, cargada_por = me.id where id = q.id;
    v_id := privado.anotar(me.id, p_accion, 'agua', me.nombre || ' confirmó que cargaron la cisterna', p_en, 'pedido', q.id::text, null, to_jsonb(q), true);
    perform privado.programar_pedido(q.id);
    v := privado.crear_pago('camion', date_trunc('month', privado.hoy())::date, privado.hoy(), 'camion:' || q.id, q.id);
    if v is not null then
      select * into p from public.pagos where id = v;
      select * into c from public.conceptos where id = 'camion';
      perform privado.avisar_pago(p, format('pago:%s:entrega', v), c.responsable, privado.ahora(), true);
    end if;
    return privado.listo(v_id);

  -- ===== Pagos =====
  elsif p_accion in ('pagado','efectivo','recordar_manana','hay_saldo','debito_si','debito_no','voy_yo','abrio_pago') then
    select * into p from public.pagos where id = (d->>'pago')::uuid;
    if p.id is null then return privado.no('No encontré ese pago'); end if;
    select * into c from public.conceptos where id = p.concepto_id;
    if not (me.ve_importes or c.tipo = 'presencial') then return privado.no('No tenés permiso para los pagos'); end if;
    if p.estado = 'pagado' then return privado.no('Ya lo marcó como pagado ' || privado.quien(p.pagado_por, p.pagado_en)); end if;
    if p.estado = 'anulado' then return privado.no('Ese pago se anuló'); end if;

    if p_accion = 'abrio_pago' then
      return privado.listo(privado.anotar(me.id, p_accion, 'pagos', me.nombre || ' abrió el pago: ' || c.nombre, p_en, 'intento', p.id::text));
    elsif p_accion = 'recordar_manana' then
      if privado.hoy() + 1 > p.vence and not p.vence_estimado then return privado.no('No se puede dejar para mañana: vence hoy'); end if;
      perform privado.avisar_pago(p, format('pago:%s:rec:%s', p.id, privado.hoy() + 1), me.id, privado.a_las(privado.hoy() + 1, 10));
      return privado.listo(privado.anotar(me.id, p_accion, 'pagos', me.nombre || ' pidió que le recuerden mañana: ' || c.nombre, p_en, 'intento', p.id::text), 'Listo, te lo recuerdo mañana');
    elsif p_accion = 'hay_saldo' then
      update public.pagos set saldo_ok_en = p_en, saldo_ok_por = me.id where id = p.id;
      txt := me.nombre || ' confirmó que hay saldo: ' || c.nombre;
    elsif p_accion = 'voy_yo' then
      if p.anotado is not null then return privado.no('Ya se anotó ' || privado.nombre(p.anotado)); end if;
      update public.pagos set anotado = me.id where id = p.id;
      txt := me.nombre || ' se anotó para ir a pagar: ' || c.nombre;
    elsif p_accion = 'debito_no' then
      v_id := privado.anotar(me.id, p_accion, 'pagos', me.nombre || ' avisó que no se debitó: ' || c.nombre, p_en, 'intento', p.id::text, p.importe);
      for x in select distinct i id from unnest(array[c.responsable, privado.admin()]) i loop
        perform privado.poner_aviso(format('pago:%s:nodebito:%s:%s', p.id, privado.hoy(), x.id), x.id, 'debito', c.nombre,
          'No se debitó la cuota. Hay que revisar la cuenta del ' || coalesce(c.cuenta, 'banco') || '.', privado.ahora(), '[]', jsonb_build_object('pago', p.id), 'pago', p.id::text, true);
      end loop;
      return privado.listo(v_id, 'Listo. Les avisé a los dos');
    else
      if p_accion = 'efectivo' and not c.permite_efectivo then return privado.no('Este pago no se hace en efectivo'); end if;
      if c.tipo = 'debito' and privado.hoy() < p.vence then return privado.no('Todavía no llegó el día del débito'); end if;
      n := coalesce((d->>'importe')::numeric, p.importe);
      medio_v := case when p_accion = 'efectivo' then 'efectivo' when c.tipo = 'debito' then 'debito' when c.tipo = 'aprobacion' then 'aprobacion'
        when c.tipo = 'presencial' then 'presencial' when c.tipo = 'factura' then 'enlace' else 'mercado_pago' end;
      update public.pagos set estado = 'pagado', pagado_en = p_en, pagado_por = me.id, medio = medio_v, importe = n,
        importe_confirmado = n is not null where id = p.id;
      perform privado.cancelar_avisos('pago', p.id::text);
      update public.conceptos set cobro_cambio = null where id = c.id;
      if n is not null and c.mensual then perform privado.cambiar_precio(c.id, n, me.id); end if;
      txt := case p_accion when 'debito_si' then me.nombre || ' confirmó el débito: ' when 'efectivo' then me.nombre || ' pagó en efectivo: '
        else me.nombre || case when c.tipo = 'aprobacion' then ' aprobó: ' else ' pagó: ' end end || c.nombre;
      return privado.listo(privado.anotar(me.id, p_accion, 'pagos', txt, p_en, 'pago', p.id::text, n, to_jsonb(p), true, jsonb_build_object('medio', medio_v, 'cuenta', c.cuenta)));
    end if;
    v_id := privado.anotar(me.id, p_accion, 'pagos', txt, p_en, 'pago', p.id::text, null, to_jsonb(p), true);
    perform privado.programar_pago(p.id);
    return privado.listo(v_id);

  elsif p_accion = 'cambiar_importe' then
    if not me.ve_importes then return privado.no('No tenés permiso para los pagos'); end if;
    n := (d->>'importe')::numeric;
    if n is null or n <= 0 or n > 1e9 then return privado.no('Escribí un importe mayor que cero'); end if;
    select * into c from public.conceptos where id = d->>'concepto';
    if c.id is null then return privado.no('No encontré ese pago'); end if;
    if c.tipo <> 'transferencia' and not me.es_admin then return privado.no('Ese importe lo cambia ' || privado.nombre(privado.admin())); end if;
    if n = c.importe then return privado.no('Ese ya es el importe actual'); end if;
    v_id := privado.anotar(me.id, p_accion, 'pagos', me.nombre || ' cambió el importe: ' || c.nombre, p_en, 'concepto', c.id, n,
      jsonb_build_object('importe', c.importe), true, jsonb_build_object('antes', c.importe, 'ahora', n));
    perform privado.aplicar_importe(c.id, n, me.id);
    return privado.listo(v_id, 'Listo. De ahora en más usamos ' || privado.pesos(n));

  -- ===== Deshacer =====
  elsif p_accion = 'deshacer' then
    select * into h from public.historial where id = (d->>'historial_id')::bigint;
    if h.id is null or not h.deshacible then return privado.no('Eso no se puede deshacer'); end if;
    if h.persona_id <> me.id and not me.es_admin then return privado.no('Eso lo hizo ' || privado.nombre(h.persona_id)); end if;
    if h.registrado_en < privado.ahora() - interval '24 hours' and not me.es_admin then return privado.no('Pasó más de un día. Pedile a ' || privado.nombre(privado.admin()) || ' que lo corrija'); end if;
    if exists (select 1 from public.historial where entidad = h.entidad and entidad_id = h.entidad_id and id > h.id and persona_id is not null) then
      return privado.no('Ya no se puede deshacer: hubo un cambio posterior'); end if;
    begin
      if h.entidad = 'tanda' then
        perform privado.cancelar_avisos('tanda', h.entidad_id);
        if h.previo is null then update public.tandas_bidones set estado = 'cancelada' where id = h.entidad_id::uuid;
        else
          t := jsonb_populate_record(null::public.tandas_bidones, h.previo);
          update public.tandas_bidones set estado = t.estado, fecha_prevista = t.fecha_prevista, acabo_en = t.acabo_en, acabo_por = t.acabo_por,
            afuera_en = t.afuera_en, afuera_por = t.afuera_por, cambiados_en = t.cambiados_en, cambiados_por = t.cambiados_por where id = t.id;
        end if;
        if h.accion = 'ya_cambiaron' then
          update public.avisos set estado = 'cancelado' where estado = 'pendiente' and clave like 'pago:%:entrega' and datos->>'pago' in
            (select id::text from public.pagos where concepto_id = 'bidones' and estado = 'pendiente');
        end if;
        perform privado.programar_bidones();
      elsif h.entidad = 'reparto' then
        delete from public.repartos_salteados where fecha = h.entidad_id::date;
        perform privado.programar_bidones();
      elsif h.entidad = 'pedido' then
        if h.accion = 'ya_cargaron' then
          select * into p from public.pagos where pedido_id = h.entidad_id::uuid;
          if p.estado = 'pagado' then return privado.no('El camión ya figura como pagado'); end if;
          update public.pagos set estado = 'anulado' where id = p.id;
          perform privado.cancelar_avisos('pago', p.id::text);
        end if;
        if h.previo is null then update public.pedidos_agua set estado = 'cancelada' where id = h.entidad_id::uuid;
        else
          q := jsonb_populate_record(null::public.pedidos_agua, h.previo);
          update public.pedidos_agua set estado = q.estado, pedida_en = q.pedida_en, pedida_por = q.pedida_por, cargada_en = q.cargada_en, cargada_por = q.cargada_por where id = q.id;
        end if;
        perform privado.programar_pedido(h.entidad_id::uuid);
      elsif h.entidad = 'pago' then
        p := jsonb_populate_record(null::public.pagos, h.previo);
        update public.pagos set estado = p.estado, pagado_en = p.pagado_en, pagado_por = p.pagado_por, medio = p.medio, importe = p.importe,
          importe_confirmado = p.importe_confirmado, saldo_ok_en = p.saldo_ok_en, saldo_ok_por = p.saldo_ok_por, anotado = p.anotado where id = p.id;
        perform privado.programar_pago(p.id);
      elsif h.entidad = 'concepto' then
        perform privado.aplicar_importe(h.entidad_id, (h.previo->>'importe')::numeric, me.id);
      else return privado.no('Eso no se puede deshacer');
      end if;
    exception when unique_violation then return privado.no('Ya no se puede deshacer: hay otra tarea en curso');
    end;
    return privado.listo(privado.anotar(me.id, 'deshacer', h.tema, me.nombre || ' deshizo: ' || h.texto, p_en, h.entidad, h.entidad_id, h.importe,
      null, false, jsonb_build_object('deshace', h.id)), 'Listo, quedó como antes');
  end if;

  -- ===== Solo administrador =====
  if not me.es_admin then return privado.no('Eso lo configura ' || privado.nombre(privado.admin())); end if;

  if p_accion = 'cargar_factura' then
    select * into p from public.pagos where id = (d->>'pago')::uuid and estado = 'pendiente';
    if p.id is null then return privado.no('Ese pago ya no está pendiente'); end if;
    select * into c from public.conceptos where id = p.concepto_id;
    if coalesce(d->>'enlace', '') <> '' and d->>'enlace' !~ '^https://[^/\s]+' then return privado.no('El enlace tiene que empezar con https://'); end if;
    update public.pagos set importe = (d->>'importe')::numeric, importe_confirmado = (d->>'importe') is not null,
      vence = coalesce((d->>'vence')::date, vence), vence_estimado = case when (d->>'vence') is null then vence_estimado else false end,
      enlace = nullif(d->>'enlace', ''), consumo = (d->>'consumo')::numeric, consumo_unidad = nullif(d->>'consumo_unidad', '') where id = p.id;
    v_id := privado.anotar(me.id, p_accion, 'pagos', me.nombre || ' cargó los datos: ' || c.nombre, p_en, 'pago', p.id::text, (d->>'importe')::numeric, null, false,
      jsonb_build_object('vence', d->>'vence', 'consumo', d->>'consumo', 'consumo_unidad', d->>'consumo_unidad'));
    perform privado.programar_pago(p.id);
    return privado.listo(v_id);

  elsif p_accion = 'agregar_patente' then
    f := (d->>'vence')::date;
    if f is null or f < privado.hoy() then return privado.no('Elegí una fecha futura'); end if;
    v := privado.crear_pago('patentes', date_trunc('month', f)::date, f, 'patentes:' || f);
    if v is null then return privado.no('Esa fecha ya está cargada'); end if;
    update public.pagos set importe = (d->>'importe')::numeric, importe_confirmado = (d->>'importe') is not null where id = v;
    return privado.listo(privado.anotar(me.id, p_accion, 'pagos', me.nombre || ' cargó una patente que vence el ' || privado.dia_txt(f) || ' de ' || privado.mes_txt(f), p_en, 'pago', v::text));

  elsif p_accion = 'anular_pago' then
    select * into p from public.pagos where id = (d->>'pago')::uuid and estado = 'pendiente';
    if p.id is null then return privado.no('Ese pago ya no está pendiente'); end if;
    update public.pagos set estado = 'anulado' where id = p.id;
    perform privado.cancelar_avisos('pago', p.id::text);
    return privado.listo(privado.anotar(me.id, p_accion, 'pagos', me.nombre || ' anuló el pago: ' || (select nombre from public.conceptos where id = p.concepto_id), p_en, 'pago', p.id::text, p.importe, to_jsonb(p), true));

  elsif p_accion = 'guardar_concepto' then
    select * into c from public.conceptos where id = d->>'id';
    if c.id is null then return privado.no('No encontré ese pago'); end if;
    n := (d->>'importe')::numeric;
    txt := concat_ws(' y ', case when c.alias is not null and c.alias is distinct from nullif(trim(d->>'alias'), '') then 'el alias' end,
      case when c.titular is not null and c.titular is distinct from nullif(trim(d->>'titular'), '') then 'el titular' end);
    update public.conceptos set alias = nullif(trim(d->>'alias'), ''), titular = nullif(trim(d->>'titular'), ''),
      cobro_cambio = case when txt <> '' then 'Cambió ' || txt || ' el ' || privado.dia_txt(privado.hoy()) || '. Lo cambió ' || me.nombre || '.' else cobro_cambio end,
      cuenta = nullif(trim(d->>'cuenta'), ''), dia_vence = coalesce((d->>'dia_vence')::int, dia_vence),
      permite_efectivo = coalesce((d->>'permite_efectivo')::boolean, permite_efectivo),
      responsable = coalesce((d->>'responsable')::uuid, responsable) where id = c.id;
    if n is distinct from c.importe then perform privado.aplicar_importe(c.id, n, me.id);
    else for x in select id from public.pagos where concepto_id = c.id and estado = 'pendiente' loop perform privado.programar_pago(x.id); end loop; end if;
    return privado.listo(privado.anotar(me.id, p_accion, 'config', me.nombre || ' cambió la configuración de ' || c.nombre || case when txt <> '' then ' (' || txt || ')' else '' end,
      p_en, 'configuracion', c.id, n, null, false, jsonb_build_object('antes', to_jsonb(c), 'ahora', d)));

  elsif p_accion = 'guardar_persona' then
    if (d->>'id')::uuid = me.id and not coalesce((d->>'activo')::boolean, true) then return privado.no('No podés desactivarte a vos mismo'); end if;
    begin
      update public.personas set nombre = coalesce(nullif(trim(d->>'nombre'), ''), nombre), email = nullif(lower(trim(d->>'email')), ''),
        user_id = case when email is distinct from nullif(lower(trim(d->>'email')), '') then null else user_id end,
        vista_simple = coalesce((d->>'vista_simple')::boolean, vista_simple), ve_importes = coalesce((d->>'ve_importes')::boolean, ve_importes),
        avisa_bidones = coalesce((d->>'avisa_bidones')::boolean, avisa_bidones), avisa_patentes = coalesce((d->>'avisa_patentes')::boolean, avisa_patentes),
        activo = coalesce((d->>'activo')::boolean, activo) where id = (d->>'id')::uuid returning nombre into txt;
    exception when unique_violation then return privado.no('Ese correo ya lo usa otra persona');
    end;
    if txt is null then return privado.no('No encontré a esa persona'); end if;
    perform privado.programar_bidones();
    return privado.listo(privado.anotar(me.id, p_accion, 'config', me.nombre || ' cambió los datos de ' || txt, p_en, 'persona', d->>'id'));

  elsif p_accion = 'guardar_config' then
    for x in select key, value from jsonb_each_text(d) loop
      if x.key not in ('telefono_aguatero','mensaje_aguatero','responsable_cisterna','url_mercado_pago') then return privado.no('Opción desconocida'); end if;
      if x.key = 'url_mercado_pago' and x.value !~ '^https://' then return privado.no('El enlace tiene que empezar con https://'); end if;
      insert into public.config values (x.key, trim(x.value)) on conflict (clave) do update set valor = excluded.valor;
    end loop;
    return privado.listo(privado.anotar(me.id, p_accion, 'config', me.nombre || ' cambió la configuración general', p_en));

  elsif p_accion = 'aviso_prueba' then
    v := (d->>'persona')::uuid;
    perform privado.poner_aviso('prueba:' || gen_random_uuid(), v, 'prueba', 'Casa en Automático', 'Los avisos funcionan. No hay que hacer nada.', privado.ahora(), '[]', '{}', null, null, true);
    return privado.listo(privado.anotar(me.id, p_accion, 'config', me.nombre || ' mandó un aviso de prueba a ' || privado.nombre(v), p_en), 'Enviado. Tiene que llegar en unos segundos');
  end if;
  return privado.no('No conozco esa acción');
end $$;

-- ---------- Funciones que usa la app ----------
create function public.hacer(p_accion text, p_datos jsonb default '{}', p_clave uuid default null, p_en timestamptz default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me public.personas := privado.yo(); r jsonb; v_h bigint; a timestamptz := privado.ahora(); begin
  if me.id is null then raise exception 'Sin permiso' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(4200); -- de a uno: si dos tocan a la vez, gana el primero
  if p_clave is not null then
    select id into v_h from public.historial where clave = p_clave;
    if found then return privado.listo(v_h); end if;
  end if;
  perform set_config('app.clave', coalesce(p_clave::text, ''), true);
  r := privado.ejecutar(me, p_accion, coalesce(p_datos, '{}'),
    case when p_en between a - interval '7 days' and a then p_en else a end);
  perform set_config('app.clave', '', true);
  perform privado.despachar();
  return r;
end $$;

-- Botones de la notificación: el token es secreto, de un solo uso y solo sirve para las acciones de ese aviso.
create function public.responder_aviso(p_token uuid, p_accion text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare a public.avisos; me public.personas; r jsonb; begin
  perform pg_advisory_xact_lock(4200);
  select * into a from public.avisos where token = p_token and (enviado_en > privado.ahora() - interval '7 days' or estado = 'enviando');
  select * into me from public.personas where id = a.para and activo;
  if me.id is null then return privado.no('Ese aviso ya no está vigente'); end if;
  update public.avisos set abierto_en = coalesce(abierto_en, privado.ahora()) where id = a.id;
  insert into public.toques (persona_id, en, que) values (me.id, privado.ahora(), 'aviso:' || left(p_accion, 30));
  if p_accion in ('ver','abrir','pedir') then return privado.listo(null, ''); end if;
  if a.respondido_en is not null then return privado.no('Ya habías respondido'); end if;
  if not a.acciones @> jsonb_build_array(jsonb_build_object('id', p_accion)) then return privado.no('Acción no permitida'); end if;
  r := privado.ejecutar(me, p_accion, a.datos, privado.ahora());
  update public.avisos set respondido_en = privado.ahora(), respuesta = p_accion where id = a.id;
  perform privado.despachar();
  return r;
end $$;

-- Une la cuenta de Google con la persona invitada (por correo verificado).
create function public.vincular() returns boolean language plpgsql security definer set search_path = '' as $$
declare v_mail text; begin
  if auth.uid() is null then return false; end if;
  if (privado.yo()).id is not null then return true; end if;
  select lower(u.email) into v_mail from auth.users u where u.id = auth.uid() and u.email_confirmed_at is not null
    and exists (select 1 from auth.identities i where i.user_id = u.id and i.provider = 'google' and lower(i.identity_data->>'email') = lower(u.email));
  if v_mail is null then return false; end if;
  update public.personas set user_id = auth.uid() where email = v_mail and activo;
  return found;
end $$;

create function public.registrar_toque(p_que text) returns void language plpgsql security definer set search_path = '' as $$
declare me public.personas := privado.yo(); begin
  if me.id is not null then insert into public.toques (persona_id, en, que) values (me.id, privado.ahora(), left(p_que, 60)); end if;
end $$;

create function public.guardar_suscripcion(p_datos jsonb, p_dispositivo text default null) returns void language plpgsql security definer set search_path = '' as $$
declare me public.personas := privado.yo(); begin
  if me.id is null then raise exception 'Sin permiso' using errcode = '42501'; end if;
  insert into public.suscripciones (endpoint, persona_id, datos, dispositivo) values (p_datos->>'endpoint', me.id, p_datos, left(p_dispositivo, 80))
  on conflict (endpoint) do update set persona_id = excluded.persona_id, datos = excluded.datos, dispositivo = excluded.dispositivo;
end $$;

create function public.estado_app() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare me public.personas := privado.yo(); v_r uuid; begin
  if me.id is null then return null; end if;
  v_r := privado.conf('responsable_cisterna')::uuid;
  return jsonb_build_object(
    'yo', to_jsonb(me) - 'user_id', 'hoy', privado.hoy(), 'ahora', privado.ahora(),
    'personas', (select jsonb_agg(case when me.es_admin then to_jsonb(p) - 'user_id' || jsonb_build_object('entro', p.user_id is not null,
        'dispositivos', (select count(*) from public.suscripciones s where s.persona_id = p.id))
      else jsonb_build_object('id', p.id, 'nombre', p.nombre) end order by p.orden) from public.personas p),
    'conceptos', (select jsonb_agg(case when me.ve_importes then to_jsonb(c)
      else jsonb_build_object('id', c.id, 'nombre', c.nombre, 'tipo', c.tipo, 'categoria', c.categoria, 'orden', c.orden, 'responsable', c.responsable) end order by c.orden)
      from public.conceptos c where c.activo),
    'pagos', (select coalesce(jsonb_agg(case when me.ve_importes then to_jsonb(p) - 'clave' - 'detalle'
        || jsonb_build_object('importe_anterior', (select a.importe from public.pagos a where a.concepto_id = p.concepto_id and a.estado = 'pagado' and a.periodo < p.periodo order by a.periodo desc limit 1))
      else jsonb_build_object('id', p.id, 'concepto_id', p.concepto_id, 'periodo', p.periodo, 'vence', p.vence, 'vence_estimado', p.vence_estimado,
        'estado', p.estado, 'pagado_en', p.pagado_en, 'pagado_por', p.pagado_por, 'anotado', p.anotado) end order by p.vence), '[]')
      from public.pagos p where p.estado = 'pendiente' or (p.estado = 'pagado' and p.periodo > privado.hoy() - 400)),
    'pedidos', (select coalesce(jsonb_agg(to_jsonb(x)), '[]') from (select * from public.pedidos_agua where estado <> 'cancelada' order by baja_en desc limit 20) x),
    'tandas', (select coalesce(jsonb_agg(to_jsonb(x)), '[]') from (select * from public.tandas_bidones where estado <> 'cancelada' order by coalesce(acabo_en, afuera_en) desc limit 60) x),
    'proximo_reparto', privado.reparto_util(),
    'reparto_salteado', exists (select 1 from public.repartos_salteados where fecha = privado.reparto_util()),
    'es_responsable_cisterna', me.id = v_r or me.es_admin,
    'responsable_cisterna', v_r,
    'enlace_aguatero', case when me.id = v_r or me.es_admin then privado.enlace_aguatero() end,
    'url_mercado_pago', privado.conf('url_mercado_pago'),
    'vapid', (select valor from privado.ajustes where clave = 'vapid_publica'),
    'mis_dispositivos', (select count(*) from public.suscripciones where persona_id = me.id),
    'admin', case when me.es_admin then jsonb_build_object(
      'config', (select jsonb_object_agg(clave, valor) from public.config),
      'latidos', (select jsonb_agg(to_jsonb(l)) from public.latidos l),
      'toques', (select jsonb_object_agg(persona_id, n) from (select persona_id, count(*) n from public.toques
        where en >= (date_trunc('month', privado.hoy()::timestamp) at time zone 'America/Argentina/Mendoza') group by 1) z),
      'avisos', (select coalesce(jsonb_agg(to_jsonb(z)), '[]') from (select a.id, a.titulo, a.cuerpo, a.para, a.momento, a.estado, a.enviado_en, a.abierto_en, a.respondido_en, a.error
        from public.avisos a where a.estado <> 'cancelado' order by (a.estado = 'pendiente'), a.momento desc limit 40) z),
      'feriados', (select jsonb_agg(to_jsonb(f) order by fecha) from public.feriados f where fecha >= privado.hoy())) end);
end $$;

create function public.ver_historial(p_persona text default null, p_tema text default null, p_desde date default null, p_hasta date default null,
  p_antes bigint default null, p_limite int default 50) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare me public.personas := privado.yo(); begin
  if me.id is null then raise exception 'Sin permiso' using errcode = '42501'; end if;
  return (select coalesce(jsonb_agg(to_jsonb(z)), '[]') from (
    select h.id, h.en, h.registrado_en, h.persona_id, coalesce(p.nombre, 'El sistema') persona, h.accion, h.tema, h.texto, h.entidad, h.entidad_id,
      case when me.ve_importes then h.importe end importe,
      case when me.ve_importes then h.detalle->>'medio' end medio,
      h.deshacible and (h.persona_id = me.id or me.es_admin) and not exists (select 1 from public.historial s
        where s.entidad = h.entidad and s.entidad_id = h.entidad_id and s.id > h.id and s.persona_id is not null) deshacible
    from public.historial h left join public.personas p on p.id = h.persona_id
    where (h.tema <> 'config' or me.es_admin)
      and (p_persona is null or (p_persona = 'sistema' and h.persona_id is null) or h.persona_id::text = p_persona)
      and (p_tema is null or h.tema = p_tema)
      and (p_desde is null or h.en >= privado.a_las(p_desde, 0)) and (p_hasta is null or h.en < privado.a_las(p_hasta + 1, 0))
      and (p_antes is null or h.id < p_antes)
    order by h.id desc limit least(greatest(p_limite, 1), 5000)) z);
end $$;

-- ---------- Solo para la función que manda los avisos ----------
create function public.tareas_iniciar(p_publica text, p_privada text) returns void language plpgsql security definer set search_path = '' as $$
begin insert into privado.ajustes values ('vapid_publica', p_publica), ('vapid_privada', p_privada) on conflict do nothing; end $$;
create function public.tareas_ajustes() returns jsonb language sql stable security definer set search_path = '' as
$$ select jsonb_object_agg(clave, valor) from privado.ajustes $$;

create function public.tareas_tomar() returns jsonb language plpgsql security definer set search_path = '' as $$
declare r jsonb; begin
  with tomados as (
    update public.avisos set estado = 'enviando', tomado_en = privado.ahora(), intentos = intentos + 1
    where id in (select id from public.avisos where momento <= privado.ahora() and (estado = 'pendiente'
        or (estado = 'enviando' and tomado_en < privado.ahora() - interval '15 minutes')) order by momento limit 100 for update skip locked)
    returning *)
  select jsonb_agg(jsonb_build_object('id', t.id, 'token', t.token, 'para', t.para, 'tipo', t.tipo, 'titulo', t.titulo, 'cuerpo', t.cuerpo,
    'acciones', t.acciones, 'entidad', t.entidad, 'entidad_id', t.entidad_id, 'clave', t.clave, 'momento', t.momento,
    'suscripciones', (select coalesce(jsonb_agg(s.datos), '[]') from public.suscripciones s where s.persona_id = t.para)) order by t.momento) into r from tomados t;
  return coalesce(r, '[]');
end $$;

create function public.tareas_cerrar(p_ids uuid[], p_ok boolean, p_error text default null, p_vencidas text[] default '{}') returns void
language plpgsql security definer set search_path = '' as $$
declare a public.avisos; adm uuid := privado.admin(); begin
  delete from public.suscripciones where endpoint = any(p_vencidas);
  if p_ok then
    update public.avisos set estado = 'enviado', enviado_en = privado.ahora(), error = null where id = any(p_ids);
    return;
  end if;
  for a in select * from public.avisos where id = any(p_ids) loop
    update public.avisos set estado = 'fallo', error = left(p_error, 300) where id = a.id;
    if a.para is distinct from adm then
      perform privado.poner_aviso('falla:' || a.para || ':' || privado.hoy(), adm, 'falla', 'No le llegan los avisos a ' || privado.nombre(a.para),
        'No recibió: ' || a.titulo || '. ' || a.cuerpo, privado.ahora(), '[]', '{}', null, null, true);
    end if;
  end loop;
end $$;

create function public.tareas_feriados(p_anio int, p_lista jsonb, p_error text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_n text; v_f text; adm uuid := privado.admin(); x record; begin
  if p_error is not null or coalesce(jsonb_array_length(p_lista), 0) < 10 then
    insert into public.latidos values ('feriados ' || p_anio, privado.ahora(), false, coalesce(p_error, 'La fuente devolvió pocos feriados'))
      on conflict (proceso) do update set ultimo = excluded.ultimo, ok = false, detalle = excluded.detalle;
    -- El calendario del año que viene puede no estar publicado todavía.
    if p_anio = extract(year from privado.hoy()) then
      perform privado.poner_aviso('falla:feriados:' || privado.hoy(), adm, 'falla', 'No pude revisar los feriados', 'Se sigue usando la última lista guardada.', privado.ahora(), '[]', '{}', null, null, true);
    end if;
    return '{"ok":false}';
  end if;
  select string_agg(to_char(f.fecha, 'DD/MM'), ', ' order by f.fecha) into v_f from public.feriados f
    where extract(year from f.fecha) = p_anio and f.tipo = 'feriado' and not exists (select 1 from jsonb_array_elements(p_lista) j where (j->>'fecha')::date = f.fecha);
  with nuevos as (
    insert into public.feriados (fecha, nombre, tipo, fuente)
    select (j->>'fecha')::date, left(j->>'nombre', 120), case j->>'tipo' when 'puente' then 'puente' when 'nolaborable' then 'no_laborable' else 'feriado' end, 'automática'
    from jsonb_array_elements(p_lista) j where extract(year from (j->>'fecha')::date) = p_anio
    on conflict do nothing returning fecha)
  select string_agg(to_char(fecha, 'DD/MM'), ', ' order by fecha) into v_n from nuevos;
  insert into public.latidos values ('feriados ' || p_anio, privado.ahora(), true, nullif(concat_ws(' · ', 'Nuevos: ' || v_n, 'No figuran en la fuente: ' || v_f), ''))
    on conflict (proceso) do update set ultimo = excluded.ultimo, ok = true, detalle = excluded.detalle;
  if v_n is not null then
    perform privado.anotar(null, 'feriados', 'config', 'Se agregaron feriados: ' || v_n);
    for x in select id from public.pagos where estado = 'pendiente' loop perform privado.programar_pago(x.id); end loop;
    perform privado.programar_bidones();
  end if;
  if (v_n is not null or v_f is not null) and adm is not null then
    perform privado.poner_aviso('feriados:' || p_anio || ':' || md5(coalesce(v_n, '') || '|' || coalesce(v_f, '')), adm, 'feriados', 'Cambió el calendario de feriados',
      concat_ws('. ', 'Agregué: ' || v_n, 'No figuran en la fuente: ' || v_f), privado.ahora(), '[]', '{}', null, null, true);
  end if;
  return jsonb_build_object('ok', true, 'nuevos', v_n, 'faltan', v_f);
end $$;

-- ---------- Permisos ----------
revoke execute on all functions in schema public from public, anon, authenticated;
revoke all on all functions in schema privado from public;
grant execute on function public.hacer(text, jsonb, uuid, timestamptz), public.vincular(), public.registrar_toque(text),
  public.guardar_suscripcion(jsonb, text), public.estado_app(), public.ver_historial(text, text, date, date, bigint, int) to authenticated;
grant execute on function public.responder_aviso(uuid, text) to anon, authenticated;
grant execute on function public.tareas_iniciar(text, text), public.tareas_ajustes(), public.tareas_tomar(),
  public.tareas_cerrar(uuid[], boolean, text, text[]), public.tareas_feriados(int, jsonb, text) to service_role;

-- Solo para refrescar la pantalla al instante: contiene un contador, ningún dato.
create function public.soy_de_la_casa() returns boolean language sql stable security definer set search_path = '' as $$ select (privado.yo()).id is not null $$;
revoke execute on function public.soy_de_la_casa() from public, anon;
grant execute on function public.soy_de_la_casa() to authenticated;
grant select on public.pulso to authenticated;
create policy "la familia escucha cambios" on public.pulso for select to authenticated using ((select public.soy_de_la_casa()));

-- ---------- Datos iniciales (sin datos personales) ----------
insert into public.personas (nombre, es_admin, vista_simple, ve_importes, avisa_bidones, avisa_patentes, orden) values
  ('Administrador', true, false, true, true, true, 1), ('Mamá', false, true, true, false, false, 2),
  ('Papá', false, true, true, true, true, 3), ('Hermana', false, false, false, true, true, 4);
insert into public.conceptos (id, nombre, tipo, categoria, mensual, dia_vence, dia_hasta, vence_estimado, dias_aviso, importe, importe_fijo, cuenta, permite_efectivo, orden) values
  ('gas','Gas','factura','servicios',true,1,5,true,'{3,1,0}',null,false,null,false,1),
  ('luz','Luz','factura','servicios',true,10,13,true,'{3,1,0}',null,false,null,false,2),
  ('expensas','Expensas','transferencia','expensas',true,1,10,true,'{3,1,0}',null,true,'Mercado Pago',false,3),
  ('camioneta','Cuota de la camioneta','aprobacion','autos',true,7,null,false,'{3,1,0}',null,false,'Supervielle',false,4),
  ('auto','Cuota del auto','debito','autos',true,10,null,false,'{3,1}',null,false,'Banco Francés',false,5),
  ('bidones','Bidones de agua','transferencia','agua',true,15,null,false,'{3,1,0}',null,true,'Mercado Pago',false,6),
  ('camion','Camión de agua','transferencia','agua',false,null,null,false,'{0}',80000,true,'Mercado Pago',true,7),
  ('patentes','Patentes','presencial','patentes',false,null,null,false,'{10,5,2,0}',null,false,'Bolsa de Comercio',true,8);
update public.conceptos set responsable = (select id from public.personas where nombre = 'Mamá');
update public.conceptos set responsable = (select id from public.personas where es_admin) where id = 'patentes';
insert into public.precios_historial (concepto_id, importe, desde) values ('camion', 80000, now());
insert into public.config values ('inicio', '2027-01-01'), ('url_mercado_pago', 'https://www.mercadopago.com.ar/'), ('telefono_aguatero', null),
  ('mensaje_aguatero', 'Hola, ¿cómo le va? Necesitamos un camión de agua para la casa, por favor. No hace falta que haya nadie para recibirlo. ¡Gracias!'),
  ('responsable_cisterna', (select id::text from public.personas where nombre = 'Mamá'));
insert into public.feriados (fecha, nombre) values
  ('2026-12-25','Navidad'), ('2027-01-01','Año Nuevo'), ('2027-02-08','Carnaval'), ('2027-02-09','Carnaval'), ('2027-03-24','Día de la Memoria'),
  ('2027-03-26','Viernes Santo'), ('2027-04-02','Malvinas'), ('2027-05-01','Día del Trabajador'), ('2027-05-25','Revolución de Mayo'),
  ('2027-06-20','Día de la Bandera'), ('2027-06-21','Paso a la Inmortalidad de Güemes'), ('2027-07-09','Día de la Independencia'),
  ('2027-08-16','Paso a la Inmortalidad de San Martín'), ('2027-10-11','Diversidad Cultural'), ('2027-11-20','Soberanía Nacional'),
  ('2027-12-08','Inmaculada Concepción'), ('2027-12-25','Navidad');
insert into public.feriados (fecha, nombre, tipo) values ('2027-03-25', 'Jueves Santo', 'no_laborable');
