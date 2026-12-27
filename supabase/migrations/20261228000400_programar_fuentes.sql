-- Inflación y clima: lunes y jueves alcanza, porque son datos mensuales y diarios que no apuran.
select cron.schedule('fuentes', '40 13 * * 1,4', $$select privado.pedir_tarea('fuentes')$$);
