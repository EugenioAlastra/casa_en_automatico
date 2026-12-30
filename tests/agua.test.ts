import { expect, test } from 'vitest'
import { casa } from './base'

test('bidones: recorrido completo con quién y cuándo', async () => {
  const c = await casa('2027-01-04 19:40') // lunes
  await c.db.exec('select privado.cada_hora()')
  expect((await c.hacer('papa', 'se_acabo')).mensaje).toContain('miércoles 6')
  expect((await c.hacer('hermana', 'se_acabo')).mensaje).toContain('Papá (lunes 4, 19:40)')
  await c.reloj('2027-01-05 00:00'); await c.db.exec('select privado.cada_hora()')
  const a = await c.avisos(`entidad='reparto'`)
  expect([...new Set(a.map(x => x.cuando))]).toEqual(['2027-01-06 07:00', '2027-01-06 09:00'])
  expect(a.some(x => x.nombre === 'Mamá')).toBe(false)
  expect(a.filter(x => x.cuando.endsWith('09:00')).map(x => x.nombre)).toEqual(['Administrador'])
  await c.reloj('2027-01-06 07:15')
  expect((await c.hacer('admin', 'ya_saque')).ok).toBe(true)
  expect(await c.avisos(`entidad='reparto'`)).toEqual([])
  expect((await c.avisos(`entidad='tanda'`)).map(x => x.cuando)).toEqual(Array(4).fill('2027-01-06 18:00'))
  await c.reloj('2027-01-06 13:00')
  expect((await c.hacer('papa', 'ya_cambiaron')).ok).toBe(true)
  expect((await c.hacer('mama', 'ya_cambiaron')).mensaje).toContain('Papá')
  const p = await c.pago('bidones:2027-01')
  const entrega = await c.avisos(`clave='pago:${p.id}:entrega'`)
  expect(entrega).toEqual([]) // el pago se avisa desde el 10, no al cambiar los bidones
  await c.reloj('2027-01-06 18:20')
  expect((await c.hacer('mama', 'pagado', { pago: p.id, importe: 25000 })).ok).toBe(true)
  const h = (await c.como('admin', `select ver_historial(null, null) r`))[0].r.filter((x: any) => x.persona_id).map((x: any) => x.texto)
  expect(h).toEqual(['Mamá pagó: Bidones de agua', 'Papá confirmó que cambiaron los bidones', 'Administrador sacó los bidones vacíos', 'Papá avisó que se acabó el agua de los bidones'])
  // Como se sacaron el miércoles, el viernes no se pregunta.
  await c.reloj('2027-01-08 00:00'); await c.db.exec('select privado.cada_hora()')
  expect(await c.avisos(`entidad='reparto'`)).toEqual([])
  // Un segundo cambio en el mes no crea otro pago ni otro aviso.
  await c.reloj('2027-01-13 07:00'); await c.hacer('papa', 'ya_saque'); await c.hacer('papa', 'ya_cambiaron')
  expect((await c.fila(`select 1 from pagos where concepto_id='bidones' and periodo='2027-01-01'`)).length).toBe(1)
  expect(await c.avisos(`entidad_id='${p.id}'`)).toEqual([])
})
test('no pasó: no toca los pagos y vuelve para el siguiente reparto', async () => {
  const c = await casa('2027-01-06 07:00')
  await c.db.exec('select privado.cada_hora()')
  await c.hacer('papa', 'ya_saque')
  expect((await c.hacer('hermana', 'no_paso')).mensaje).toContain('sábado 9')
  expect((await c.estado('papa')).tandas[0]).toMatchObject({ estado: 'acabo', fecha_prevista: '2027-01-09' })
  expect(await c.avisos(`clave like 'pago:%:entrega'`)).toEqual([])
})
test('bidones: sin que nadie avise no molesta; si se avisa, a las 07:00 del día del reparto', async () => {
  const c = await casa('2027-01-06 00:10'), hoy = async () => (await c.avisos(`entidad='reparto'`)).map(x => x.cuando)
  await c.db.exec('select privado.cada_hora()'); expect(await hoy()).toEqual([])
  await c.hacer('papa', 'se_acabo'); expect([...new Set(await hoy())]).toEqual(['2027-01-06 07:00', '2027-01-06 09:00']); expect((await c.avisos(`entidad='reparto'`))[0].acciones.map((x: any) => x.id)).toEqual(['ya_saque'])
  // Avisado a las 08:20 del mismo día: sale en el momento. Después de las 09:00 queda para el sábado.
  const d = await casa('2027-01-06 08:20'); await d.hacer('papa', 'se_acabo'); expect((await d.avisos(`entidad='reparto'`))[0].cuando).toBe('2027-01-06 08:20')
  const s = await casa('2027-01-06 09:10'); await s.hacer('papa', 'se_acabo'); expect(await s.avisos(`entidad='reparto'`)).toEqual([])
  await s.reloj('2027-01-09 00:00'); await s.db.exec('select privado.cada_hora()'); expect((await s.avisos(`entidad='reparto'`))[0].cuando).toBe('2027-01-09 07:00')
})
test('cisterna: avisa ya, a las 3 horas al administrador, y crea un solo pago', async () => {
  const c = await casa('2027-01-04 23:10')
  expect((await c.hacer('papa', 'cisterna_baja')).ok).toBe(true)
  expect((await c.hacer('mama', 'cisterna_baja')).ok).toBe(false)
  const a = await c.avisos(`entidad='pedido'`)
  expect(a.map(x => `${x.cuando} ${x.nombre}`)).toEqual(['2027-01-04 23:10 Mamá', '2027-01-05 02:10 Administrador'])
  expect(a[0].acciones).toEqual([{ id: 'agua_pedida', titulo: 'Ya lo envié' }]) // el teléfono cambia: no hay enlace
  expect((await c.estado('mama')).mensaje_aguatero).toMatch(/^Hola, ¿cómo/); expect((await c.estado('papa')).mensaje_aguatero).toBeNull()
  expect((await c.hacer('papa', 'agua_pedida')).ok).toBe(false)
  expect((await c.hacer('mama', 'agua_pedida')).ok).toBe(true)
  expect((await c.avisos(`entidad='pedido'`)).map(x => `${x.cuando} ${x.nombre}`)).toEqual(['2027-01-05 23:10 Administrador'])
  await c.reloj('2027-01-05 12:00')
  const u = await c.hacer('hermana', 'ya_cargaron')
  expect((await c.hacer('papa', 'ya_cargaron')).ok).toBe(false)
  const pagos = await c.fila(`select * from pagos where concepto_id='camion'`)
  expect(pagos.length).toBe(1); expect(Number(pagos[0].importe)).toBe(80000)
  expect((await c.avisos(`entidad='pago'`)).map(x => [x.nombre, x.cuerpo])).toEqual([['Mamá', '$80.000. Ya cargaron la cisterna.']])
  // Deshacer y volver a confirmar no duplica.
  expect((await c.hacer('hermana', 'deshacer', { historial_id: u.historial_id })).ok).toBe(true)
  expect(await c.avisos(`entidad='pago'`)).toEqual([])
  await c.hacer('papa', 'ya_cargaron')
  expect((await c.fila(`select estado from pagos where concepto_id='camion'`))).toEqual([{ estado: 'pendiente' }])
  // Al segundo día también se entera el administrador.
  await c.reloj('2027-01-06 00:00'); await c.db.exec('select privado.cada_hora()')
  expect((await c.avisos(`entidad_id='${pagos[0].id}' and clave like '%:dia%'`)).map(x => x.nombre)).toEqual(['Mamá'])
  await c.reloj('2027-01-07 00:00'); await c.db.exec('select privado.cada_hora()')
  expect((await c.avisos(`entidad_id='${pagos[0].id}' and clave like '%:2027-01-07'`)).map(x => x.nombre)).toEqual(['Administrador', 'Mamá'])
  expect((await c.hacer('mama', 'efectivo', { pago: pagos[0].id })).ok).toBe(true)
  expect((await c.uno(`select medio from pagos where id=$1`, [pagos[0].id])).medio).toBe('efectivo')
})
test('cambió el importe: lo hace mamá, queda guardado y se conserva el anterior', async () => {
  const c = await casa('2027-01-04 10:00')
  await c.db.exec('select privado.generar_pagos()')
  const r = await c.hacer('mama', 'cambiar_importe', { concepto: 'expensas', importe: 90000 })
  expect(r.ok).toBe(true)
  await c.hacer('mama', 'cambiar_importe', { concepto: 'expensas', importe: 99000 })
  expect(Number((await c.pago('expensas:2027-02')).importe)).toBe(99000)
  expect((await c.fila(`select importe::int i from precios_historial where concepto_id='expensas' order by id`)).map(x => x.i)).toEqual([90000, 99000])
  for (const importe of [0, -5, null]) expect((await c.hacer('mama', 'cambiar_importe', { concepto: 'camion', importe })).ok).toBe(false)
  expect((await c.hacer('mama', 'cambiar_importe', { concepto: 'gas', importe: 10 })).ok).toBe(false)
})
test('cisterna: a las 3 horas el administrador y Papá le escriben por WhatsApp a Mamá, cada uno con su saludo', async () => {
  const c = await casa('2027-01-04 10:00', true); await c.db.exec("update personas set como_le_dice='Vecina' where nombre='Papá'"); await c.hacer('hermana', 'cisterna_baja')
  const link = async (q: any) => (await c.estado(q)).recordar_agua, tel = (t: string, q: any = 'admin') => c.hacer(q, 'guardar_telefono', { telefono: t })
  const url = (quien: string, n = '5492610000000') => `https://wa.me/${n}?text=${encodeURIComponent(`${quien}, se está por acabar el agua de la cisterna. No te olvides de pedir agua. Podés pedir desde la app directamente.`)}`
  expect((await tel('2610000000', 'papa')).ok).toBe(false); expect((await tel('123')).ok).toBe(false); expect((await tel('261 15 000 0000')).ok).toBe(false)
  for (const t of ['0261 000-0000', '+54 261 0000000', '+54 9 261 000 0000', '2610000000']) { expect((await tel(t)).ok, t).toBe(true); expect((await c.uno(`select telefono from personas where nombre='Mamá'`)).telefono).toBe('5492610000000') }
  const tres = (await c.avisos(`titulo='Nadie pidió el agua'`)).map(x => [x.nombre, x.acciones]).sort()
  expect(tres).toEqual([['Administrador', [{ id: 'abrir', titulo: 'Escribirle a Mamá', url: url('Mamá') }, { id: 'agua_pedida', titulo: 'Ya lo envié' }]], ['Papá', [{ id: 'abrir', titulo: 'Escribirle a Mamá', url: url('Vecina') }]]])
  await c.reloj('2027-01-04 12:59'); expect(await link('admin')).toBeNull(); expect((await c.hacer('admin', 'recordar_agua')).ok).toBe(false)
  await c.reloj('2027-01-04 13:00'); expect(await link('admin')).toBe(url('Mamá')); expect(await link('papa')).toBe(url('Vecina')); for (const q of ['mama', 'hermana']) expect(await link(q)).toBeNull()
  expect(JSON.stringify((await c.estado('papa')).personas)).not.toContain('5492610000000') // el número no se le muestra a los demás
  const n = (await c.avisos('true')).length; for (let i = 0; i < 2; i++) expect((await c.hacer('admin', 'recordar_agua')).ok).toBe(true); expect((await c.avisos('true')).length).toBe(n) // abre WhatsApp, no manda avisos
  expect((await c.uno(`select count(*)::int n from historial where accion='recordar_agua'`)).n).toBe(1); expect((await c.estado('papa')).agua_recordada.por).toBe(c.ids.admin.id)
  await tel(''); expect(await link('admin')).toBe(url('Mamá', '')); await c.hacer('mama', 'agua_pedida'); expect(await link('admin')).toBeNull()
})
