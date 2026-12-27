-- El sensor a veces marca «bajo» un instante: se espera 10 minutos antes de avisar, y si vuelve a normal no se avisa.
drop function privado.programar_exacto(text, timestamptz);
create function privado.programar_exacto(p_nombre text, p_momento timestamptz, p_orden text default 'select privado.despachar()') returns void language plpgsql set search_path = '' as $$
declare m timestamp := (p_momento + interval '1 minute') at time zone 'UTC'; begin
  if to_regnamespace('cron') is null then return; end if;
  execute 'select cron.schedule($1, $2, $3)' using p_nombre,
    format('%s %s %s %s *', extract(minute from m)::int, extract(hour from m)::int, extract(day from m)::int, extract(month from m)::int), p_orden;
end $$;

create function privado.confirmar_cisterna() returns void language plpgsql set search_path = '' as $$
declare v timestamptz; q public.pedidos_agua; begin
  perform pg_advisory_xact_lock(4200);
  delete from privado.ajustes where clave = 'sensor_baja' and valor::timestamptz <= privado.ahora() - interval '10 minutes' returning valor::timestamptz into v;
  if v is null then return; end if;
  perform privado.quitar_exacto('cisterna-espera');
  -- Mientras se esperaba, alguien lo avisó a mano o ya cargaron.
  if exists (select 1 from public.pedidos_agua where estado in ('baja','pedida') or cargada_en > privado.ahora() - interval '2 hours') then return; end if;
  insert into public.pedidos_agua (origen, baja_en) values ('sensor', v) returning * into q;
  perform privado.anotar(null, 'cisterna_baja', 'agua', 'El sensor avisó que la cisterna está baja', null, 'pedido', q.id::text);
  perform privado.programar_pedido(q.id);
  perform privado.despachar();
end $$;

-- Respaldo por si se pierde la tarea exacta.
alter function privado.cada_hora() rename to cada_hora_base;
create function privado.cada_hora() returns void language plpgsql set search_path = '' as $$
begin perform privado.confirmar_cisterna(); perform privado.cada_hora_base(); end $$;

create or replace function public.sensor_cisterna(p_clave text, p_estado text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare q public.pedidos_agua; v uuid; p public.pagos; c public.conceptos; v_espera timestamptz; begin
  if p_clave is null or p_clave is distinct from (select valor from privado.ajustes where clave = 'clave_sensor') then raise exception 'Clave incorrecta' using errcode = '42501'; end if;
  if p_estado not in ('baja','normal','recuperada') then return privado.no('Estado desconocido'); end if;
  perform pg_advisory_xact_lock(4200);
  insert into public.latidos values ('sensor', privado.ahora(), true, p_estado) on conflict (proceso) do update set ultimo = excluded.ultimo, ok = true, detalle = excluded.detalle;
  select * into q from public.pedidos_agua where estado in ('baja','pedida');
  select valor::timestamptz into v_espera from privado.ajustes where clave = 'sensor_baja';
  if p_estado <> 'baja' then
    delete from privado.ajustes where clave = 'sensor_baja'; perform privado.quitar_exacto('cisterna-espera');
    insert into privado.ajustes values ('sensor_normal', privado.ahora()::text) on conflict (clave) do update set valor = excluded.valor;
  end if;
  if p_estado = 'baja' then
    if q.id is not null then return privado.no('Ya estaba avisado'); end if;
    if exists (select 1 from public.pedidos_agua where cargada_en > privado.ahora() - interval '2 hours') then return privado.no('Recién se cargó'); end if;
    if v_espera is not null then return privado.no('Ya estaba avisado'); end if;
    if exists (select 1 from privado.ajustes where clave = 'sensor_normal' and valor::timestamptz > privado.ahora() - interval '5 seconds') then
      -- Los dos avisos salen en el mismo segundo y pueden llegar al revés: no se sabe cuál vale, decide el administrador.
      perform privado.poner_aviso('sensor:duda:' || privado.ahora()::text, privado.admin(), 'cisterna', '¿Falta agua en la cisterna?', 'El sensor marcó bajo y normal casi a la vez.', privado.ahora(),
        '[{"id":"cisterna_baja","titulo":"Sí, falta agua"}]', '{}', null, null, true);
    else
      insert into privado.ajustes values ('sensor_baja', privado.ahora()::text);
      perform privado.programar_exacto('cisterna-espera', privado.ahora() + interval '10 minutes', 'select privado.confirmar_cisterna()');
      return privado.listo(null);
    end if;
  elsif q.estado = 'pedida' and p_estado = 'recuperada' then -- «normal» no alcanza para dar por cargada la cisterna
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

revoke all on all functions in schema privado from public, anon, authenticated;
