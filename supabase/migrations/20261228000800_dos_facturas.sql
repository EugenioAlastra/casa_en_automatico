-- Un correo con dos facturas (la luz es bimestral): se avisa por la primera; la segunda espera a sus días, aunque se puede pagar antes.
alter table public.pagos add column vino_con_otra boolean not null default false;

create or replace function privado.recibir_factura_base(f jsonb) returns text language plpgsql set search_path = '' as $$
declare c public.conceptos; p public.pagos; dudas text[] := '{}'; v date; n numeric; v_link text; v_host text; v_sin boolean := coalesce((f->>'sin_importe')::boolean, false); begin
  select * into c from public.conceptos where id = f->>'concepto' and tipo = 'factura';
  if c.id is null or not privado.dominio_permitido(f->>'dominio', privado.conf('correo_' || c.id)) then return 'ignorada'; end if;
  if f->>'nic' <> c.cliente then return 'ignorada'; end if; -- la factura es de otro suministro
  if not coalesce((f->>'autentico')::boolean, false) then dudas := dudas || 'no se pudo comprobar que el correo sea auténtico'::text; end if;
  begin v := (f->>'vence')::date; exception when others then v := null; end;
  begin n := (f->>'importe')::numeric; exception when others then n := null; end;
  if v < privado.hoy() - 5 then return 'vieja'; end if;
  if v is null or v not between privado.hoy() - 5 and privado.hoy() + 70 then dudas := dudas || 'el vencimiento no está claro'::text; v := null; end if;
  v_sin := v_sin and n is null and c.pagina is not null; -- el correo no trae el importe: se ve en la página de pago
  if not v_sin and (n is null or n <= 0 or n > 1e8) then dudas := dudas || 'el importe no está claro'::text; n := null; end if;
  v_link := f->>'enlace'; v_host := lower(substring(v_link from '^https://([^/:?#@\s]+)(?:[/:?#]|$)'));
  if v_link is not null and (v_host is null or not privado.dominio_permitido(v_host, coalesce(privado.conf('enlace_' || c.id), privado.conf('correo_' || c.id)))) then
    if c.pagina is not null then -- hay una página segura para pagar: se carga igual, sin ese botón
      perform privado.poner_aviso('boton:' || c.id || ':' || coalesce(v_host, '?'), privado.admin(), 'revision', 'Revisá el botón de pago de ' || lower(c.nombre),
        'Lleva a ' || coalesce(v_host, 'una dirección no segura') || '. Si es la página de siempre, agregala en Configurar → Correos.', privado.ahora(), '[]', '{}', null, null, true);
    else dudas := dudas || ('el botón de pago lleva a ' || coalesce(v_host, 'una dirección no segura') || ', que no está permitida')::text; end if;
    v_link := null; end if;
  if v is not null then
    select * into p from public.pagos where clave = c.id || ':' || to_char(v, 'YYYY-MM');
    if p.estado in ('pagado','anulado') then return 'ya estaba'; end if;
    -- Un correo puede traer también la factura del mes siguiente al próximo, que todavía no estaba creada.
    if p.id is null and c.mensual and c.activo and cardinality(dudas) = 0 and v > privado.hoy() then
      perform privado.crear_pago(c.id, date_trunc('month', v)::date, privado.dia_de(date_trunc('month', v)::date, c.dia_vence), c.id || ':' || to_char(v, 'YYYY-MM'));
      select * into p from public.pagos where clave = c.id || ':' || to_char(v, 'YYYY-MM'); end if;
    if p.id is null then dudas := dudas || 'no encontré el pago de ese mes'::text;
    elsif not p.vence_estimado and p.importe_confirmado and n is not null and p.importe <> n then dudas := dudas || ('el importe del correo (' || privado.pesos(n) || ') no coincide con el cargado')::text; end if;
  end if;
  if cardinality(dudas) > 0 then
    perform privado.poner_aviso('correo:' || coalesce(f->>'id', md5(f::text)), privado.admin(), 'revision', 'Revisá la factura de ' || lower(c.nombre),
      'Llegó por correo, pero ' || array_to_string(dudas, ' y ') || '. Cargala en Configurar.', privado.ahora(), '[]', '{}', null, null, true);
    if not exists (select 1 from public.historial where accion = 'correo_duda' and entidad_id = f->>'id') then
      perform privado.anotar(null, 'correo_duda', 'config', 'Llegó una factura de ' || lower(c.nombre) || ' que hay que revisar: ' || array_to_string(dudas, ' y '), null, 'correo', f->>'id'); end if;
    return 'revisar';
  end if;
  if p.vence = v and not p.vence_estimado and (v_sin or p.importe = n and p.importe_confirmado) and p.enlace is not distinct from coalesce(v_link, p.enlace) then return 'ya estaba'; end if;
  if p.vence_estimado then
    update public.pagos set vino_con_otra = exists (select 1 from public.pagos o where o.concepto_id = c.id and o.estado = 'pendiente' and not o.vence_estimado and o.periodo < p.periodo and o.vence >= privado.hoy()) where id = p.id; end if;
  update public.pagos set importe = coalesce(n, importe), importe_confirmado = importe_confirmado or n is not null, vence = v, vence_estimado = false, enlace = coalesce(v_link, enlace),
    consumo = case when f->>'consumo' ~ '^\d+(\.\d+)?$' then (f->>'consumo')::numeric else consumo end, consumo_unidad = coalesce(left(f->>'unidad', 5), consumo_unidad) where id = p.id;
  perform privado.anotar(null, 'factura_correo', 'pagos', c.nombre || ': factura detectada automáticamente por correo', null, 'pago', p.id::text, n, null, false, jsonb_build_object('vence', v));
  perform privado.programar_pago(p.id);
  perform privado.aumento_pago(p.id);
  return 'cargada';
end $$;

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
  if c.tipo = 'factura' and not p.vino_con_otra then
    v_llego := not exists (select 1 from public.avisos where clave = format('pago:%s:llego', p.id) and estado in ('enviando','enviado','fallo'));
    perform privado.avisar_pago(p, format('pago:%s:llego', p.id), c.responsable, privado.ahora(), true);
  end if;
  -- Si vence en fin de semana o feriado, todo se adelanta al día hábil anterior.
  v := privado.habil_anterior(p.vence);
  if c.dia_desde is not null then
    v_desde := least(privado.dia_de(p.periodo, c.dia_desde), v);
    update public.pagos set avisa_desde = case when c.tipo = 'factura' and not p.vino_con_otra then least(avisa_desde, v_desde, privado.hoy()) else v_desde end where id = p.id;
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
revoke all on all functions in schema privado from public, anon, authenticated;
