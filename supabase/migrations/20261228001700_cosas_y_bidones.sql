-- Bidones: un solo aviso, a las 07:00 del día que pasa el repartidor, y solo si alguien avisó que hay que sacarlos.
create or replace function privado.programar_bidones() returns void language plpgsql set search_path = '' as $$
declare f date; x record; t public.tandas_bidones; begin
  select * into t from public.tandas_bidones where estado in ('acabo','afuera');
  update public.avisos set estado = 'cancelado' where entidad = 'reparto' and estado = 'pendiente';
  if t.estado = 'acabo' then
    for f in select privado.hoy() + i from generate_series(0, 1) i loop
      continue when not privado.es_reparto(f) or f < t.fecha_prevista or privado.ahora() >= privado.a_las(f, 8);
      for x in select id from public.personas where activo and avisa_bidones loop
        -- Si se avisó entre las 07:00 y las 08:00 de ese mismo día, sale en el momento.
        perform privado.poner_aviso(format('reparto:%s:manana:%s', f, x.id), x.id, 'bidones', 'Hoy pasa el repartidor', 'Se acabó el agua: hay que sacar los bidones vacíos.',
          greatest(privado.a_las(f, 7), case when t.acabo_en >= privado.a_las(f, 7) then privado.ahora() end), '[{"id":"ya_saque","titulo":"Ya los saqué"}]', jsonb_build_object('fecha', f), 'reparto', f::text);
      end loop;
      perform privado.poner_aviso(format('reparto:%s:admin', f), privado.admin(), 'bidones', 'Bidones sin sacar',
        'Hoy pasa el repartidor y nadie marcó que los sacó.', privado.a_las(f, 8), '[{"id":"ya_saque","titulo":"Ya los saqué"}]', jsonb_build_object('fecha', f), 'reparto', f::text);
    end loop;
  end if;
  if t.estado = 'afuera' and (privado.es_reparto(privado.hoy()) or t.fecha_prevista = privado.hoy()) then
    for x in select id from public.personas where activo loop
      perform privado.poner_aviso(format('cambio:%s:%s:%s', t.id, privado.hoy(), x.id), x.id, 'bidones', 'Bidones', '¿Ya cambiaron los bidones?',
        privado.a_las(privado.hoy(), 18), '[{"id":"ya_cambiaron","titulo":"Sí"},{"id":"no_paso","titulo":"No pasó"}]', '{}', 'tanda', t.id::text);
    end loop;
  end if;
end $$;

-- Cosas propias de la agenda, con día y, si importa, hora.
create table public.cosas (
  id uuid primary key default gen_random_uuid(), texto text not null check (length(texto) between 1 and 80), dia date not null, hora time,
  para uuid references public.personas(id), creada_por uuid not null references public.personas(id), estado text not null default 'pendiente' check (estado in ('pendiente','hecha','borrada')));
alter table public.cosas enable row level security;
revoke all on public.cosas from anon, authenticated;
create trigger pulso_cosas after insert or update or delete on public.cosas for each statement execute function privado.latir_pulso();
alter table public.historial drop constraint historial_tema_check;
alter table public.historial add constraint historial_tema_check check (tema in ('pagos','agua','compras','config','agenda'));

alter function privado.ejecutar(public.personas, text, jsonb, timestamptz) rename to ejecutar_cosas_previo;
create function privado.ejecutar(me public.personas, p_accion text, d jsonb, p_en timestamptz) returns jsonb language plpgsql set search_path = '' as $$
declare k public.cosas; t text := left(trim(d->>'texto'), 80); f date; h time; begin
  if p_accion = 'agregar_cosa' then
    if coalesce(t, '') = '' then return privado.no('Escribí qué hay que hacer'); end if;
    begin f := (d->>'dia')::date; h := nullif(d->>'hora', '')::time; exception when others then return privado.no('Revisá el día y la hora'); end;
    if f is null or f < privado.hoy() or f > privado.hoy() + 730 then return privado.no('Elegí un día de hoy en adelante'); end if;
    if nullif(d->>'para', '') is not null and not exists (select 1 from public.personas where id::text = d->>'para' and activo) then return privado.no('No encontré a esa persona'); end if;
    insert into public.cosas (texto, dia, hora, para, creada_por) values (t, f, h, nullif(d->>'para', '')::uuid, me.id) returning * into k;
    return privado.listo(privado.anotar(me.id, p_accion, 'agenda', me.nombre || ' anotó para el ' || privado.dia_txt(f) || coalesce(', ' || to_char(h, 'HH24:MI'), '') || ': ' || t, p_en, 'cosa', k.id::text),
      'Listo. Quedó para el ' || privado.dia_txt(f) || coalesce(' a las ' || to_char(h, 'HH24:MI'), ''));
  elsif p_accion in ('cosa_hecha','borrar_cosa') then
    select * into k from public.cosas where id::text = d->>'id' for update;
    if k.id is null or k.estado <> 'pendiente' then return privado.no('Eso ya no estaba pendiente'); end if;
    if p_accion = 'borrar_cosa' and me.id <> k.creada_por and not me.es_admin then return privado.no('Eso lo anotó ' || privado.nombre(k.creada_por)); end if;
    update public.cosas set estado = case when p_accion = 'cosa_hecha' then 'hecha' else 'borrada' end where id = k.id;
    return privado.listo(privado.anotar(me.id, p_accion, 'agenda', me.nombre || case when p_accion = 'cosa_hecha' then ' marcó como hecho: ' else ' borró de la agenda: ' end || k.texto, p_en, 'cosa', k.id::text));
  end if;
  return privado.ejecutar_cosas_previo(me, p_accion, d, p_en);
end $$;

do $$ declare v text := pg_get_functiondef('privado.estado_base()'::regprocedure); n text; begin
  -- Sin avisos «por si hay bidones vacíos», la agenda ya no necesita la lista de repartos.
  n := regexp_replace(v, '''repartos'', \(select coalesce.*?s\.fecha = f\)\),\s+', '''cosas'', (select coalesce(jsonb_agg(jsonb_build_object(''id'', k.id, ''texto'', k.texto, ''dia'', k.dia, ''hora'', to_char(k.hora, ''HH24:MI''), ''para'', k.para, ''creada_por'', k.creada_por) order by k.dia, k.hora), ''[]'') from public.cosas k where k.estado = ''pendiente''),
    ');
  if n = v or n like '%''repartos''%' then raise exception 'No se encontró el estado'; end if; execute n;
end $$;
select privado.programar_bidones();
revoke all on all functions in schema privado from public, anon, authenticated;
