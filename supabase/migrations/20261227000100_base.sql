-- Casa en Automático · etapa 1 · tablas y reglas
-- Las tablas no se leen ni se escriben directo: todo pasa por funciones que
-- verifican quién es la persona y dejan registro en el historial.

create schema if not exists privado;
revoke all on schema privado from public;

create table public.personas (
  id uuid primary key default gen_random_uuid(),
  nombre text not null check (length(trim(nombre)) between 1 and 40),
  email text unique check (email = lower(email)),
  user_id uuid unique references auth.users(id) on delete set null,
  es_admin boolean not null default false,
  vista_simple boolean not null default true,
  ve_importes boolean not null default true,
  avisa_bidones boolean not null default true,
  avisa_patentes boolean not null default true,
  activo boolean not null default true,
  orden int not null default 0
);

create table public.conceptos (
  id text primary key,
  nombre text not null,
  tipo text not null check (tipo in ('factura','transferencia','aprobacion','debito','presencial')),
  categoria text not null,
  mensual boolean not null default true,
  dia_vence int check (dia_vence between 1 and 28),
  dia_hasta int check (dia_hasta between 1 and 28),
  vence_estimado boolean not null default false,
  dias_aviso int[] not null default '{3,1,0}',
  importe numeric(14,2) check (importe >= 0),
  importe_fijo boolean not null default false,
  alias text,
  titular text,
  cobro_cambio text,
  cuenta text,
  permite_efectivo boolean not null default false,
  responsable uuid references public.personas(id),
  activo boolean not null default true,
  orden int not null default 0
);

create table public.precios_historial (
  id bigint generated always as identity primary key,
  concepto_id text not null references public.conceptos(id),
  importe numeric(14,2),
  desde timestamptz not null,
  persona_id uuid references public.personas(id)
);

create table public.pedidos_agua (
  id uuid primary key default gen_random_uuid(),
  estado text not null default 'baja' check (estado in ('baja','pedida','cargada','cancelada')),
  origen text not null default 'boton' check (origen in ('boton','sensor')),
  baja_en timestamptz not null, baja_por uuid references public.personas(id),
  pedida_en timestamptz, pedida_por uuid references public.personas(id),
  cargada_en timestamptz, cargada_por uuid references public.personas(id)
);
create unique index un_pedido_abierto on public.pedidos_agua ((true)) where estado in ('baja','pedida');

create table public.tandas_bidones (
  id uuid primary key default gen_random_uuid(),
  estado text not null check (estado in ('acabo','afuera','cambiados','cancelada')),
  fecha_prevista date,
  acabo_en timestamptz, acabo_por uuid references public.personas(id),
  afuera_en timestamptz, afuera_por uuid references public.personas(id),
  cambiados_en timestamptz, cambiados_por uuid references public.personas(id)
);
create unique index una_tanda_abierta on public.tandas_bidones ((true)) where estado in ('acabo','afuera');

-- Días en los que alguien avisó que no hacía falta sacar bidones.
create table public.repartos_salteados (
  fecha date primary key,
  persona_id uuid references public.personas(id)
);

create table public.pagos (
  id uuid primary key default gen_random_uuid(),
  clave text not null unique, -- impide crear dos veces el mismo pago
  concepto_id text not null references public.conceptos(id),
  periodo date not null,
  vence date not null,
  vence_estimado boolean not null default false,
  importe numeric(14,2) check (importe >= 0),
  importe_confirmado boolean not null default false,
  enlace text check (enlace ~ '^https://'),
  estado text not null default 'pendiente' check (estado in ('pendiente','pagado','anulado')),
  pagado_en timestamptz, pagado_por uuid references public.personas(id),
  medio text, cuenta text,
  saldo_ok_en timestamptz, saldo_ok_por uuid references public.personas(id),
  anotado uuid references public.personas(id),
  pedido_id uuid unique references public.pedidos_agua(id),
  consumo numeric(12,2), consumo_unidad text, detalle jsonb not null default '{}',
  creado_en timestamptz not null
);
create index pagos_estado on public.pagos (estado, vence);
create index pagos_concepto on public.pagos (concepto_id, periodo);

