import { expect, test } from 'vitest'
import { agenda } from '../src/agenda'
import { casa } from './base'

const ver = (e: any) => agenda(e).cosas.map(c => [c.dia.slice(5), c.hora ?? '', c.titulo, c.urgente ?? c.nota ?? ''].join(' | '))
test('agenda: cada cosa en su día y ordenada por hora', async () => {
  const c = await casa('2027-01-04 10:00'); await c.db.exec('select privado.cada_hora()') // lunes
  const v = ver(await c.estado('admin'))
  expect(v.filter(x => x.includes('bidones'))).toEqual(['01-05 | 20:00 | Sacar los bidones, si hay vacíos | Al otro día pasa el repartidor', '01-08 | 20:00 | Sacar los bidones, si hay vacíos | Al otro día pasa el repartidor'])
  expect(v[0]).toBe('01-04 |  | Pagar: Expensas | Vence el domingo 10 · Le toca a Mamá'); expect(v).toContain('01-10 |  | Último día: Expensas | Le toca a Mamá')
  expect(v.find(x => x.startsWith('01-07') && x.includes('camioneta'))).toBeTruthy(); expect(v.find(x => x.startsWith('01-08') && x.includes('Cuota del auto'))).toBe('01-08 |  | Revisar saldo: Cuota del auto | Se debita el domingo 10 · Le toca a Mamá')
  expect(v.findIndex(x => x.startsWith('01-08 |  |'))).toBeLessThan(v.findIndex(x => x.startsWith('01-08 | 20:00')))
  // Sin factura no hay nada que hacer: queda para «Más adelante».
  expect(v.some(x => /Luz|Gas/.test(x))).toBe(false); expect(agenda(await c.estado('admin')).luego.map(p => p.concepto_id)).toEqual(expect.arrayContaining(['luz', 'gas']))
  // Solo quien paga recibe la tarjeta con botones.
  expect(agenda(await c.estado('mama')).cosas.find(x => x.titulo.startsWith('Pagar: Expensas'))!.pago).toBeTruthy(); expect(agenda(await c.estado('papa')).cosas.find(x => x.titulo.startsWith('Pagar: Expensas'))!.pago).toBeUndefined()
  await c.hacer('papa', 'se_acabo'); expect(ver(await c.estado('papa')).filter(x => x.includes('bidones')).map(x => x.slice(0, 33))).toEqual(['01-05 | 20:00 | Sacar los bidones ', '01-08 | 20:00 | Sacar los bidones,'].map(x => x.slice(0, 33)))
})
test('agenda: lo vencido va primero, y con saldo confirmado el débito solo se informa', async () => {
  const c = await casa('2027-01-08 09:30'); await c.db.exec('select privado.cada_hora()'); await c.hacer('mama', 'hay_saldo', { pago: (await c.pago('auto:2027-01')).id })
  const v = ver(await c.estado('admin')); expect(v[0]).toBe('01-08 |  | Aprobar: Cuota de la camioneta | Venció el jueves 7'); expect(v.filter(x => x.includes('Cuota del auto'))).toEqual(['01-10 |  | Se debita: Cuota del auto | Se cobra solo'])
})
