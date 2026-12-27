-- Todos ven qué está pendiente; quien ayuda al administrador recibe sus mismos avisos cuando algo se demora.
alter table public.personas add column avisa_demoras boolean not null default false;

create or replace function privado.poner_aviso(p_clave text, p_para uuid, p_tipo text, p_titulo text, p_cuerpo text, p_momento timestamptz,
  p_acciones jsonb default '[]', p_datos jsonb default '{}', p_entidad text default null, p_entidad_id text default null,
  p_ya boolean default false) returns void language plpgsql set search_path = '' as $$
declare x uuid; begin
  if p_para is null or not exists (select 1 from public.personas where id = p_para and activo) then return; end if;
  if not p_ya and p_momento < privado.ahora() then return; end if;
  insert into public.avisos as a (clave, para, tipo, titulo, cuerpo, momento, acciones, datos, entidad, entidad_id)
  values (p_clave, p_para, p_tipo, p_titulo, p_cuerpo, p_momento, p_acciones, p_datos, p_entidad, p_entidad_id)
  on conflict (clave) do update set titulo = excluded.titulo, cuerpo = excluded.cuerpo, momento = excluded.momento,
    acciones = excluded.acciones, datos = excluded.datos, estado = 'pendiente', error = null
  where a.estado in ('pendiente','cancelado');
  -- Los avisos de demoras del administrador también van a quien lo ayuda, salvo que el pago le toque a esa misma persona.
  if p_para = privado.admin() and p_clave ~ '(:(admin|dia_admin|saldo_admin|nodebito|3h|24h|recupero)(:|$))|^(sensor:duda|aumento|resumen):' then
    for x in select p.id from public.personas p where p.activo and p.avisa_demoras and p.id <> p_para and (p.ve_importes or p_clave ~ '^(pedido|reparto|sensor):')
      and not (p_entidad is not distinct from 'pago' and exists (select 1 from public.pagos g join public.conceptos c on c.id = g.concepto_id where g.id::text = p_entidad_id and coalesce(g.anotado, c.responsable) = p.id)) loop
      perform privado.poner_aviso(p_clave || ':' || x, x, p_tipo, p_titulo, p_cuerpo, p_momento, p_acciones, p_datos, p_entidad, p_entidad_id, p_ya);
    end loop;
  end if;
end $$;

-- Copia los que ya estaban programados (o los cancela, si se le quitó la opción).
create function privado.repartir_demoras() returns void language plpgsql set search_path = '' as $$
declare a public.avisos; begin
  update public.avisos v set estado = 'cancelado' from public.personas p where v.para = p.id and not p.avisa_demoras and not p.es_admin and v.estado = 'pendiente'
    and right(v.clave, 37) = ':' || p.id and exists (select 1 from public.avisos o where o.clave = left(v.clave, -37) and o.para = privado.admin());
  for a in select * from public.avisos where para = privado.admin() and estado = 'pendiente' loop
    perform privado.poner_aviso(a.clave, a.para, a.tipo, a.titulo, a.cuerpo, a.momento, a.acciones, a.datos, a.entidad, a.entidad_id);
  end loop;
end $$;

alter function privado.ejecutar(public.personas, text, jsonb, timestamptz) rename to ejecutar_demoras_previo;
create function privado.ejecutar(me public.personas, p_accion text, d jsonb, p_en timestamptz) returns jsonb language plpgsql set search_path = '' as $$
declare r jsonb := privado.ejecutar_demoras_previo(me, p_accion, d, p_en); begin
  if (r->>'ok')::boolean and p_accion = 'guardar_persona' and d ? 'avisa_demoras' then
    update public.personas set avisa_demoras = (d->>'avisa_demoras')::boolean where id = (d->>'id')::uuid and not es_admin;
    perform privado.repartir_demoras();
  end if;
  return r;
end $$;

-- Si nadie pidió el agua, quien ayuda también puede pedirla. Y quien no ve importes igual sabe qué está pendiente.
do $$ declare v text; n text; f regprocedure; begin
  select p.oid::regprocedure into strict f from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'privado' and p.prosrc like '%me.id is distinct from privado.conf(''responsable_cisterna'')::uuid%';
  v := pg_get_functiondef(f); n := replace(v, 'if not me.es_admin and me.id is distinct from privado.conf(''responsable_cisterna'')', 'if not me.es_admin and not me.avisa_demoras and me.id is distinct from privado.conf(''responsable_cisterna'')');
  if n = v then raise exception 'No se encontró el permiso para pedir agua'; end if; execute n;
  v := pg_get_functiondef('privado.estado_base()'::regprocedure);
  n := replace(replace(v, 'me.id = v_r or me.es_admin', 'me.id = v_r or me.es_admin or me.avisa_demoras'), '''anotado'', p.anotado)', '''anotado'', p.anotado, ''avisa_desde'', p.avisa_desde, ''importe_confirmado'', p.importe_confirmado, ''saldo_ok_en'', p.saldo_ok_en)');
  if n not like '%or me.avisa_demoras then%' or n not like '%''avisa_desde''%' then raise exception 'No se encontró el estado'; end if; execute n;
end $$;

update public.personas set avisa_demoras = true where nombre = 'Papá';
select privado.repartir_demoras();
revoke all on all functions in schema privado from public, anon, authenticated;
