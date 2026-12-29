import { expect, test } from 'vitest'
import { agenda } from '../src/agenda'
import { opciones, repetidos, suma, sumarCantidad } from '../src/sumar'
import { casa } from './base'
const q = (t: string) => { const [cantidad, unidad] = t.split('|'); return { cantidad: cantidad || null, unidad: unidad || null } }
const s = (a: string, b: string) => { const r = sumarCantidad(q(a), q(b)); return r && `${r.cantidad}|${r.unidad}` }

test('suma lo que es la misma unidad y pregunta cuando no', () => {
  expect([['2|', '1|'], ['0,5|kg', '1,25|Kilos'], ['0.5|kg', '0.75|kg'], ['1/2|kg', '1|kg'], ['1 ½|litros', '½|lt'], ['4 a 6|', '2|unidades'], ['0,1|kg', '0,2|kg'], ['1|lata', '2|latas'], ['|', '|'], ['0.500|kg', '1|kg']].map(([a, b]) => s(a, b)))
    .toEqual(['3|', '1,75|Kilos', '1.25|kg', '1,5|kg', '2|lt', '6 a 8|unidades', '0,3|kg', '3|latas', '|', '1.5|kg'])
  for (const [a, b] of [['2|', '1|kg'], ['1|kg', '500|gramos'], ['|', '2|'], ['1.500|', '1|'], ['un poco|', '1|'], ['1|paquete de 400gr', '1|paquete de 500gr'], ['1/0|', '1|'], ['1|atado', '1|bolsa']]) expect(s(a, b), `${a} y ${b}`).toBeNull()
})
test('opciones cuando cambian las unidades', () => {
  expect(opciones(q('1|kg'), q('500|gramos')).map(o => o.texto)).toEqual(['Sumar: 1,5 kg', 'Llevar las dos: 1 kg + 500 gramos', 'Solo 1 kg', 'Solo 500 gramos'])
  expect(opciones(q('2|'), q('1|kg')).map(o => o.texto)).toEqual(['Llevar las dos: 2 + 1 kg', 'Solo 2', 'Solo 1 kg']); expect(opciones(q('|'), q('2|')).map(o => o.texto)).toEqual(['Solo 2'])
})
test('juntar dos listas: cada producto queda una vez, y si algo cambió no toca nada', async () => {
  const c = await casa('2027-01-06 10:00'), items = async () => (await c.estado('papa')).compras.items, L = async () => (await c.estado('papa')).compras.listas
  const it = (...x: string[]) => x.map(t => { const [nombre, cantidad, unidad] = t.split('|'); return { nombre, cantidad, unidad } })
  await c.hacer('papa', 'agregar_compra', { items: it('Pan|1|kg', 'Leche|2|', 'Yerba||'), lista: 'nueva', lista_nombre: 'Súper', lista_fecha: '2027-01-08' })
  await c.hacer('papa', 'agregar_compra', { items: it('Pan|0,5|kg', 'Leches|1|sachet', 'Carne|1|kg'), lista: 'nueva', lista_nombre: 'Barrio', lista_fecha: '2027-01-09' })
  const id = (n: string, xs: any[]) => xs.find(l => l.nombre === n).id, ls = await L(), a = id('Súper', ls), b = id('Barrio', ls), xs = await items(), de = xs.filter((i: any) => i.lista_id === a), rep = repetidos(de, xs.filter((i: any) => i.lista_id === b))
  expect(rep.length).toBe(2); const sumas = rep.map(r => suma(r.a, r.b, sumarCantidad(r.a, r.b) ?? { cantidad: '2 + 1 sachet', unidad: '' })), pedido = { items: de.map((i: any) => i.id), lista: b, nombre_lista: 'Barrio y Súper' }
  expect((await c.hacer('mama', 'mover_compra', pedido)).mensaje).toMatch(/^Ya está en la otra lista: (leches?, pan|pan, leches?)$/)
  for (const mal of [{ vio: 'x' }, { con: de[0].id }, { item: 'nada' }]) expect((await c.hacer('mama', 'mover_compra', { ...pedido, sumas: [sumas[0], { ...sumas[1], ...mal }] })).ok).toBe(false)
  expect(await items()).toEqual(xs) // nada a medias
  expect((await c.hacer('mama', 'mover_compra', { ...pedido, sumas })).mensaje).toMatch(/^Listo, 3 productos a Barrio y Súper del sábado 9\. Repetidos: .*Pan: 1,5 kg/)
  expect((await items()).map((i: any) => [i.nombre, i.cantidad, i.unidad, i.lista_id === b])).toEqual([['Carne', '1', 'kg', true], ['Leches', '2 + 1 sachet', null, true], ['Pan', '1,5', 'kg', true], ['Yerba', null, null, true]])
  expect((await L()).length).toBe(1); expect(agenda(await c.estado('papa')).cosas.filter(x => x.clave.startsWith('lista:')).map(x => x.titulo)).toEqual(['Comprar: Barrio y Súper · 4 productos'])
})