create table public.historial (
  id bigint generated always as identity primary key,
  en timestamptz not null,
  registrado_en timestamptz not null default now(),
  persona_id uuid references public.personas(id), -- null = lo hizo el sistema
  accion text not null,
  tema text not null check (tema in ('pagos','agua','compras','config')),
  texto text not null,
  importe numeric(14,2),
  entidad text, entidad_id text,
  detalle jsonb not null default '{}',
  previo jsonb,
  deshacible boolean not null default false,
  clave uuid unique -- evita duplicar una acción reenviada sin conexión
);
create index historial_entidad on public.historial (entidad, entidad_id, id);

create table public.avisos (
  id uuid primary key default gen_random_uuid(),
  token uuid not null unique default gen_random_uuid(),
  clave text not null unique, -- impide mandar dos veces el mismo aviso
  para uuid not null references public.personas(id),
  tipo text not null,
  titulo text not null,
  cuerpo text not null,
  acciones jsonb not null default '[]',
  datos jsonb not null default '{}',
  entidad text, entidad_id text,
  momento timestamptz not null,
  estado text not null default 'pendiente' check (estado in ('pendiente','enviando','enviado','fallo','cancelado')),
  tomado_en timestamptz, intentos int not null default 0,
  enviado_en timestamptz, abierto_en timestamptz, respondido_en timestamptz, respuesta text,
  error text
);
create index avisos_pendientes on public.avisos (momento) where estado in ('pendiente','enviando');
create index avisos_entidad on public.avisos (entidad, entidad_id);

create table public.suscripciones (
  endpoint text primary key check (endpoint ~ '^https://'),
  persona_id uuid not null references public.personas(id) on delete cascade,
  datos jsonb not null,
  dispositivo text,
  creada_en timestamptz not null default now()
);

create table public.feriados (
  fecha date primary key,
  nombre text not null,
  tipo text not null default 'feriado' check (tipo in ('feriado','puente','no_laborable')),
  fuente text not null default 'inicial'
);

create table public.config (clave text primary key, valor text);
create table public.toques (
  id bigint generated always as identity primary key,
  persona_id uuid not null references public.personas(id),
  en timestamptz not null default now(),
  que text not null
);
create table public.latidos (proceso text primary key, ultimo timestamptz, ok boolean not null default true, detalle text);
create table public.pulso (id int primary key default 1 check (id = 1), version bigint not null default 0);
insert into public.pulso default values;

-- Claves internas (VAPID y la de las tareas programadas): se generan solas.
create table privado.ajustes (clave text primary key, valor text not null);

