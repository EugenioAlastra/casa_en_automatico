-- Facturas que se pagan entrando a una página con el número de cliente (el NIC de la luz), y correos que avisan el vencimiento sin decir el importe.
alter table public.conceptos add column pagina text check (pagina ~ '^https://[^\s]+$'), add column cliente text check (length(cliente) between 1 and 40);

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
  update public.pagos set importe = coalesce(n, importe), importe_confirmado = importe_confirmado or n is not null, vence = v, vence_estimado = false, enlace = coalesce(v_link, enlace),
    consumo = case when f->>'consumo' ~ '^\d+(\.\d+)?$' then (f->>'consumo')::numeric else consumo end, consumo_unidad = coalesce(left(f->>'unidad', 5), consumo_unidad) where id = p.id;
  perform privado.anotar(null, 'factura_correo', 'pagos', c.nombre || ': factura detectada automáticamente por correo', null, 'pago', p.id::text, n, null, false, jsonb_build_object('vence', v));
  perform privado.programar_pago(p.id);
  perform privado.aumento_pago(p.id);
  return 'cargada';
end $$;

-- Si se paga desde una página, el correo puede llegar el mismo día que empiezan los pagos: se espera uno más.
create or replace function privado.diaria_etapa_3() returns void language plpgsql set search_path = '' as $$
declare p record; begin
  perform privado.diaria_base();
  if extract(isodow from privado.hoy()) = 4 and privado.conf('menu_activo') = 'si' then
    if privado.proponer_menu(privado.hoy() + 1, 7) > 0 then perform privado.anotar(null, 'proponer_menu', 'compras', 'Se propuso el menú de la semana'); end if;
  end if;
  perform privado.programar_compras();
  -- Empezaron los días de pago y la factura no llegó.
  for p in select g.id, g.vence, c.nombre from public.pagos g join public.conceptos c on c.id = g.concepto_id where g.estado = 'pendiente' and c.tipo = 'factura' and not g.importe_confirmado and g.vence_estimado and g.vence = privado.hoy() - case when c.pagina is null then 0 else 1 end loop
    perform privado.poner_aviso('sin_factura:' || p.id, privado.admin(), 'revision', 'No llegó la factura de ' || lower(p.nombre),
      'Ya empezaron los días de pago. Si la tenés, cargala en Configurar.', privado.a_las(privado.hoy(), 10));
  end loop;
  if exists (select 1 from public.latidos where proceso = 'correo' and ultimo < privado.ahora() - interval '30 hours') then
    update public.latidos set ok = false, detalle = 'Hace más de un día que no se leen los correos' where proceso = 'correo';
    perform privado.poner_aviso('falla:correo:' || privado.hoy(), privado.admin(), 'falla', 'No se están leyendo los correos', 'Las facturas de luz y gas hay que cargarlas a mano hasta arreglarlo.', privado.a_las(privado.hoy(), 9));
  end if;
end $$;

alter function privado.ejecutar(public.personas, text, jsonb, timestamptz) rename to ejecutar_estadisticas_previo;
create function privado.ejecutar(me public.personas, p_accion text, d jsonb, p_en timestamptz) returns jsonb language plpgsql set search_path = '' as $$
declare r jsonb; begin
  if p_accion in ('guardar_concepto','agregar_concepto') and (d->>'pagina' !~ '^https://[^\s]+$' or length(d->>'cliente') > 40) then
    return privado.no('La página tiene que empezar con https://'); end if;
  r := privado.ejecutar_estadisticas_previo(me, p_accion, d, p_en);
  if (r->>'ok')::boolean and p_accion in ('guardar_concepto','agregar_concepto') and (d ? 'pagina' or d ? 'cliente') then
    update public.conceptos set pagina = case when d ? 'pagina' then nullif(trim(d->>'pagina'), '') else pagina end, cliente = case when d ? 'cliente' then nullif(trim(d->>'cliente'), '') else cliente end
    where id = coalesce(d->>'id', (select entidad_id from public.historial where id = (r->>'historial_id')::bigint));
  end if;
  return r;
end $$;
revoke all on all functions in schema privado from public, anon, authenticated;
