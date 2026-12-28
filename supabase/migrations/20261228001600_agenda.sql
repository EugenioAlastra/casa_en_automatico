-- El camión lo pide solo quien tiene esa tarea (o el administrador): quien ayuda se entera de la demora, pero no lo marca.
-- Además, los próximos repartos de bidones, para la agenda de la semana.
do $$ declare v text; n text; f regprocedure; begin
  select p.oid::regprocedure into strict f from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'privado' and p.prosrc like '%not me.avisa_demoras and me.id is distinct%';
  execute replace(pg_get_functiondef(f), 'not me.avisa_demoras and me.id is distinct', 'me.id is distinct');
  v := pg_get_functiondef('privado.poner_aviso(text,uuid,text,text,text,timestamptz,jsonb,jsonb,text,text,boolean)'::regprocedure);
  n := replace(v, 'p_momento, p_acciones, p_datos, p_entidad, p_entidad_id, p_ya);', 'p_momento,
        (select coalesce(jsonb_agg(z), ''[]'') from jsonb_array_elements(p_acciones) z where z->>''id'' <> ''agua_pedida''), p_datos, p_entidad, p_entidad_id, p_ya);');
  if n = v then raise exception 'No se encontró la copia del aviso'; end if; execute n;
  v := pg_get_functiondef('privado.estado_base()'::regprocedure);
  n := replace(replace(v, ' or me.avisa_demoras', ''), '''reparto_salteado'',', '''repartos'', (select coalesce(jsonb_agg(f order by f), ''[]'') from (select privado.hoy() + i f from generate_series(0, 7) i) z
      where f >= privado.reparto_util() and privado.es_reparto(f) and not exists (select 1 from public.repartos_salteados s where s.fecha = f)),
    ''reparto_salteado'',');
  if n like '%avisa_demoras%' or n not like '%''repartos''%' then raise exception 'No se encontró el estado'; end if; execute n;
end $$;
revoke all on all functions in schema privado from public, anon, authenticated;
