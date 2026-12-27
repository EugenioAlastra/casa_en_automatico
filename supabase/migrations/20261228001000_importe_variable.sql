-- Las cuotas (la que se aprueba en el banco y la que se debita sola) cambian todos los meses: nunca se guarda el importe anterior como si fuera el de este mes.
-- Los próximos pagos toman como referencia lo último que se pagó, salvo que ya tengan su importe cargado.
create function privado.referencia(p_concepto text, p_n numeric) returns void language plpgsql set search_path = '' as $$
declare v uuid; begin
  for v in update public.pagos set importe = p_n where concepto_id = p_concepto and estado = 'pendiente' and not importe_confirmado returning id loop perform privado.programar_pago(v); end loop;
end $$;

alter function privado.ejecutar(public.personas, text, jsonb, timestamptz) rename to ejecutar_numero_previo;
create function privado.ejecutar(me public.personas, p_accion text, d jsonb, p_en timestamptz) returns jsonb language plpgsql set search_path = '' as $$
declare r jsonb; p public.pagos; c public.conceptos; n numeric; begin
  if p_accion = 'poner_importe' then
    if not me.ve_importes then return privado.no('No tenés permiso para los pagos'); end if;
    n := nullif(d->>'importe', '')::numeric; if n is null or n <= 0 or n > 1e9 then return privado.no('Escribí un importe mayor que cero'); end if;
    update public.pagos set importe = n, importe_confirmado = true where id = (d->>'pago')::uuid and estado = 'pagado' and importe is null returning * into p;
    if p.id is null then return privado.no('Ese pago ya tiene importe'); end if;
    select * into c from public.conceptos where id = p.concepto_id;
    if c.mensual and not exists (select 1 from public.pagos where concepto_id = c.id and estado = 'pagado' and importe is not null and periodo > p.periodo) then
      perform privado.cambiar_precio(c.id, n, me.id); perform privado.referencia(c.id, n); end if;
    perform privado.aumento_pago(p.id);
    return privado.listo(privado.anotar(me.id, p_accion, 'pagos', me.nombre || ' puso el importe de ' || c.nombre || ' de ' || privado.mes_txt(p.periodo), p_en, 'pago', p.id::text, n));
  end if;
  if p_accion in ('pagado','debito_si') then
    select g.* into p from public.pagos g join public.conceptos k on k.id = g.concepto_id
      where g.id = (d->>'pago')::uuid and g.estado = 'pendiente' and k.tipo in ('aprobacion','debito');
    if p.id is not null and not p.importe_confirmado and p.importe is not null and nullif(d->>'importe', '') is null then update public.pagos set importe = null where id = p.id; end if;
  end if;
  r := privado.ejecutar_numero_previo(me, p_accion, d, p_en);
  if p.id is not null then
    if not (r->>'ok')::boolean then update public.pagos set importe = p.importe where id = p.id;
    elsif nullif(d->>'importe', '') is not null then
      -- El mes que viene ya creado toma como referencia lo que se pagó ahora.
      perform privado.referencia(p.concepto_id, (d->>'importe')::numeric); perform privado.aumento_pago(p.id); end if;
  end if;
  return r;
end $$;
revoke all on all functions in schema privado from public, anon, authenticated;
