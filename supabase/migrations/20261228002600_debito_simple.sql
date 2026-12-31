-- Débitos que solo se avisan (internet): unos días antes y el mismo día, sin pedir que se revise el saldo.
alter table public.conceptos add column pide_saldo boolean not null default true;
do $$ declare v text; n text; begin
  v := pg_get_functiondef('privado.programar_pago(uuid)'::regprocedure);
  n := replace(v, '  if c.tipo = ''debito'' then', $n$  if c.tipo = 'debito' and not c.pide_saldo then
    -- Siempre la misma cantidad de días antes, aunque el mes sea más corto. Se debita solo: no se adelanta por feriados ni es una demora.
    v_desde := p.vence - greatest(c.dia_vence - coalesce(c.dia_desde, c.dia_vence), 0);
    update public.pagos set avisa_desde = v_desde where id = p.id;
    if v_desde < p.vence then
      perform privado.poner_aviso(format('pago:%s:antes:%s', p.id, v_desde), c.responsable, 'debito', c.nombre,
        'El ' || privado.dia_txt(p.vence) || ' se debita solo' || coalesce(': ' || privado.pesos(p.importe), '') || coalesce(', de ' || c.cuenta, '') || '.', privado.a_las(v_desde, 10), '[]', jsonb_build_object('pago', p.id), 'pago', p.id::text);
    end if;
    perform privado.preguntar_debito(p, p.vence);
    return;
  end if;
  if c.tipo = 'debito' then$n$); if n = v then raise exception 'programar'; end if; execute n;
  v := pg_get_functiondef('privado.preguntar_debito(public.pagos,date)'::regprocedure);
  n := replace(v, '''¿Se debitó la cuota?''', 'case when c.pide_saldo then ''¿Se debitó la cuota?'' when p_dia = p.vence then ''Hoy se debita'' || coalesce('': '' || privado.pesos(p.importe), '''') || ''. ¿Ya se debitó?'' else ''¿Ya se debitó?'' end'); if n = v then raise exception 'preguntar'; end if; execute n;
end $$;
alter function privado.ejecutar(public.personas, text, jsonb, timestamptz) rename to ejecutar_saldo_previo;
create function privado.ejecutar(me public.personas, p_accion text, d jsonb, p_en timestamptz) returns jsonb language plpgsql set search_path = '' as $$
declare r jsonb := privado.ejecutar_saldo_previo(me, p_accion, d, p_en); k text; x record; begin
  if (r->>'ok')::boolean and p_accion in ('guardar_concepto','agregar_concepto') and d ? 'pide_saldo' then
    k := coalesce(d->>'id', (select entidad_id from public.historial where id = (r->>'historial_id')::bigint));
    update public.conceptos set pide_saldo = coalesce((d->>'pide_saldo')::boolean, true) where id = k and tipo = 'debito';
    for x in select id from public.pagos where concepto_id = k and estado = 'pendiente' loop perform privado.programar_pago(x.id); end loop;
  end if;
  return r;
end $$;
revoke all on all functions in schema privado from public, anon, authenticated;