-- ---------- Seguridad ----------
do $$ declare t text; begin
  foreach t in array array['personas','conceptos','precios_historial','pedidos_agua','tandas_bidones','repartos_salteados',
    'pagos','historial','avisos','suscripciones','feriados','config','toques','latidos','pulso'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end $$;
alter table privado.ajustes enable row level security;

create function privado.no_tocar_historial() returns trigger language plpgsql set search_path = '' as $$
begin raise exception 'El historial no se edita ni se borra'; end $$;
create trigger historial_intocable before update or delete on public.historial
  for each row execute function privado.no_tocar_historial();
create trigger historial_intocable_t before truncate on public.historial
  for each statement execute function privado.no_tocar_historial();
create trigger precios_intocables before update or delete on public.precios_historial
  for each row execute function privado.no_tocar_historial();
create trigger precios_intocables_t before truncate on public.precios_historial
  for each statement execute function privado.no_tocar_historial();

-- ---------- Fechas ----------
create function privado.ahora() returns timestamptz language sql stable set search_path = '' as
$$ select coalesce(nullif(current_setting('app.ahora', true), '')::timestamptz, now()) $$;
create function privado.hoy() returns date language sql stable set search_path = '' as
$$ select (privado.ahora() at time zone 'America/Argentina/Mendoza')::date $$;
create function privado.a_las(d date, h int) returns timestamptz language sql stable set search_path = '' as
$$ select (d + make_time(h, 0, 0)) at time zone 'America/Argentina/Mendoza' $$;
create function privado.es_habil(d date) returns boolean language sql stable set search_path = '' as
$$ select extract(isodow from d) < 6 and not exists (select 1 from public.feriados f where f.fecha = d) $$;
create function privado.habil_anterior(d date) returns date language plpgsql stable set search_path = '' as $$
begin while not privado.es_habil(d) loop d := d - 1; end loop; return d; end $$;
create function privado.habil_siguiente(d date) returns date language plpgsql stable set search_path = '' as $$
begin while not privado.es_habil(d) loop d := d + 1; end loop; return d; end $$;
create function privado.habiles_antes(d date, n int) returns date language plpgsql stable set search_path = '' as $$
begin while n > 0 loop d := d - 1; if privado.es_habil(d) then n := n - 1; end if; end loop; return d; end $$;
create function privado.es_reparto(d date) returns boolean language sql stable set search_path = '' as
$$ select extract(isodow from d) in (3, 6) and not exists (select 1 from public.feriados f where f.fecha = d and f.tipo = 'feriado') $$;
create function privado.proximo_reparto(d date) returns date language plpgsql stable set search_path = '' as $$
begin while not privado.es_reparto(d) loop d := d + 1; end loop; return d; end $$;
-- A partir de las 08:00 el reparto de hoy ya no se considera a tiempo.
create function privado.reparto_util() returns date language sql stable set search_path = '' as
$$ select privado.proximo_reparto(case when privado.ahora() < privado.a_las(privado.hoy(), 8) then privado.hoy() else privado.hoy() + 1 end) $$;

create function privado.pesos(n numeric) returns text language sql immutable set search_path = '' as
$$ select case when n is null then 'Importe a confirmar' else '$' || replace(to_char(round(n), 'FM999,999,999,990'), ',', '.') end $$;
create function privado.dia_txt(d date) returns text language sql immutable set search_path = '' as
$$ select (array['lunes','martes','miércoles','jueves','viernes','sábado','domingo'])[extract(isodow from d)::int] || ' ' || extract(day from d)::int $$;
create function privado.mes_txt(d date) returns text language sql immutable set search_path = '' as
$$ select (array['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'])[extract(month from d)::int] $$;
create function privado.codificar_url(t text) returns text language sql immutable set search_path = '' as $$
  select coalesce(string_agg(case when b between 48 and 57 or b between 65 and 90 or b between 97 and 122 or b in (45,46,95,126)
    then chr(b) else '%' || upper(lpad(to_hex(b), 2, '0')) end, '' order by i), '')
  from (select i, get_byte(convert_to(t, 'UTF8'), i) b from generate_series(0, octet_length(convert_to(t, 'UTF8')) - 1) i) x $$;

-- ---------- Personas ----------
create function privado.yo() returns public.personas language sql stable security definer set search_path = '' as
$$ select p from public.personas p where p.user_id = auth.uid() and p.activo $$;
create function privado.admin() returns uuid language sql stable set search_path = '' as
$$ select id from public.personas where es_admin and activo order by orden limit 1 $$;
create function privado.nombre(p uuid) returns text language sql stable set search_path = '' as
$$ select coalesce((select nombre from public.personas where id = p), 'El sistema') $$;
create function privado.conf(c text) returns text language sql stable set search_path = '' as
$$ select nullif(valor, '') from public.config where clave = c $$;

create function privado.latir_pulso() returns trigger language plpgsql set search_path = '' as $$
begin update public.pulso set version = version + 1 where id = 1; return null; end $$;
do $$ declare t text; begin
  foreach t in array array['personas','conceptos','pedidos_agua','tandas_bidones','repartos_salteados','pagos','config'] loop
    execute format('create trigger pulso_%1$s after insert or update or delete on public.%1$I for each statement execute function privado.latir_pulso()', t);
  end loop;
end $$;

-- ---------- Historial ----------
create function privado.anotar(p_persona uuid, p_accion text, p_tema text, p_texto text, p_en timestamptz default null,
  p_entidad text default null, p_entidad_id text default null, p_importe numeric default null,
  p_previo jsonb default null, p_deshacible boolean default false, p_detalle jsonb default '{}') returns bigint
language plpgsql set search_path = '' as $$
declare v_id bigint; begin
  insert into public.historial (en, registrado_en, persona_id, accion, tema, texto, importe, entidad, entidad_id, previo, deshacible, detalle, clave)
  values (coalesce(p_en, privado.ahora()), privado.ahora(), p_persona, p_accion, p_tema, p_texto, p_importe, p_entidad, p_entidad_id, p_previo, p_deshacible, p_detalle,
    case when p_persona is not null then nullif(current_setting('app.clave', true), '')::uuid end)
  returning id into v_id;
  -- La clave identifica una sola fila: la principal de la acción.
  if p_persona is not null then perform set_config('app.clave', '', true); end if;
  return v_id;
end $$;

-- ---------- Avisos ----------
create function privado.poner_aviso(p_clave text, p_para uuid, p_tipo text, p_titulo text, p_cuerpo text, p_momento timestamptz,
  p_acciones jsonb default '[]', p_datos jsonb default '{}', p_entidad text default null, p_entidad_id text default null,
  p_ya boolean default false) returns void language plpgsql set search_path = '' as $$
begin
  if p_para is null or not exists (select 1 from public.personas where id = p_para and activo) then return; end if;
  if not p_ya and p_momento < privado.ahora() then return; end if;
  insert into public.avisos as a (clave, para, tipo, titulo, cuerpo, momento, acciones, datos, entidad, entidad_id)
  values (p_clave, p_para, p_tipo, p_titulo, p_cuerpo, p_momento, p_acciones, p_datos, p_entidad, p_entidad_id)
  on conflict (clave) do update set titulo = excluded.titulo, cuerpo = excluded.cuerpo, momento = excluded.momento,
    acciones = excluded.acciones, datos = excluded.datos, estado = 'pendiente', error = null
  where a.estado in ('pendiente','cancelado');
end $$;

create function privado.cancelar_avisos(p_entidad text, p_id text) returns void language sql set search_path = '' as
$$ update public.avisos set estado = 'cancelado' where entidad = p_entidad and entidad_id = p_id and estado = 'pendiente' $$;

create function privado.despachar() returns void language plpgsql set search_path = '' as $$
declare v_url text; v_clave text; begin
  if not exists (select 1 from public.avisos where momento <= privado.ahora()
    and (estado = 'pendiente' or (estado = 'enviando' and tomado_en < privado.ahora() - interval '15 minutes'))) then return; end if;
  if to_regnamespace('net') is null then return; end if;
  select valor into v_url from privado.ajustes where clave = 'url_funcion';
  select valor into v_clave from privado.ajustes where clave = 'clave_tareas';
  if v_url is null or v_clave is null then return; end if;
  execute 'select net.http_post(url := $1, body := $2, headers := $3, timeout_milliseconds := 30000)'
    using v_url, '{"tarea":"enviar"}'::jsonb, jsonb_build_object('Content-Type', 'application/json', 'x-clave', v_clave);
end $$;

-- Avisos que no pueden esperar a la consulta de cada hora (las 3 horas de la cisterna).
create function privado.programar_exacto(p_nombre text, p_momento timestamptz) returns void language plpgsql set search_path = '' as $$
declare m timestamp := (p_momento + interval '1 minute') at time zone 'UTC'; begin
  if to_regnamespace('cron') is null then return; end if;
  execute 'select cron.schedule($1, $2, $3)' using p_nombre,
    format('%s %s %s %s *', extract(minute from m)::int, extract(hour from m)::int, extract(day from m)::int, extract(month from m)::int),
    'select privado.despachar()';
end $$;
create function privado.quitar_exacto(p_nombre text) returns void language plpgsql set search_path = '' as $$
begin
  if to_regnamespace('cron') is null then return; end if;
  execute 'select cron.unschedule(jobid) from cron.job where jobname = $1' using p_nombre;
end $$;

-- ---------- Avisos de pagos ----------
create function privado.avisar_pago(p public.pagos, p_clave text, p_para uuid, p_momento timestamptz, p_ya boolean default false)
returns void language plpgsql set search_path = '' as $$
declare c public.conceptos; d date := (p_momento at time zone 'America/Argentina/Mendoza')::date;
  v_cuando text; v_cuerpo text; v_acc jsonb; v_mio boolean; v_plata text; begin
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
      case when d < p.vence - 1 then '{"id":"recordar_manana","titulo":"Recordar mañana"}'::jsonb
           when c.permite_efectivo then '{"id":"efectivo","titulo":"Pagué en efectivo"}'::jsonb
           else '{"id":"pagado","titulo":"Ya lo pagué"}'::jsonb end) end;
  if c.tipo = 'aprobacion' and v_mio and d >= p.vence - 1 then v_acc := '[{"id":"pagado","titulo":"Ya la aprobé"}]'::jsonb; end if;
  perform privado.poner_aviso(p_clave, p_para, 'pago', c.nombre, v_cuerpo, p_momento, v_acc,
    jsonb_build_object('pago', p.id), 'pago', p.id::text, p_ya);
