-- El teléfono del aguatero cambia: la app ya no abre un chat, solo deja el mensaje listo para copiar.
create or replace function privado.programar_pedido(p_id uuid) returns void language plpgsql set search_path = '' as $$
declare q public.pedidos_agua; r uuid := coalesce(privado.conf('responsable_cisterna')::uuid, privado.admin()); v_acc jsonb := '[{"id":"agua_pedida","titulo":"Ya lo envié"}]'; begin
  perform privado.cancelar_avisos('pedido', p_id::text);
  perform privado.quitar_exacto('cisterna-3h');
  select * into q from public.pedidos_agua where id = p_id;
  if q.estado = 'baja' then
    perform privado.poner_aviso('pedido:' || q.id || ':baja', r, 'cisterna', 'Falta agua en la cisterna',
      'Entrá, copiá el mensaje y mandáselo al aguatero.', privado.ahora(), v_acc, jsonb_build_object('pedido', q.id), 'pedido', q.id::text, true);
    perform privado.poner_aviso('pedido:' || q.id || ':3h', privado.admin(), 'cisterna', 'Nadie pidió el agua',
      'La cisterna está baja hace 3 horas y todavía no se pidió el camión.', greatest(q.baja_en + interval '3 hours', privado.ahora()), v_acc,
      jsonb_build_object('pedido', q.id), 'pedido', q.id::text, true);
    perform privado.programar_exacto('cisterna-3h', greatest(q.baja_en + interval '3 hours', privado.ahora()));
  elsif q.estado = 'pedida' then
    perform privado.poner_aviso('pedido:' || q.id || ':24h', privado.admin(), 'cisterna', 'Camión de agua sin confirmar',
      'Se pidió hace 24 horas y nadie marcó que cargaron.', q.pedida_en + interval '24 hours',
      '[{"id":"ya_cargaron","titulo":"Ya cargaron"}]', jsonb_build_object('pedido', q.id), 'pedido', q.id::text);
  end if;
end $$;

do $$ declare v text := pg_get_functiondef('privado.estado_base()'::regprocedure); n text; begin
  n := replace(v, '''enlace_aguatero'', case when me.id = v_r or me.es_admin then privado.enlace_aguatero() end',
    '''mensaje_aguatero'', case when me.id = v_r or me.es_admin then coalesce(privado.conf(''mensaje_aguatero''), ''Hola, necesito un camión de agua.'') end');
  if n = v then raise exception 'No se encontró el enlace del aguatero'; end if;
  execute n;
end $$;
drop function privado.enlace_aguatero();
delete from public.config where clave = 'telefono_aguatero';
revoke all on all functions in schema privado from public, anon, authenticated;
