import { expect, test } from 'vitest'
import { casa } from './base'

const de = async (c: any, n: string, donde = 'true') => (await c.avisos(`p.nombre='${n}' and ${donde}`)).map((a: any) => `${a.cuando} ${a.titulo}: ${a.cuerpo}`)

test('demoras: Papá recibe lo mismo que el administrador, sin repetidos, y la hermana no', async () => {
  const c = await casa('2027-01-01 08:00', true); await c.db.exec('select privado.cada_hora()')
  const demora = `a.clave ~ ':(admin|dia_admin|saldo_admin)(:|$)'`
  const yo = await de(c, 'Administrador', demora); expect(yo.length).toBeGreaterThan(2); expect(await de(c, 'Papá', demora)).toEqual(yo); expect(await de(c, 'Hermana', demora)).toEqual([])
  expect(yo.find(x => x.includes('Expensas'))).toMatch(/Vence el domingo 10\. Le toca a Mamá\.$/); expect((await c.avisos(`p.nombre='Papá' and ${demora} and titulo='Expensas'`))[0].acciones).toEqual([])
  expect((await de(c, 'Mamá', `titulo='Expensas'`)).join()).not.toContain('Le toca')
  // Al pagar se apagan los dos.
  await c.hacer('mama', 'pagado', { pago: (await c.pago('expensas:2027-01')).id }); expect(await de(c, 'Papá', `titulo='Expensas' and momento < '2027-01-20'`)).toEqual([])
  // Un pago vencido les sigue avisando a los dos.
  await c.reloj('2027-01-18 08:00'); await c.db.exec('select privado.cada_hora()'); const venc = `a.clave like '%dia_admin%' and titulo='Bidones de agua'`
  expect((await de(c, 'Papá', venc)).length).toBe(1); expect(await de(c, 'Papá', venc)).toEqual(await de(c, 'Administrador', venc))
  // Lo técnico queda para quien configura.
  expect(await de(c, 'Papá', `tipo in ('falla','revision','feriados','patentes')`)).toEqual([])
})
test('demoras: agua sin pedir, Papá se entera pero solo lo marca quien lo pide', async () => {
  const c = await casa('2027-01-04 10:00', true); await c.hacer('hermana', 'cisterna_baja')
  expect((await c.avisos(`entidad='pedido'`)).map(a => `${a.cuando} ${a.nombre}`)).toEqual(['2027-01-04 10:00 Mamá', '2027-01-04 13:00 Administrador', '2027-01-04 13:00 Papá'])
  expect((await c.avisos(`entidad='pedido' and p.nombre='Papá'`))[0].acciones.map((x: any) => x.id)).toEqual(['abrir']); expect((await c.avisos(`entidad='pedido' and p.nombre='Administrador'`))[0].acciones.map((x: any) => x.id)).toEqual(['abrir', 'agua_pedida'])
  expect(await c.estado('papa')).toMatchObject({ es_responsable_cisterna: false, mensaje_aguatero: null })
  for (const q of ['hermana', 'papa'] as const) expect((await c.hacer(q, 'agua_pedida')).ok).toBe(false)
  expect((await c.hacer('mama', 'agua_pedida')).ok).toBe(true); expect((await c.avisos(`entidad='pedido'`)).map(a => a.nombre)).toEqual(['Administrador', 'Papá'])
})
test('demoras: se prende y se apaga desde Configurar, y si el pago es suyo no se repite', async () => {
  const c = await casa('2027-01-02 08:00'); await c.db.exec('select privado.cada_hora()'); const id = c.ids.papa.id, d = `a.clave like '%admin%'`
  const poner = (v: boolean) => c.hacer('admin', 'guardar_persona', { id, avisa_demoras: v, email: 'papa@ejemplo.com' })
  expect((await c.hacer('papa', 'guardar_persona', { id, avisa_demoras: true })).ok).toBe(false); expect(await de(c, 'Papá', d)).toEqual([])
  await poner(true); const con = await de(c, 'Papá', d); expect(con).toEqual(await de(c, 'Administrador', d)); expect(con.length).toBeGreaterThan(1)
  await poner(false); expect(await de(c, 'Papá', d)).toEqual([]); await poner(true); expect(await de(c, 'Papá', d)).toEqual(con)
  await c.hacer('admin', 'guardar_concepto', { id: 'expensas', desde: 1, hasta: 10, responsable: id })
  await c.db.exec(`select privado.programar_pago(id) from pagos where clave='expensas:2027-01'`); expect((await de(c, 'Papá', `${d} and titulo='Expensas' and momento < '2027-01-20'`))).toEqual([])
})
test('pendientes: quien no ve importes sabe qué falta, sin plata', async () => {
  const c = await casa('2027-01-02 08:00', true); await c.db.exec('select privado.cada_hora()'); const p = (await c.estado('hermana')).pagos.find((x: any) => x.concepto_id === 'expensas')
  expect(p.avisa_desde).toBe('2027-01-01'); expect(p).not.toHaveProperty('importe')
})