end $$;

create function privado.programar_pago(p_id uuid) returns void language plpgsql set search_path = '' as $$
declare p public.pagos; c public.conceptos; v date; n int; adm uuid := privado.admin(); x uuid; f date; begin
  perform privado.cancelar_avisos('pago', p_id::text);
  select * into p from public.pagos where id = p_id;
  if p.estado is distinct from 'pendiente' then return; end if;
  select * into c from public.conceptos where id = p.concepto_id;

  if c.tipo = 'debito' then
    f := privado.habiles_antes(p.vence, 3);
    if p.saldo_ok_en is null then
      foreach n in array array[3, 1] loop
        f := privado.habiles_antes(p.vence, n);
        perform privado.poner_aviso(format('pago:%s:saldo%s', p.id, n), c.responsable, 'saldo', c.nombre,
          format('El %s se debita: %s%s. Fijate que haya saldo en la cuenta del %s.', extract(day from p.vence)::int, privado.pesos(p.importe),
            case when p.importe is not null then ' (puede cambiar)' else '' end, coalesce(c.cuenta, 'banco')),
          privado.a_las(f, 10), '[{"id":"hay_saldo","titulo":"Hay saldo"}]', jsonb_build_object('pago', p.id), 'pago', p.id::text);
      end loop;
      perform privado.poner_aviso(format('pago:%s:saldo_admin', p.id), adm, 'saldo', c.nombre,
        'Nadie confirmó que haya saldo para el débito del ' || privado.dia_txt(p.vence) || '.',
        privado.a_las(f, 18), '[{"id":"hay_saldo","titulo":"Hay saldo"}]', jsonb_build_object('pago', p.id), 'pago', p.id::text);
    end if;
    perform privado.preguntar_debito(p, privado.habil_siguiente(p.vence) + 1);
    return;
  end if;

  if c.id = 'camion' then return; end if; -- nace con aviso inmediato y sigue con la repetición diaria

  -- Si vence en fin de semana o feriado, todo se adelanta al día hábil anterior.
  v := privado.habil_anterior(p.vence);
  foreach n in array c.dias_aviso loop
    if c.tipo = 'presencial' and p.anotado is null then
      for x in select id from public.personas where activo and avisa_patentes loop
        perform privado.avisar_pago(p, format('pago:%s:%s:%s', p.id, n, x), x, privado.a_las(v - n, 10));
      end loop;
    else
      x := coalesce(p.anotado, c.responsable);
      perform privado.avisar_pago(p, format('pago:%s:%s:%s', p.id, n, x), x, privado.a_las(v - n, case when n = 0 then 9 else 10 end));
      if n = 0 then perform privado.avisar_pago(p, format('pago:%s:0b:%s', p.id, x), x, privado.a_las(v, 18)); end if;
      if n = 1 and adm is distinct from x then
        perform privado.avisar_pago(p, format('pago:%s:admin', p.id), adm, privado.a_las(v - 1, 10));
      end if;
    end if;
  end loop;
