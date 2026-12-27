-- El comprobante que manda la empresa marca el pago solo, si coinciden la empresa, el importe exacto y la fecha. Si algo no coincide, no se toca nada.
create or replace function privado.quien(p uuid, t timestamptz) returns text language sql stable set search_path = '' as
$$ select case when p is null then 'el comprobante del correo' else privado.nombre(p) end || ' (' || privado.dia_txt((t at time zone 'America/Argentina/Mendoza')::date) || ', ' || to_char(t at time zone 'America/Argentina/Mendoza', 'HH24:MI') || ')' $$;

create function privado.recibir_comprobante(f jsonb) returns text language plpgsql set search_path = '' as $$
declare c public.conceptos; p public.pagos; n numeric; v date; v_en timestamptz; begin
  select * into c from public.conceptos where id = f->>'concepto' and tipo = 'factura' and activo;
  if c.id is null or not privado.dominio_permitido(f->>'dominio', privado.conf('correo_' || c.id)) or not coalesce((f->>'autentico')::boolean, false) then return 'ignorada'; end if;
  begin n := (f->>'importe')::numeric; v := (f->>'fecha')::date; exception when others then return 'sin coincidencia'; end;
  if n is null or v is null or v > privado.hoy()
    or (select count(*) from public.pagos where concepto_id = c.id and estado = 'pendiente' and importe_confirmado and importe = n and v >= vence - 60) <> 1 then return 'sin coincidencia'; end if;
  select * into p from public.pagos where concepto_id = c.id and estado = 'pendiente' and importe_confirmado and importe = n and v >= vence - 60;
  v_en := case when v = privado.hoy() then privado.ahora() else privado.a_las(v, 12) end;
  update public.pagos set estado = 'pagado', pagado_en = v_en, pagado_por = null, medio = 'enlace' where id = p.id;
  perform privado.cancelar_avisos('pago', p.id::text);
  update public.conceptos set cobro_cambio = null where id = c.id;
  perform privado.cambiar_precio(c.id, n, null);
  perform privado.anotar(null, 'pagado', 'pagos', c.nombre || ': llegó el comprobante, quedó como pagado', null, 'pago', p.id::text, n, to_jsonb(p), true, jsonb_build_object('medio', 'enlace'));
  return 'pagada';
end $$;

create or replace function privado.recibir_factura(f jsonb) returns text language plpgsql set search_path = '' as $$
declare r text; begin
  if (f->>'comprobante')::boolean then return privado.recibir_comprobante(f); end if;
  r := privado.recibir_factura_base(f);
  if r = 'cargada' and f->>'dias' ~ '^\d{1,3}$' and (f->>'dias')::int between 15 and 100 then
    update public.pagos set dias = (f->>'dias')::int where clave = (f->>'concepto') || ':' || left(f->>'vence', 7); end if;
  return r;
end $$;

create or replace function public.correo_sincronizar(p_clave text, p_facturas jsonb default null) returns jsonb language plpgsql security definer set search_path = '' as $$
declare r jsonb := '{}'; v_mails jsonb; f jsonb; begin
  if p_clave is null or p_clave is distinct from (select valor from privado.ajustes where clave = 'clave_correo') then raise exception 'Clave incorrecta' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(4200);
  if p_facturas is not null then
    if jsonb_typeof(p_facturas) <> 'array' or jsonb_array_length(p_facturas) > 50 then raise exception 'Formato incorrecto'; end if;
    for f in select value from jsonb_array_elements(p_facturas) loop r := r || jsonb_build_object(coalesce(f->>'id', '?'), privado.recibir_factura(f)); end loop;
    insert into public.latidos values ('correo', privado.ahora(), true, null) on conflict (proceso) do update set ultimo = excluded.ultimo, ok = true, detalle = null;
    perform privado.despachar();
    return jsonb_build_object('resultado', r);
  end if;
  -- Respaldo por correo: avisos de pago que no llegaron, o que vencen hoy y nadie respondió en 3 horas.
  with t as (
    update public.avisos a set respaldo_en = privado.ahora() from public.pagos p, public.personas x
    where a.respaldo_en is null and a.entidad = 'pago' and a.entidad_id = p.id::text and p.estado = 'pendiente' and x.id = a.para and x.email is not null
      and a.momento > privado.ahora() - interval '2 days'
      and (a.estado = 'fallo' or (a.estado = 'enviado' and a.respondido_en is null and a.enviado_en < privado.ahora() - interval '3 hours' and privado.habil_anterior(p.vence) <= privado.hoy() and not p.vence_estimado))
    returning x.email, p.id pago, a.titulo, a.cuerpo, a.momento)
  select coalesce(jsonb_agg(jsonb_build_object('para', email, 'asunto', titulo, 'texto', cuerpo)), '[]') into v_mails from (select distinct on (email, pago) * from t order by email, pago, momento desc) z;
  return jsonb_build_object('correos', v_mails, 'admin', (select email from public.personas where id = privado.admin()),
    'remitentes', (select coalesce(jsonb_object_agg(id, privado.conf('correo_' || id)), '{}') from public.conceptos where activo and tipo = 'factura'),
    'cron_ok', coalesce((select ok and ultimo > privado.ahora() - interval '150 minutes' from public.latidos where proceso = 'cada_hora'), false),
    -- Solo se revisa cada 4 horas cuando se espera una factura o el comprobante de su pago.
    'seguido', exists (select 1 from public.pagos p join public.conceptos c on c.id = p.concepto_id where c.tipo = 'factura' and p.estado = 'pendiente' and p.vence between privado.hoy() - 10 and privado.hoy() + 12));
end $$;
revoke all on all functions in schema privado from public, anon, authenticated;
