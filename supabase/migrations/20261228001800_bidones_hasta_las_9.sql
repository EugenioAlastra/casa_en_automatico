-- Los bidones se pueden sacar hasta las 09:00: ahí recién se avisa que nadie los sacó, y desde entonces cuenta el reparto siguiente.
create or replace function privado.reparto_util() returns date language sql stable set search_path = '' as
$$ select privado.proximo_reparto(case when privado.ahora() < privado.a_las(privado.hoy(), 9) then privado.hoy() else privado.hoy() + 1 end) $$;
do $$ declare v text := pg_get_functiondef('privado.programar_bidones()'::regprocedure); n text; begin
  n := replace(v, 'privado.a_las(f, 8)', 'privado.a_las(f, 9)');
  if n = v then raise exception 'No se encontró el horario'; end if; execute n;
end $$;
select privado.programar_bidones();
revoke all on all functions in schema privado from public, anon, authenticated;