end $$;

create function privado.preguntar_debito(p public.pagos, p_dia date) returns void language plpgsql set search_path = '' as $$
declare c public.conceptos; begin
  select * into c from public.conceptos where id = p.concepto_id;
  perform privado.poner_aviso(format('pago:%s:debito:%s', p.id, p_dia), c.responsable, 'debito', c.nombre, '¿Se debitó la cuota?',
    privado.a_las(p_dia, 10), '[{"id":"debito_si","titulo":"Sí"},{"id":"debito_no","titulo":"No"}]', jsonb_build_object('pago', p.id), 'pago', p.id::text);
end $$;

create function privado.crear_pago(p_concepto text, p_periodo date, p_vence date, p_clave text, p_pedido uuid default null) returns uuid
language plpgsql set search_path = '' as $$
declare c public.conceptos; v_id uuid; begin
  select * into c from public.conceptos where id = p_concepto;
  insert into public.pagos as p (clave, concepto_id, periodo, vence, vence_estimado, importe, importe_confirmado, cuenta, pedido_id, creado_en)
  values (p_clave, c.id, p_periodo, p_vence, c.vence_estimado, c.importe, c.importe_fijo and c.importe is not null, c.cuenta, p_pedido, privado.ahora())
  on conflict (clave) do update set estado = 'pendiente' where p.estado = 'anulado' and p_pedido is not null
  returning id into v_id;
  if v_id is null then return null; end if;
  perform privado.anotar(null, 'pago_creado', 'pagos', c.nombre || ': se creó el pago de ' || privado.mes_txt(p_periodo), null, 'pago', v_id::text, c.importe);
  perform privado.programar_pago(v_id);
  return v_id;
