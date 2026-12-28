import { expect, test } from 'vitest'
import { agenda, tono } from '../src/agenda'
import { casa } from './base'

const ver = (e: any) => agenda(e).cosas.map(c => [c.dia.slice(5), c.hora ?? '', c.titulo, c.urgente ?? c.nota ?? ''].join(' | '))
test('agenda: cada cosa en su día y ordenada por hora', async () => {
  const c = await casa('2027-01-04 10:00'); await c.db.exec('select privado.cada_hora()') // lunes
  const v = ver(await c.estado('admin'))
  expect(v.filter(x => x.includes('bidones'))).toEqual([]) // nadie avisó que haya que sacarlos
  expect(v[0]).toBe('01-04 |  | Pagar: Expensas | Vence el domingo 10 · Le toca a Mamá'); expect(v).toContain('01-10 |  | Último día: Expensas | Le toca a Mamá')
  expect(v.find(x => x.startsWith('01-07') && x.includes('camioneta'))).toBeTruthy(); expect(v.find(x => x.startsWith('01-08') && x.includes('Cuota del auto'))).toBe('01-08 |  | Revisar saldo: Cuota del auto | Se debita el domingo 10 · Le toca a Mamá')
  // Sin factura no hay nada que hacer: queda para «Más adelante».
  expect(v.some(x => /Luz|Gas/.test(x))).toBe(false); expect(agenda(await c.estado('admin')).luego.map(p => p.concepto_id)).toEqual(expect.arrayContaining(['luz', 'gas']))
  // Solo quien paga recibe la tarjeta con botones.
  expect(agenda(await c.estado('mama')).cosas.find(x => x.titulo.startsWith('Pagar: Expensas'))!.pago).toBeTruthy(); expect(agenda(await c.estado('papa')).cosas.find(x => x.titulo.startsWith('Pagar: Expensas'))!.pago).toBeUndefined()
  await c.hacer('papa', 'se_acabo'); expect(ver(await c.estado('papa')).filter(x => x.includes('bidones'))).toEqual(['01-06 | 07:00 | Sacar los bidones | '])
})
test('agenda: lo vencido va primero, y con saldo confirmado el débito solo se informa', async () => {
  const c = await casa('2027-01-08 09:30'); await c.db.exec('select privado.cada_hora()'); await c.hacer('mama', 'hay_saldo', { pago: (await c.pago('auto:2027-01')).id })
  const v = ver(await c.estado('admin')); expect(v[0]).toBe('01-08 |  | Aprobar: Cuota de la camioneta | Venció el jueves 7'); expect(v.filter(x => x.includes('Cuota del auto'))).toEqual(['01-10 |  | Se debita: Cuota del auto | Se cobra solo'])
})
test('agenda: cosas propias, ordenadas por hora, con permisos', async () => {
  const c = await casa('2027-01-04 10:00'); const an = (q: any, x: any) => c.hacer(q, 'agregar_cosa', { hora: '', para: '', ...x }), pr = async (q: any = 'papa') => agenda(await c.estado(q)).cosas.filter(x => x.propia).map(x => [x.dia.slice(5), x.hora ?? '', x.titulo, x.urgente ?? x.nota ?? ''].join(' | '))
  for (const x of [{ texto: '', dia: '2027-01-05' }, { texto: 'a', dia: '2027-01-03' }, { texto: 'a', dia: 'x' }, { texto: 'a', dia: '2027-01-05', hora: '99:99' }, { texto: 'a', dia: '2027-01-05', para: 'nadie' }]) expect((await an('papa', x)).ok).toBe(false)
  expect((await an('hermana', { texto: 'Viene el plomero', dia: '2027-01-05', hora: '15:00' })).mensaje).toBe('Listo. Quedó para el martes 5 a las 15:00')
  await an('mama', { texto: 'Dentista', dia: '2027-01-05', hora: '09:30', para: c.ids.papa.id }); await an('admin', { texto: 'Regar', dia: '2027-01-05' }); await an('papa', { texto: 'Cumpleaños', dia: '2027-02-20' })
  expect(await pr()).toEqual(['01-05 |  | Regar | ', '01-05 | 09:30 | Dentista | Te toca a vos', '01-05 | 15:00 | Viene el plomero | ']); expect(agenda(await c.estado('mama')).despues.map(x => x.titulo)).toContain('Cumpleaños')
  const id = async (t: string) => (await c.uno(`select id from cosas where texto=$1`, [t])).id
  expect((await c.hacer('papa', 'borrar_cosa', { id: await id('Dentista') })).ok).toBe(false); expect((await c.hacer('mama', 'borrar_cosa', { id: await id('Dentista') })).ok).toBe(true)
  expect((await c.hacer('papa', 'cosa_hecha', { id: await id('Regar') })).ok).toBe(true); expect((await c.hacer('mama', 'cosa_hecha', { id: await id('Regar') })).ok).toBe(false)
  await c.reloj('2027-01-06 09:00'); expect(await pr()).toEqual(['01-06 |  | Viene el plomero | Era para el martes 5'])
  await expect(c.como('papa', 'select * from cosas')).rejects.toThrow(/permission denied/)
})
test('colores: verde desde 5 días, amarillo de 4 a 2, rojo desde 1 y lo vencido; el pago cuenta hasta que vence', async () => {
  expect(['2027-01-20', '2027-01-09', '2027-01-08', '2027-01-06', '2027-01-05', '2027-01-04', '2027-01-01'].map(f => tono('2027-01-04', f))).toEqual(['verde', 'verde', 'amarillo', 'amarillo', 'rojo', 'rojo', 'rojo'])
  const c = await casa('2027-01-04 10:00'); await c.db.exec('select privado.cada_hora()'); expect(agenda(await c.estado('mama')).cosas.find(x => x.titulo.startsWith('Pagar: Expensas'))).toMatchObject({ dia: '2027-01-04', limite: '2027-01-10' })
})
