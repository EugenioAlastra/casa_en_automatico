-- Tareas programadas (Supabase Cron) y actualización en tiempo real.
create extension if not exists pg_cron;
create extension if not exists pg_net;

insert into privado.ajustes values ('clave_tareas', encode(extensions.gen_random_bytes(32), 'hex')) on conflict do nothing;

create function privado.pedir_tarea(p_tarea text) returns void language plpgsql set search_path = '' as $$
begin
  perform net.http_post(
    url := (select valor from privado.ajustes where clave = 'url_funcion'),
    body := jsonb_build_object('tarea', p_tarea),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-clave', (select valor from privado.ajustes where clave = 'clave_tareas')),
    timeout_milliseconds := 30000);
end $$;
revoke all on function privado.pedir_tarea(text) from public;

select cron.schedule('cada-hora', '0 * * * *', 'select privado.cada_hora()');
select cron.schedule('feriados', '20 13 * * 1', $$select privado.pedir_tarea('feriados')$$);
select cron.schedule('limpiar-cron', '30 5 * * 0', $$delete from cron.job_run_details where end_time < now() - interval '14 days'$$);

alter publication supabase_realtime add table public.pulso;
