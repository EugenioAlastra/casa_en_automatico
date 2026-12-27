-- Etapa 2: facturas por correo, control de aumentos y correo de respaldo. Etapa 5: sensor de la cisterna.
alter table public.avisos add column respaldo_en timestamptz;
insert into privado.ajustes values ('clave_correo', replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '')), ('clave_sensor', replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''));
insert into public.config values ('tope_aumento', '15'), ('correo_gas', null), ('correo_luz', null), ('enlace_gas', null), ('enlace_luz', null), ('menu_activo', 'si');

create function privado.avisar_aumento(p_concepto text, p_antes numeric, p_ahora numeric, p_clave text) returns void language plpgsql set search_path = '' as $$
declare n int; begin
  if coalesce(p_antes, 0) <= 0 or p_ahora is null then return; end if;
  n := round((p_ahora / p_antes - 1) * 100);
  if n > coalesce(privado.conf('tope_aumento')::numeric, 15) then
    perform privado.poner_aviso('aumento:' || p_clave || ':' || round(p_ahora), privado.admin(), 'aumento', (select nombre from public.conceptos where id = p_concepto) || ' subió ' || n || ' %',
      'Pasó de ' || privado.pesos(p_antes) || ' a ' || privado.pesos(p_ahora) || '.', privado.ahora(), '[]', '{}', 'aumento', p_clave, true);
  end if;
end $$;
create function privado.aumento_pago(p_id uuid) returns void language plpgsql set search_path = '' as $$
declare p public.pagos; begin
  select * into p from public.pagos where id = p_id;
  perform privado.avisar_aumento(p.concepto_id, (select importe from public.pagos where concepto_id = p.concepto_id and estado = 'pagado' and periodo < p.periodo order by periodo desc limit 1), p.importe, p.id::text);
end $$;

create function privado.dominio_permitido(p_dominio text, p_lista text) returns boolean language sql immutable set search_path = '' as $$
  select exists (select 1 from unnest(regexp_split_to_array(lower(coalesce(p_lista, '')), '[\s,;]+')) x(l)
    where l <> '' and (lower(p_dominio) = regexp_replace(l, '^.*@', '') or lower(p_dominio) like '%.' || replace(replace(regexp_replace(l, '^.*@', ''), '%', ''), '_', '\_'))) $$;

-- Recibe una factura leída del correo. Ante cualquier duda no la aplica: pide revisión al administrador.
create function privado.recibir_factura(f jsonb) returns text language plpgsql set search_path = '' as $$
declare c public.conceptos; p public.pagos; dudas text[] := '{}'; v date; n numeric; v_link text; v_host text; begin
  select * into c from public.conceptos where id = f->>'concepto' and tipo = 'factura';
  if c.id is null or not privado.dominio_permitido(f->>'dominio', privado.conf('correo_' || c.id)) then return 'ignorada'; end if;
  if not coalesce((f->>'autentico')::boolean, false) then dudas := dudas || 'no se pudo comprobar que el correo sea auténtico'::text; end if;
  begin v := (f->>'vence')::date; exception when others then v := null; end;
  begin n := (f->>'importe')::numeric; exception when others then n := null; end;
  if v is null or v not between privado.hoy() - 5 and privado.hoy() + 70 then dudas := dudas || 'el vencimiento no está claro'::text; v := null; end if;
  if n is null or n <= 0 or n > 1e8 then dudas := dudas || 'el importe no está claro'::text; n := null; end if;
  v_link := f->>'enlace'; v_host := lower(substring(v_link from '^https://([^/:?#@\s]+)(?:[/:?#]|$)'));
  if v_link is not null and (v_host is null or not privado.dominio_permitido(v_host, coalesce(privado.conf('enlace_' || c.id), privado.conf('correo_' || c.id)))) then
    dudas := dudas || ('el botón de pago lleva a ' || coalesce(v_host, 'una dirección no segura') || ', que no está permitida')::text; v_link := null; end if;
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
  if p.importe = n and p.vence = v and p.importe_confirmado and p.enlace is not distinct from coalesce(v_link, p.enlace) then return 'ya estaba'; end if;
  update public.pagos set importe = n, importe_confirmado = true, vence = v, vence_estimado = false, enlace = coalesce(v_link, enlace),
    consumo = case when f->>'consumo' ~ '^\d+(\.\d+)?$' then (f->>'consumo')::numeric else consumo end, consumo_unidad = coalesce(left(f->>'unidad', 5), consumo_unidad) where id = p.id;
  perform privado.anotar(null, 'factura_correo', 'pagos', c.nombre || ': factura detectada automáticamente por correo', null, 'pago', p.id::text, n, null, false, jsonb_build_object('vence', v));
  perform privado.programar_pago(p.id);
  perform privado.aumento_pago(p.id);
  return 'cargada';
end $$;

