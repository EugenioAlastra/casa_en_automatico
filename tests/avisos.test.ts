import { expect, test } from 'vitest'
import { casa } from './base'
const tomar = async (c: any) => (await c.uno('select tareas_tomar() r')).r

test('ejecutar dos veces la tarea no duplica avisos', async () => {
  const c = await casa('2027-01-04 09:00')
  await c.db.exec('select privado.cada_hora()')
  const n = (await c.avisos()).length
  await c.db.exec('select privado.diaria(); select privado.diaria()')
  expect((await c.avisos()).length).toBe(n)
  await c.reloj('2027-01-04 10:00')
  const uno = await tomar(c); const dos = await tomar(c)
  expect(uno.length).toBeGreaterThan(0); expect(dos).toEqual([])
  await c.db.query(`select tareas_cerrar($1, true)`, [uno.map((x: any) => x.id)])
  await c.db.exec('select privado.diaria()'); expect(await tomar(c)).toEqual([])
})
test('un envío que quedó colgado se reintenta', async () => {
  const c = await casa('2027-01-04 10:00')
  await c.hacer('papa', 'cisterna_baja')
  expect((await tomar(c)).length).toBe(1)
  await c.reloj('2027-01-04 10:20'); expect((await tomar(c)).length).toBe(1)
})
test('si a alguien no le llega, se entera el administrador una vez por día', async () => {
  const c = await casa('2027-01-04 10:00')
  await c.hacer('papa', 'cisterna_baja')
  const t = await tomar(c)
  await c.db.query(`select tareas_cerrar($1, false, 'sin celular')`, [[t[0].id]])
  const a = await c.avisos(`tipo='falla'`)
  expect(a.length).toBe(1); expect(a[0]).toMatchObject({ nombre: 'Administrador', titulo: 'No le llegan los avisos a Mamá' })
  const t2 = await tomar(c); await c.db.query(`select tareas_cerrar($1, false, 'sin celular')`, [[t2[0].id]])
  expect(await c.avisos(`tipo='falla'`)).toEqual([]) // sin bucle
})
test('botón de la notificación: un solo uso y solo sus acciones', async () => {
  const c = await casa('2027-01-04 10:00')
  await c.db.exec('select privado.generar_pagos()')
  const p = await c.pago('camioneta:2027-01')
  const r = async (tk: string, a: string) => (await c.como(null, `select responder_aviso($1,$2) r`, [tk, a]))[0].r
  await c.reloj('2027-01-07 08:00')
  const antes = (await c.avisos(`entidad_id='${p.id}' and p.nombre='Mamá'`))[0]
  expect((await r(antes.token, 'pagado')).ok).toBe(false) // todavía no se envió
  await c.reloj('2027-01-07 09:00')
  const [t] = (await tomar(c)).filter((x: any) => x.entidad_id === p.id)
  await c.db.query(`select tareas_cerrar($1, true)`, [[t.id]])
  expect((await r(t.token, 'guardar_persona')).ok).toBe(false)
  expect((await r('22222222-2222-4222-8222-222222222222', 'pagado')).ok).toBe(false)
  expect((await r(t.token, 'pagado')).ok).toBe(true)
  expect((await r(t.token, 'pagado')).ok).toBe(false)
  const f = await c.pago('camioneta:2027-01'); expect(f.pagado_por).toBe(c.ids.mama.id)
})
test('recordar mañana no pasa del vencimiento', async () => {
  const c = await casa('2027-01-04 10:00')
  await c.db.exec('select privado.generar_pagos()')
  const p = await c.pago('camioneta:2027-01')
  expect((await c.hacer('mama', 'recordar_manana', { pago: p.id })).ok).toBe(true)
  expect((await c.avisos(`clave like '%:rec:%'`)).map(x => x.cuando)).toEqual(['2027-01-05 10:00'])
  await c.reloj('2027-01-07 10:00')
  expect((await c.hacer('mama', 'recordar_manana', { pago: p.id })).ok).toBe(false)
})
test('dos personas a la vez: gana la primera', async () => {
  const c = await casa('2027-01-06 07:00')
  const r = await Promise.all([c.hacer('papa', 'ya_saque'), c.hacer('hermana', 'ya_saque')])
  expect(r.map(x => x.ok)).toEqual([true, false]); expect(r[1].mensaje).toContain('Papá')
})
test('feriados nuevos se agregan solos, avisan y corren los avisos', async () => {
  const c = await casa('2027-05-03 09:00')
  await c.db.exec('select privado.generar_pagos()')
  const lista = (await c.fila(`select fecha::text, nombre, 'inamovible' tipo from feriados where fecha between '2027-01-01' and '2027-12-31'`)).concat([{ fecha: '2027-05-07', nombre: 'Puente', tipo: 'puente' }])
  const r = (await c.uno(`select tareas_feriados(2027, $1::jsonb) r`, [JSON.stringify(lista)])).r
  expect(r.nuevos).toBe('07/05')
  const p = await c.pago('camioneta:2027-05')
  expect((await c.avisos(`entidad_id='${p.id}' and p.nombre='Mamá'`)).at(-1).cuando).toBe('2027-05-06 18:00')
  expect((await c.avisos(`tipo='feriados'`)).length).toBe(1)
  await c.db.query(`select tareas_feriados(2027, '[]')`)
  expect((await c.uno(`select ok from latidos where proceso='feriados 2027'`)).ok).toBe(false)
  expect((await c.avisos(`tipo='falla'`)).length).toBe(1)
})
test('una falla de la tarea diaria no queda en silencio', async () => {
  const c = await casa('2027-01-04 09:00')
  await c.db.exec(`create or replace function privado.generar_pagos() returns void language plpgsql as $$ begin raise exception 'roto'; end $$; select privado.cada_hora()`)
  expect((await c.avisos(`tipo='falla'`)).map(x => x.nombre)).toEqual(['Administrador'])
  expect(await c.uno(`select ok, detalle from latidos where proceso='diaria'`)).toEqual({ ok: false, detalle: 'roto' })
})
test('los trasladables de la fuente se corren al lunes que corresponde', async () => {
  const c = await casa('2027-01-04 09:00')
  const t = async (d: string) => (await c.uno(`select privado.trasladar($1::date)::text r`, [d])).r
  // 2026, ya oficial, confirma la regla; 2027 es lo que cargamos.
  expect(await Promise.all(['2026-06-17', '2026-11-20', '2027-06-17', '2027-08-17', '2027-10-12', '2027-11-20', '2027-05-25'].map(t)))
    .toEqual(['2026-06-15', '2026-11-23', '2027-06-21', '2027-08-16', '2027-10-11', '2027-11-20', '2027-05-25'])
  const orig: Record<string, string> = { '2027-06-21': '2027-06-17', '2027-08-16': '2027-08-17', '2027-10-11': '2027-10-12' }
  const lista = (await c.fila(`select fecha::text, nombre, 'trasladable' tipo from feriados where extract(year from fecha)=2027`)).map(x => ({ ...x, fecha: orig[x.fecha] ?? x.fecha }))
  expect((await c.uno(`select tareas_feriados(2027, $1::jsonb) r`, [JSON.stringify(lista)])).r).toEqual({ ok: true, nuevos: null, faltan: null })
  expect(await c.avisos(`tipo='feriados'`)).toEqual([])
})
