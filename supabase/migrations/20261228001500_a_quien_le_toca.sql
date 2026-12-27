-- Los avisos de demora dicen a quién le toca. (La comparación con «anotado» vacío daba nulo y el texto salía como si el pago fuera propio.)
do $$ declare v text := pg_get_functiondef('privado.avisar_pago(public.pagos,text,uuid,timestamptz,boolean)'::regprocedure); n text; begin
  n := replace(v, 'v_mio := p_para = c.responsable or p.anotado = p_para;', 'v_mio := p_para = coalesce(p.anotado, c.responsable);');
  if n = v then raise exception 'No se encontró a quién le toca'; end if; v := n;
  n := replace(v, '''Sigue pendiente. '' || v_cuerpo', 'v_cuerpo || '' Le toca a '' || privado.nombre(coalesce(p.anotado, c.responsable)) || ''.''');
  if n = v then raise exception 'No se encontró el texto'; end if;
  execute n;
end $$;
select privado.programar_pago(id) from public.pagos where estado = 'pendiente';
revoke all on all functions in schema privado from public, anon, authenticated;