end $$;

create function privado.generar_pagos() returns void language plpgsql set search_path = '' as $$
declare c record; m date; begin
  for m in select (date_trunc('month', privado.hoy()) + make_interval(months => i))::date from generate_series(0, 1) i loop
    continue when m < coalesce(privado.conf('inicio')::date, m);
    for c in select * from public.conceptos where activo and mensual order by orden loop
      perform privado.crear_pago(c.id, m, m + c.dia_vence - 1, c.id || ':' || to_char(m, 'YYYY-MM'));
    end loop;
  end loop;
end $$;

-- ---------- Avisos de bidones ----------
create function privado.programar_bidones() returns void language plpgsql set search_path = '' as $$
declare f date; x record; t public.tandas_bidones; v_listo boolean; v_txt text; begin
  select * into t from public.tandas_bidones where estado in ('acabo','afuera');
  update public.avisos set estado = 'cancelado' where entidad = 'reparto' and estado = 'pendiente';
  for f in select privado.hoy() + i from generate_series(0, 1) i loop
    continue when not privado.es_reparto(f);
    v_listo := t.estado = 'afuera' or exists (select 1 from public.repartos_salteados r where r.fecha = f)
      or (t.id is null and exists (select 1 from public.tandas_bidones b where b.estado = 'cambiados'
          and b.afuera_en >= privado.a_las(f - 3, 0)));
    continue when coalesce(v_listo, false);
    v_txt := case when t.estado = 'acabo' then 'Se acabó el agua: hay que sacar los bidones vacíos.' else 'Si hay bidones vacíos, hay que sacarlos.' end;
    for x in select id from public.personas where activo and avisa_bidones loop
      perform privado.poner_aviso(format('reparto:%s:noche:%s', f, x.id), x.id, 'bidones', 'Mañana pasa el repartidor', v_txt,
        privado.a_las(f - 1, 20), '[{"id":"ya_saque","titulo":"Ya los saqué"},{"id":"no_hace_falta","titulo":"No hace falta"}]', jsonb_build_object('fecha', f), 'reparto', f::text);
      perform privado.poner_aviso(format('reparto:%s:manana:%s', f, x.id), x.id, 'bidones', 'Hoy pasa el repartidor', v_txt,
        privado.a_las(f, 7), '[{"id":"ya_saque","titulo":"Ya los saqué"},{"id":"no_hace_falta","titulo":"No hace falta"}]', jsonb_build_object('fecha', f), 'reparto', f::text);
    end loop;
    perform privado.poner_aviso(format('reparto:%s:admin', f), privado.admin(), 'bidones', 'Bidones sin sacar',
      'Hoy pasa el repartidor y nadie marcó que los sacó.', privado.a_las(f, 8),
      '[{"id":"ya_saque","titulo":"Ya los saqué"},{"id":"no_hace_falta","titulo":"No hace falta"}]', jsonb_build_object('fecha', f), 'reparto', f::text);
  end loop;
  if t.estado = 'afuera' and (privado.es_reparto(privado.hoy()) or t.fecha_prevista = privado.hoy()) then
    for x in select id from public.personas where activo loop
      perform privado.poner_aviso(format('cambio:%s:%s:%s', t.id, privado.hoy(), x.id), x.id, 'bidones', 'Bidones', '¿Ya cambiaron los bidones?',
        privado.a_las(privado.hoy(), 18), '[{"id":"ya_cambiaron","titulo":"Sí"},{"id":"no_paso","titulo":"No pasó"}]', '{}', 'tanda', t.id::text);
    end loop;
  end if;
