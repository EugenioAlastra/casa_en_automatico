-- Pasadas 3 horas sin pedir el camión, el administrador y quien lo ayuda pueden mandarle un mensaje a la responsable con un toque.
alter table public.personas add column como_le_dice text not null default 'Mamá'; -- cómo llama a la responsable de la cisterna
create function privado.puede_recordar_agua(p_persona uuid, p_en timestamptz) returns uuid language sql stable set search_path = '' as $$
  select q.id from public.pedidos_agua q join public.personas p on p.id = p_persona
  where q.estado = 'baja' and q.baja_en <= p_en - interval '3 hours' and p.activo and (p.es_admin or p.avisa_demoras) and p.id is distinct from privado.conf('responsable_cisterna')::uuid limit 1 $$;
alter function privado.ejecutar(public.personas, text, jsonb, timestamptz) rename to ejecutar_recordar_previo;
create function privado.ejecutar(me public.personas, p_accion text, d jsonb, p_en timestamptz) returns jsonb language plpgsql set search_path = '' as $$
declare q uuid; r uuid := privado.conf('responsable_cisterna')::uuid; begin
  if p_accion <> 'recordar_agua' then return privado.ejecutar_recordar_previo(me, p_accion, d, p_en); end if;
  if not exists (select 1 from public.pedidos_agua where estado = 'baja') then return privado.no('El agua ya está pedida'); end if;
  q := privado.puede_recordar_agua(me.id, privado.ahora());
  if q is null or r is null then return privado.no('Se puede cuando pasaron 3 horas sin pedir el agua'); end if;
  if exists (select 1 from public.historial where accion = 'recordar_agua' and entidad_id = q::text and persona_id = me.id and registrado_en > privado.ahora() - interval '10 minutes') then
    return privado.no('Ya se lo mandaste recién'); end if;
  perform privado.poner_aviso(format('pedido:%s:recordar:%s:%s', q, me.id, extract(epoch from privado.ahora())::bigint), r, 'cisterna', 'Mensaje de ' || me.nombre,
    me.como_le_dice || ', se está por acabar el agua de la cisterna. No te olvides de pedir agua. Podés pedir desde la app directamente.',
    privado.ahora(), '[{"id":"agua_pedida","titulo":"Ya lo envié"}]', jsonb_build_object('pedido', q), 'pedido', q::text, true);
  perform privado.anotar(me.id, p_accion, 'agua', me.nombre || ' le recordó a ' || privado.nombre(r) || ' pedir el agua', p_en, 'pedido', q::text);
  return privado.listo(null, 'Listo, se lo mandé a ' || privado.nombre(r));
end $$;
do $$ declare v text; n text; begin
  v := pg_get_functiondef('public.estado_app()'::regprocedure);
  n := replace(v, '  if (r->''yo''->>''es_admin'')::boolean then', '  r := r || jsonb_build_object(''puede_recordar_agua'', privado.puede_recordar_agua((r->''yo''->>''id'')::uuid, privado.ahora()) is not null,
    ''agua_recordada'', (select jsonb_build_object(''por'', h.persona_id, ''en'', h.registrado_en) from public.historial h join public.pedidos_agua q on q.id::text = h.entidad_id and q.estado = ''baja'' where h.accion = ''recordar_agua'' order by h.id desc limit 1));
  if (r->''yo''->>''es_admin'')::boolean then'); if n = v then raise exception 'estado'; end if; execute n;
end $$;
revoke all on all functions in schema privado from public, anon, authenticated;
