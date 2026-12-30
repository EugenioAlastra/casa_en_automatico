-- El recordatorio del agua va por WhatsApp: se abre su chat con el texto escrito y la persona toca "Enviar".
alter table public.personas add column telefono text check (telefono ~ '^\d{8,15}$');
create function privado.enlace_recordar(p_persona uuid) returns text language sql stable set search_path = '' as $$
  select 'https://wa.me/' || coalesce(r.telefono, '') || '?text=' || privado.codificar_url(p.como_le_dice || ', se está por acabar el agua de la cisterna. No te olvides de pedir agua. Podés pedir desde la app directamente.')
  from public.personas p, public.personas r where p.id = p_persona and r.id = privado.conf('responsable_cisterna')::uuid and p.id <> r.id $$;
create or replace function privado.ejecutar(me public.personas, p_accion text, d jsonb, p_en timestamptz) returns jsonb language plpgsql set search_path = '' as $$
declare q uuid; r uuid := privado.conf('responsable_cisterna')::uuid; t text; begin
  if p_accion = 'guardar_telefono' then
    if not me.es_admin then return privado.no('Solo el administrador puede cambiarlo'); end if;
    t := regexp_replace(regexp_replace(coalesce(d->>'telefono', ''), '\D', '', 'g'), '^(00|0)', '');
    if t ~ '^\d{10}$' then t := '549' || t; elsif t ~ '^54[1-8]\d{9}$' then t := '549' || substr(t, 3); end if; -- WhatsApp pide el 9 en los celulares de Argentina
    if t = '' then t := null; elsif t !~ '^549\d{10}$' then return privado.no('Escribí los 10 números: el código de área sin el 0 y el celular sin el 15'); end if;
    update public.personas set telefono = t where id = r;
    perform privado.repartir_demoras(); -- los avisos ya programados llevan el enlace nuevo
    return privado.listo(privado.anotar(me.id, p_accion, 'config', me.nombre || case when t is null then ' borró' else ' cargó' end || ' el WhatsApp de ' || privado.nombre(r), p_en), 'Listo, guardado');
  elsif p_accion <> 'recordar_agua' then return privado.ejecutar_recordar_previo(me, p_accion, d, p_en); end if;
  q := privado.puede_recordar_agua(me.id, privado.ahora());
  if q is null or r is null then return privado.no('El agua ya está pedida, o todavía no pasaron 3 horas'); end if;
  -- Se abrió el chat: no hay forma de saber si tocó "Enviar", y así queda escrito.
  if not exists (select 1 from public.historial where accion = 'recordar_agua' and entidad_id = q::text and persona_id = me.id and registrado_en > privado.ahora() - interval '10 minutes') then
    perform privado.anotar(me.id, p_accion, 'agua', me.nombre || ' abrió el WhatsApp de ' || privado.nombre(r) || ' para recordarle el agua', p_en, 'pedido', q::text); end if;
  return privado.listo(null, '');
end $$;
do $$ declare v text; n text; begin
  v := pg_get_functiondef('public.estado_app()'::regprocedure);
  n := replace(v, '''puede_recordar_agua'', privado.puede_recordar_agua((r->''yo''->>''id'')::uuid, privado.ahora()) is not null,',
    '''recordar_agua'', case when privado.puede_recordar_agua((r->''yo''->>''id'')::uuid, privado.ahora()) is not null then privado.enlace_recordar((r->''yo''->>''id'')::uuid) end,'); if n = v then raise exception 'estado'; end if; execute n;
  -- El aviso de las 3 horas trae el botón, con el saludo de quien lo recibe.
  v := pg_get_functiondef('privado.poner_aviso(text,uuid,text,text,text,timestamptz,jsonb,jsonb,text,text,boolean)'::regprocedure);
  n := replace(v, '  insert into public.avisos as a (clave,', '  if p_clave ~ ''^pedido:[^:]+:3h'' and privado.enlace_recordar(p_para) is not null then
    p_acciones := jsonb_build_array(jsonb_build_object(''id'', ''abrir'', ''titulo'', ''Escribirle a '' || privado.nombre(privado.conf(''responsable_cisterna'')::uuid), ''url'', privado.enlace_recordar(p_para)))
      || (select coalesce(jsonb_agg(z), ''[]'') from jsonb_array_elements(p_acciones) z where z->>''id'' <> ''abrir''); end if;
  insert into public.avisos as a (clave,'); if n = v then raise exception 'aviso'; end if; execute n;
end $$;
revoke all on all functions in schema privado from public, anon, authenticated;