end $$;

-- ---------- Cisterna ----------
create function privado.enlace_aguatero() returns text language sql stable set search_path = '' as $$
  select 'https://wa.me/' || regexp_replace(privado.conf('telefono_aguatero'), '\D', '', 'g') || '?text='
    || privado.codificar_url(coalesce(privado.conf('mensaje_aguatero'), 'Hola, necesito un camión de agua.')) $$;

create function privado.programar_pedido(p_id uuid) returns void language plpgsql set search_path = '' as $$
declare q public.pedidos_agua; r uuid := coalesce(privado.conf('responsable_cisterna')::uuid, privado.admin()); v_acc jsonb; begin
  perform privado.cancelar_avisos('pedido', p_id::text);
  perform privado.quitar_exacto('cisterna-3h');
  select * into q from public.pedidos_agua where id = p_id;
  v_acc := (case when privado.enlace_aguatero() is null then '[]'::jsonb
      else jsonb_build_array(jsonb_build_object('id','pedir','titulo','Pedir agua','url',privado.enlace_aguatero())) end)
      || '[{"id":"agua_pedida","titulo":"Ya lo envié"}]'::jsonb;
  if q.estado = 'baja' then
    perform privado.poner_aviso('pedido:' || q.id || ':baja', r, 'cisterna', 'Falta agua en la cisterna',
      'Tocá "Pedir agua" y enviá el mensaje al aguatero.', privado.ahora(), v_acc, jsonb_build_object('pedido', q.id), 'pedido', q.id::text, true);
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

-- ---------- Tareas programadas ----------
create function privado.diaria() returns void language plpgsql set search_path = '' as $$
declare p public.pagos; c public.conceptos; d date := privado.hoy(); adm uuid := privado.admin(); x uuid; begin
  perform privado.generar_pagos();
  perform privado.programar_bidones();
  for p in select * from public.pagos where estado = 'pendiente' and vence < d loop
    select * into c from public.conceptos where id = p.concepto_id;
    if c.tipo = 'debito' then
      if d > privado.habil_siguiente(p.vence) then perform privado.preguntar_debito(p, d); end if;
      continue;
    end if;
    x := coalesce(p.anotado, c.responsable);
    perform privado.avisar_pago(p, format('pago:%s:dia:%s', p.id, d), x, privado.a_las(d, 10));
    if adm is distinct from x and (c.id <> 'camion' or d >= p.vence + 2) then
      perform privado.avisar_pago(p, format('pago:%s:dia_admin:%s', p.id, d), adm, privado.a_las(d, 10));
    end if;
  end loop;
  if extract(month from d) = 2 and not exists (select 1 from public.pagos where concepto_id = 'patentes' and estado <> 'anulado' and extract(year from vence) = extract(year from d))
     and extract(day from d)::int in (1, 8, 15, 22) then
    perform privado.poner_aviso('patentes:consulta:' || d, adm, 'patentes', 'Fechas de las patentes',
      'Consultá las fechas de este año y cargalas en Configuración.', privado.a_las(d, 10));
  end if;
  delete from public.avisos where momento < privado.ahora() - interval '400 days';
end $$;

create function privado.cada_hora() returns void language plpgsql set search_path = '' as $$
begin
  if not exists (select 1 from public.latidos where proceso = 'diaria' and (ultimo at time zone 'America/Argentina/Mendoza')::date = privado.hoy()) then
    begin
      perform privado.diaria();
      insert into public.latidos values ('diaria', privado.ahora(), true, null)
        on conflict (proceso) do update set ultimo = excluded.ultimo, ok = true, detalle = null;
    exception when others then
      insert into public.latidos values ('diaria', null, false, sqlerrm)
        on conflict (proceso) do update set ok = false, detalle = excluded.detalle;
      perform privado.poner_aviso('falla:diaria:' || privado.hoy(), privado.admin(), 'falla', 'Falló la preparación de avisos',
        'Entrá a Configuración para ver el detalle.', privado.ahora(), '[]', '{}', null, null, true);
    end;
  end if;
  insert into public.latidos values ('cada_hora', privado.ahora(), true, null)
    on conflict (proceso) do update set ultimo = excluded.ultimo, ok = true;
  perform privado.despachar();
end $$;