-- Lo llama el script instalado en Gmail, con su propia clave.
create function public.correo_sincronizar(p_clave text, p_facturas jsonb default null) returns jsonb language plpgsql security definer set search_path = '' as $$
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
    'remitentes', jsonb_build_object('gas', privado.conf('correo_gas'), 'luz', privado.conf('correo_luz')),
    'cron_ok', coalesce((select ok and ultimo > privado.ahora() - interval '150 minutes' from public.latidos where proceso = 'cada_hora'), false),
    -- Solo se revisa cada 4 horas cuando se está esperando una factura.
    'seguido', exists (select 1 from public.pagos p join public.conceptos c on c.id = p.concepto_id where c.tipo = 'factura' and p.estado = 'pendiente' and not p.importe_confirmado and p.vence between privado.hoy() - 10 and privado.hoy() + 12));
end $$;

create function public.sensor_cisterna(p_clave text, p_estado text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare q public.pedidos_agua; v uuid; p public.pagos; c public.conceptos; begin
  if p_clave is null or p_clave is distinct from (select valor from privado.ajustes where clave = 'clave_sensor') then raise exception 'Clave incorrecta' using errcode = '42501'; end if;
  if p_estado not in ('baja','recuperada') then return privado.no('Estado desconocido'); end if;
  perform pg_advisory_xact_lock(4200);
  insert into public.latidos values ('sensor', privado.ahora(), true, p_estado) on conflict (proceso) do update set ultimo = excluded.ultimo, ok = true, detalle = excluded.detalle;
  select * into q from public.pedidos_agua where estado in ('baja','pedida');
  if p_estado = 'baja' then
    if q.id is not null then return privado.no('Ya estaba avisado'); end if;
    if exists (select 1 from public.pedidos_agua where cargada_en > privado.ahora() - interval '2 hours') then return privado.no('Recién se cargó'); end if;
    insert into public.pedidos_agua (origen, baja_en) values ('sensor', privado.ahora()) returning * into q;
    perform privado.anotar(null, 'cisterna_baja', 'agua', 'El sensor avisó que la cisterna está baja', null, 'pedido', q.id::text);
    perform privado.programar_pedido(q.id);
  elsif q.estado = 'pedida' then
    update public.pedidos_agua set estado = 'cargada', cargada_en = privado.ahora() where id = q.id;
    perform privado.anotar(null, 'ya_cargaron', 'agua', 'El sensor detectó que cargaron la cisterna', null, 'pedido', q.id::text);
    perform privado.programar_pedido(q.id);
    v := privado.crear_pago('camion', date_trunc('month', privado.hoy())::date, privado.hoy(), 'camion:' || q.id, q.id);
    select * into p from public.pagos where id = v; select * into c from public.conceptos where id = 'camion';
    if v is not null then perform privado.avisar_pago(p, format('pago:%s:entrega', v), c.responsable, privado.ahora(), true); end if;
  elsif q.estado = 'baja' then
    -- Nadie marcó el pedido: no se inventa un pago, se pregunta.
    perform privado.poner_aviso('pedido:' || q.id || ':recupero', privado.admin(), 'cisterna', 'La cisterna volvió a tener agua', '¿Vino el camión?', privado.ahora(),
      '[{"id":"ya_cargaron","titulo":"Sí, cargaron"}]', '{}', 'pedido', q.id::text, true);
  end if;
  perform privado.despachar();
  return privado.listo(null);
end $$;

-- ---------- Se suman a lo que ya funciona ----------
alter function privado.ejecutar(public.personas, text, jsonb, timestamptz) rename to ejecutar_base;
create function privado.ejecutar(me public.personas, p_accion text, d jsonb, p_en timestamptz) returns jsonb language plpgsql set search_path = '' as $$
declare r jsonb; v_antes numeric; x record; begin
  if p_accion in ('agregar_compra','sacar_compra','callar_sugerencia','cambiar_rubro','compro_yo','compra_hecha','guardar_comida','quitar_comida','elegir_menu','proponer_menu')
    or (p_accion = 'deshacer' and exists (select 1 from public.historial where id = (d->>'historial_id')::bigint and tema = 'compras')) then
    return privado.ejecutar_compras(me, p_accion, d, p_en);
  end if;
  if p_accion = 'guardar_ajustes' then
    if not me.es_admin then return privado.no('Eso lo configura ' || privado.nombre(privado.admin())); end if;
    for x in select key, trim(value) v from jsonb_each_text(d) loop
      if x.key not in ('tope_aumento','correo_gas','correo_luz','enlace_gas','enlace_luz','menu_activo') then return privado.no('Opción desconocida'); end if;
      if x.key = 'tope_aumento' and coalesce(x.v, '') !~ '^\d{1,3}$' then return privado.no('El porcentaje tiene que ser un número'); end if;
      insert into public.config values (x.key, nullif(x.v, '')) on conflict (clave) do update set valor = excluded.valor;
    end loop;
    return privado.listo(privado.anotar(me.id, p_accion, 'config', me.nombre || ' cambió los ajustes', p_en));
  end if;
  if p_accion = 'cambiar_importe' then select importe into v_antes from public.conceptos where id = d->>'concepto'; end if;
  r := privado.ejecutar_base(me, p_accion, d, p_en);
  if (r->>'ok')::boolean then
    if p_accion = 'cambiar_importe' then perform privado.avisar_aumento(d->>'concepto', v_antes, (d->>'importe')::numeric, d->>'concepto');
    elsif p_accion = 'cargar_factura' then perform privado.aumento_pago((d->>'pago')::uuid);
    elsif p_accion = 'guardar_persona' and d ? 'avisa_compras' then update public.personas set avisa_compras = (d->>'avisa_compras')::boolean where id = (d->>'id')::uuid;
      perform privado.programar_compras(); end if;
  end if;
  return r;
end $$;

alter function privado.diaria() rename to diaria_base;
create function privado.diaria() returns void language plpgsql set search_path = '' as $$
declare p record; begin
  perform privado.diaria_base();
  if extract(isodow from privado.hoy()) = 4 and privado.conf('menu_activo') = 'si' then
    if privado.proponer_menu(privado.hoy() + 1, 7) > 0 then perform privado.anotar(null, 'proponer_menu', 'compras', 'Se propuso el menú de la semana'); end if;
  end if;
  perform privado.programar_compras();
  -- La factura no llegó y faltan 3 días para que pueda vencer.
  for p in select g.id, g.vence, c.nombre from public.pagos g join public.conceptos c on c.id = g.concepto_id where g.estado = 'pendiente' and c.tipo = 'factura' and not g.importe_confirmado and g.vence - 3 = privado.hoy() loop
    perform privado.poner_aviso('sin_factura:' || p.id, privado.admin(), 'revision', 'No llegó la factura de ' || lower(p.nombre),
      'Puede vencer desde el ' || privado.dia_txt(p.vence) || '. Si la tenés, cargala en Configurar.', privado.a_las(privado.hoy(), 10));
  end loop;
  if exists (select 1 from public.latidos where proceso = 'correo' and ultimo < privado.ahora() - interval '30 hours') then
    update public.latidos set ok = false, detalle = 'Hace más de un día que no se leen los correos' where proceso = 'correo';
    perform privado.poner_aviso('falla:correo:' || privado.hoy(), privado.admin(), 'falla', 'No se están leyendo los correos', 'Las facturas de luz y gas hay que cargarlas a mano hasta arreglarlo.', privado.a_las(privado.hoy(), 9));
  end if;
end $$;

alter function public.estado_app() rename to estado_base;
alter function public.estado_base() set schema privado;
create function public.estado_app() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare r jsonb := privado.estado_base(); begin
  if r is null then return null; end if;
  return r || jsonb_build_object('compras', privado.estado_compras(), 'tope_aumento', coalesce(privado.conf('tope_aumento')::int, 15));
end $$;

-- Las claves del script y del sensor: solo las ve el administrador, y solo cuando las pide.
create function public.claves_instalacion() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not coalesce((privado.yo()).es_admin, false) then raise exception 'Sin permiso' using errcode = '42501'; end if;
  return (select jsonb_object_agg(clave, valor) from privado.ajustes where clave in ('clave_correo','clave_sensor'));
end $$;

-- Los importes de las compras los ven todos; los de pagos, según el permiso.
create or replace function public.ver_historial(p_persona text default null, p_tema text default null, p_desde date default null, p_hasta date default null,
  p_antes bigint default null, p_limite int default 50) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare me public.personas := privado.yo(); begin
  if me.id is null then raise exception 'Sin permiso' using errcode = '42501'; end if;
  return (select coalesce(jsonb_agg(to_jsonb(z)), '[]') from (
    select h.id, h.en, h.registrado_en, h.persona_id, coalesce(p.nombre, 'El sistema') persona, h.accion, h.tema, h.texto, h.entidad, h.entidad_id,
      case when me.ve_importes or h.tema = 'compras' then h.importe end importe,
      case when me.ve_importes then h.detalle->>'medio' end medio,
      h.deshacible and (h.persona_id = me.id or me.es_admin) and (me.es_admin or h.registrado_en > privado.ahora() - interval '24 hours') and not exists (select 1 from public.historial s
        where s.entidad = h.entidad and s.entidad_id = h.entidad_id and s.id > h.id and s.persona_id is not null) deshacible
    from public.historial h left join public.personas p on p.id = h.persona_id
    where (h.tema <> 'config' or me.es_admin)
      and (p_persona is null or (p_persona = 'sistema' and h.persona_id is null) or h.persona_id::text = p_persona)
      and (p_tema is null or h.tema = p_tema)
      and (p_desde is null or h.en >= privado.a_las(p_desde, 0)) and (p_hasta is null or h.en < privado.a_las(p_hasta + 1, 0))
      and (p_antes is null or h.id < p_antes)
    order by h.id desc limit least(greatest(p_limite, 1), 5000)) z);
end $$;

revoke all on all functions in schema privado from public, anon, authenticated;
revoke execute on function public.estado_app(), public.claves_instalacion(), public.correo_sincronizar(text, jsonb), public.sensor_cisterna(text, text) from public, anon, authenticated;
grant execute on function public.estado_app(), public.claves_instalacion() to authenticated;
grant execute on function public.correo_sincronizar(text, jsonb) to anon;
grant execute on function public.sensor_cisterna(text, text) to service_role;
