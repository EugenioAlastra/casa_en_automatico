import { expect, test } from 'vitest'
import { casa } from './base'
const f = async (c: any, e: string) => (await c.uno(`select (${e})::text r`)).r

test('feriados y fines de semana adelantan al día hábil anterior', async () => {
  const c = await casa('2027-01-04 10:00')
  expect(await f(c, `privado.habil_anterior('2027-01-01')`)).toBe('2026-12-31') // cambio de año
  expect(await f(c, `privado.habil_anterior('2027-01-10')`)).toBe('2027-01-08') // domingo
  expect(await f(c, `privado.habil_anterior('2027-03-26')`)).toBe('2027-03-23') // vie santo, jue no laborable, mié feriado
  expect(await f(c, `privado.habiles_antes('2027-02-10', 1)`)).toBe('2027-02-05') // salta carnaval y finde
  expect(await f(c, `privado.habil_siguiente('2027-02-06')`)).toBe('2027-02-10')
})
test('el reparto es miércoles y sábado, y saltea feriados', async () => {
  const c = await casa('2027-03-23 10:00')
  expect(await f(c, `privado.reparto_util()`)).toBe('2027-03-27') // miércoles 24 es feriado
  await c.reloj('2027-01-06 08:30'); expect(await f(c, `privado.reparto_util()`)).toBe('2027-01-06')
  await c.reloj('2027-01-06 09:10'); expect(await f(c, `privado.reparto_util()`)).toBe('2027-01-09')
  await c.reloj('2027-12-24 10:00'); expect(await f(c, `privado.reparto_util()`)).toBe('2027-12-29') // sábado 25 es feriado
})
test('genera el mes y el siguiente una sola vez, también en diciembre', async () => {
  const c = await casa('2027-12-01 00:00')
  await c.db.exec('select privado.generar_pagos(); select privado.generar_pagos()')
  const r = await c.fila(`select clave from pagos order by clave`)
  expect(r.length).toBe(12)
  expect(r.map(x => x.clave)).toContain('gas:2028-01')
})
test('avisos de una factura: al llegar, 1 día antes y el mismo día', async () => {
  const c = await casa('2027-02-01 09:00')
  await c.db.exec('select privado.generar_pagos()')
  const p = await c.pago('gas:2027-02')
  await c.hacer('admin', 'cargar_factura', { pago: p.id, importe: 32500, vence: '2027-02-05', enlace: 'https://pagos.ejemplo.com/x' })
  const a = await c.avisos(`entidad_id='${p.id}'`)
  expect(a.map(x => `${x.cuando} ${x.nombre}`)).toEqual([
    '2027-02-01 09:00 Mamá', '2027-02-04 10:00 Administrador', '2027-02-04 10:00 Mamá', '2027-02-05 09:00 Mamá', '2027-02-05 18:00 Mamá'])
  expect(a[0].cuerpo).toBe('$32.500. Vence el viernes 5.')
  expect(a[2].cuerpo).toBe('$32.500. Vence mañana.')
  expect(a[3].cuerpo).toBe('$32.500. Vence hoy.')
  expect(a[0].acciones[0]).toMatchObject({ id: 'abrir', url: 'https://pagos.ejemplo.com/x' })
})
test('si vence domingo, los avisos se adelantan y dicen la fecha real', async () => {
  const c = await casa('2027-01-01 00:30')
  await c.db.exec('select privado.generar_pagos()')
  const p = await c.pago('camioneta:2027-02') // domingo 7
  const a = await c.avisos(`entidad_id='${p.id}' and p.nombre='Mamá'`)
  expect(a.map(x => x.cuando)).toEqual(['2027-02-05 09:00', '2027-02-05 18:00'])
  expect(a.at(-1).cuerpo).toContain('Vence el domingo 7')
  expect(a.at(-1).cuerpo).toContain('entrar a Supervielle')
  expect(a.at(-1).acciones.map((x: any) => x.id)).toEqual(['pagado'])
  const g = await c.avisos(`entidad_id='${(await c.pago('expensas:2027-01')).id}'`)
  expect(g.every(x => x.acciones[0]?.id !== 'recordar_manana')).toBe(true)
  await c.hacer('admin', 'cargar_factura', { pago: (await c.pago('luz:2027-01')).id, importe: 1000, vence: '2027-01-10' })
  const l = (await c.avisos(`entidad_id='${(await c.pago('luz:2027-01')).id}' and p.nombre='Mamá'`)) // domingo 10
  expect(l.map(x => x.acciones[1].id)).toEqual(['recordar_manana', 'pagado', 'pagado'])
})
test('gas: sin factura solo se entera el administrador; al llegar, mamá en el momento y una sola vez', async () => {
  const c = await casa('2026-12-27 10:00')
  await c.db.exec('select privado.cada_hora()'); const p = await c.pago('gas:2027-01'), de = (d = '') => c.avisos(`entidad_id='${p.id}' ${d}`)
  expect(await de()).toEqual([])
  for (const d of ['2026-12-29', '2027-01-01', '2027-01-02']) { await c.reloj(`${d} 00:00`); await c.db.exec('select privado.cada_hora()') }
  const s = await c.avisos(`titulo='No llegó la factura de gas'`); expect(s.map(x => `${x.cuando} ${x.nombre}`)).toEqual(['2027-01-01 10:00 Administrador', '2027-01-02 10:00 Administrador'])
  await c.reloj('2027-01-02 09:30'); await c.hacer('admin', 'cargar_factura', { pago: p.id, importe: 32500, vence: '2027-01-05' })
  expect((await de(`and p.nombre='Mamá'`)).map(x => x.cuando)).toEqual(['2027-01-02 09:30', '2027-01-04 10:00', '2027-01-05 09:00', '2027-01-05 18:00'])
  expect(await c.avisos(`clave like '%:espera:%'`)).toEqual([])
  await c.db.exec(`update avisos set estado='enviado' where clave like '%:llego'; select privado.programar_pago('${p.id}')`); expect((await de(`and clave like '%:llego'`))).toEqual([])
})
test('expensas: avisa el 1, vence el 10 y el administrador se entera 3 días antes', async () => {
  const c = await casa('2026-12-27 10:00')
  await c.db.exec('select privado.cada_hora()'); const p = await c.pago('expensas:2027-01'); expect(p).toMatchObject({ v: '2027-01-10', vence_estimado: false })
  const a = await c.avisos(`entidad_id='${p.id}'`) // el 10 es domingo: los últimos avisos se adelantan al viernes 8
  expect(a.map(x => `${x.cuando} ${x.nombre}`)).toEqual(['2027-01-01 10:00 Mamá', '2027-01-05 10:00 Administrador', '2027-01-07 10:00 Mamá', '2027-01-08 09:00 Mamá', '2027-01-08 18:00 Mamá'])
  expect(a[0].cuerpo).toContain('Vence el domingo 10')
})
test('nadie recibe avisos de un pago antes de sus días', async () => {
  const c = await casa('2027-02-28 10:00'); await c.db.exec('select privado.generar_pagos()')
  await c.hacer('admin', 'cargar_factura', { pago: (await c.pago('luz:2027-03')).id, importe: 1, vence: '2027-03-12' })
  const primero = async (k: string) => { const p = await c.pago(k + ':2027-03'); return (await c.avisos(`entidad_id='${p.id}' and clave not like '%:llego'`))[0].cuando.slice(0, 10) }
  expect(await Promise.all(['expensas', 'camioneta', 'auto', 'bidones', 'luz'].map(primero))).toEqual(['2027-03-01', '2027-03-05', '2027-03-10', '2027-03-10', '2027-03-10']) // el 7 es domingo
})
test('bidones vence el 15 y avisa sin esperar la boleta', async () => {
  const c = await casa('2027-01-04 09:00')
  await c.db.exec('select privado.generar_pagos()')
  const p = await c.pago('bidones:2027-01')
  expect(p.v).toBe('2027-01-15')
  const a = await c.avisos(`entidad_id='${p.id}' and p.nombre='Mamá'`)
  expect(a.map(x => x.cuando)).toEqual(['2027-01-10 10:00', '2027-01-14 10:00', '2027-01-15 09:00', '2027-01-15 18:00'])
  expect(a[0].cuerpo).toContain('Importe a confirmar')
})
test('auto: saldo el día del débito, y pregunta después', async () => {
  const c = await casa('2027-02-01 00:30')
  await c.db.exec('select privado.generar_pagos()')
  const p = await c.pago('auto:2027-02') // miércoles 10, después de carnaval
  let a = await c.avisos(`entidad_id='${p.id}'`)
  expect(a.map(x => `${x.cuando} ${x.nombre} ${x.tipo}`)).toEqual([
    '2027-02-10 09:00 Mamá saldo', '2027-02-10 18:00 Administrador saldo', '2027-02-11 10:00 Mamá debito'])
  await c.reloj('2027-02-09 11:00')
  expect((await c.hacer('mama', 'hay_saldo', { pago: p.id })).ok).toBe(true)
  a = await c.avisos(`entidad_id='${p.id}'`)
  expect(a.map(x => x.tipo)).toEqual(['debito'])
  expect((await c.hacer('mama', 'debito_si', { pago: p.id })).ok).toBe(false) // todavía no llegó el día
  await c.reloj('2027-02-11 11:00')
  expect((await c.hacer('mama', 'debito_no', { pago: p.id })).ok).toBe(true)
  expect((await c.avisos(`clave like '%nodebito%'`)).map(x => x.nombre).sort()).toEqual(['Administrador', 'Mamá'])
  expect((await c.pago('auto:2027-02')).estado).toBe('pendiente') // nunca se da por pagado solo
})
test('un pago vencido sigue avisando cada día hasta pagarse', async () => {
  const c = await casa('2027-01-04 09:00')
  await c.db.exec('select privado.cada_hora()')
  const p = await c.pago('camioneta:2027-01')
  await c.reloj('2027-01-09 00:00'); await c.db.exec('select privado.cada_hora(); select privado.cada_hora()')
  const a = await c.avisos(`entidad_id='${p.id}' and momento > privado.ahora()`)
  expect(a.map(x => `${x.cuando} ${x.nombre}`)).toEqual(['2027-01-09 10:00 Administrador', '2027-01-09 10:00 Mamá'])
  await c.hacer('mama', 'pagado', { pago: p.id })
  expect(await c.avisos(`entidad_id='${p.id}'`)).toEqual([])
  await c.reloj('2027-01-10 00:00'); await c.db.exec('select privado.cada_hora()')
  expect(await c.avisos(`entidad_id='${p.id}'`)).toEqual([])
})
test('patentes: se piden en febrero y avisan 10, 5 y 2 días antes', async () => {
  const c = await casa('2027-02-01 00:00')
  await c.db.exec('select privado.cada_hora()')
  expect((await c.avisos(`tipo='patentes'`)).map(x => x.nombre)).toEqual(['Administrador'])
  expect((await c.hacer('admin', 'agregar_patente', { vence: '2027-03-12' })).ok).toBe(true)
  expect((await c.hacer('admin', 'agregar_patente', { vence: '2027-03-12' })).ok).toBe(false)
  const p = await c.pago('patentes:2027-03-12')
  expect([...new Set((await c.avisos(`entidad_id='${p.id}'`)).map(x => x.cuando.slice(0, 10)))]).toEqual(['2027-03-02', '2027-03-07', '2027-03-10', '2027-03-12'])
  expect((await c.hacer('papa', 'voy_yo', { pago: p.id })).ok).toBe(true)
  expect((await c.hacer('hermana', 'voy_yo', { pago: p.id })).mensaje).toContain('Papá')
  expect([...new Set((await c.avisos(`entidad_id='${p.id}' and momento < '2027-03-10'`)).map(x => x.nombre))]).toEqual(['Papá'])
})
