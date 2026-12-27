-- Ley 27.399: los trasladables que caen martes o miércoles pasan al lunes anterior; jueves o viernes, al lunes siguiente.
create function privado.trasladar(d date) returns date language sql immutable set search_path = '' as $$
  select case when to_char(d, 'MM-DD') not in ('06-17','08-17','10-12','11-20') then d
    when extract(isodow from d) in (2, 3) then d - (extract(isodow from d)::int - 1)
    when extract(isodow from d) in (4, 5) then d + (8 - extract(isodow from d)::int) else d end $$;
revoke all on function privado.trasladar(date) from public;

create or replace function public.tareas_feriados(p_anio int, p_lista jsonb, p_error text default null) returns jsonb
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
  -- La fuente a veces trae la fecha original de los trasladables (17/6, 17/8, 12/10 y 20/11).
  select jsonb_agg(jsonb_set(j, '{fecha}', to_jsonb(privado.trasladar((j->>'fecha')::date)::text))) into p_lista from jsonb_array_elements(p_lista) j;
  select string_agg(to_char(f.fecha, 'DD/MM'), ', ' order by f.fecha) into v_f from public.feriados f
    where extract(year from f.fecha) = p_anio and f.fecha >= privado.hoy() and f.tipo = 'feriado' and not exists (select 1 from jsonb_array_elements(p_lista) j where (j->>'fecha')::date = f.fecha);
  with nuevos as (
    insert into public.feriados (fecha, nombre, tipo, fuente)
    select (j->>'fecha')::date, left(j->>'nombre', 120), case j->>'tipo' when 'puente' then 'puente' when 'nolaborable' then 'no_laborable' else 'feriado' end, 'automática'
    from jsonb_array_elements(p_lista) j where extract(year from (j->>'fecha')::date) = p_anio
    on conflict do nothing returning fecha)
  select string_agg(to_char(fecha, 'DD/MM'), ', ' order by fecha) into v_n from nuevos where fecha >= privado.hoy();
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

-- Los que se habían cargado con la fecha original.
delete from public.feriados where fuente = 'automática' and privado.trasladar(fecha) <> fecha;
