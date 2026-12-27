-- Si el aviso se adelanta por fin de semana o feriado, el último día hábil ofrece "Ya lo pagué", no "Recordar mañana".
create or replace function privado.avisar_pago(p public.pagos, p_clave text, p_para uuid, p_momento timestamptz, p_ya boolean default false)
returns void language plpgsql set search_path = '' as $$
declare c public.conceptos; d date := (p_momento at time zone 'America/Argentina/Mendoza')::date;
  v_cuando text; v_cuerpo text; v_acc jsonb; v_mio boolean; v_plata text; v_limite date := privado.habil_anterior(p.vence); begin
  select * into c from public.conceptos where id = p.concepto_id;
  v_mio := p_para = c.responsable or p.anotado = p_para;
  v_plata := privado.pesos(p.importe) || case when p.importe is not null and not p.importe_confirmado then ' (a confirmar)' else '' end;
  v_cuando := case
    when c.id = 'camion' then case when c.titular is not null then 'Es para ' || c.titular else 'Ya cargaron la cisterna' end
    when p.vence < d and p.vence_estimado then 'Sigue pendiente'
    when p.vence < d then 'Venció el ' || privado.dia_txt(p.vence)
    when p.vence_estimado then 'Puede vencer desde ' || case when p.vence = d then 'hoy' else 'el ' || privado.dia_txt(p.vence) end
    when p.vence = d then 'Vence hoy'
    when p.vence = d + 1 then 'Vence mañana'
    else 'Vence el ' || privado.dia_txt(p.vence) end;
  v_cuerpo := v_plata || '. ' || v_cuando || '.';
  if c.tipo = 'aprobacion' then v_cuerpo := 'Hay que entrar a ' || coalesce(c.cuenta, 'el banco') || ' y aprobar la cuota. ' || v_cuerpo; end if;
  if c.tipo = 'presencial' then v_cuerpo := 'Se paga en persona. ' || v_cuando || '.'; end if;
  if not v_mio and c.tipo <> 'presencial' then v_cuerpo := 'Sigue pendiente. ' || v_cuerpo; end if;

  v_acc := case
    when c.tipo = 'presencial' and p.anotado is null then '[{"id":"voy_yo","titulo":"Voy yo"},{"id":"pagado","titulo":"Ya la pagué"}]'::jsonb
    when c.tipo = 'presencial' then '[{"id":"pagado","titulo":"Ya la pagué"}]'::jsonb
    when not v_mio then '[]'::jsonb
    when c.tipo = 'aprobacion' then '[{"id":"pagado","titulo":"Ya la aprobé"},{"id":"recordar_manana","titulo":"Recordar mañana"}]'::jsonb
    else jsonb_build_array(
      case when p.enlace is not null then jsonb_build_object('id','abrir','titulo','Pagar','url',p.enlace) else '{"id":"ver","titulo":"Pagar"}'::jsonb end,
      case when d < v_limite - 1 then '{"id":"recordar_manana","titulo":"Recordar mañana"}'::jsonb
           when c.permite_efectivo then '{"id":"efectivo","titulo":"Pagué en efectivo"}'::jsonb
           else '{"id":"pagado","titulo":"Ya lo pagué"}'::jsonb end) end;
  if c.tipo = 'aprobacion' and v_mio and d >= v_limite - 1 then v_acc := '[{"id":"pagado","titulo":"Ya la aprobé"}]'::jsonb; end if;
  perform privado.poner_aviso(p_clave, p_para, 'pago', c.nombre, v_cuerpo, p_momento, v_acc,
    jsonb_build_object('pago', p.id), 'pago', p.id::text, p_ya);
end $$;

-- Rehace los avisos ya programados con los botones y feriados corregidos.
do $$ declare v uuid; begin
  for v in select id from public.pagos where estado = 'pendiente' loop perform privado.programar_pago(v); end loop;
end $$;
