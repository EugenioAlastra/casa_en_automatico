import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'
import { esBasico, leerProductos, rubroDe } from '../src/productos'
const gs = new Function(readFileSync(new URL('../gmail/correo.gs', import.meta.url), 'utf8') + '; return { extraer, autentico, dominio, numero }')()

test('factura clara (texto inventado)', () => {
  expect(gs.extraer('Tu factura ya está. Total a pagar: $ 32.500,50 Vencimiento: 05/01/2027 Consumo 120 m3',
    '<a href="https://x.com/ver">Ver factura</a><a style="a" href="https://pagos.ejemplo.com/p?a=1&amp;b=2"><b>PAGAR</b></a>'))
    .toEqual({ importe: 32500.5, vence: '2027-01-05', enlace: 'https://pagos.ejemplo.com/p?a=1&b=2', consumo: '120', unidad: 'm³' })
})
test('días que cubre la factura', () => {
  expect(gs.extraer('Período facturado 01/12/2026 al 03/01/2027 Total a pagar $ 100,00', '').dias).toBe(34); expect(gs.extraer('Período 01/12/2026 al 03/12/2026', '').dias).toBeUndefined()
})
test('no elige cuando hay más de una posibilidad', () => {
  const f = gs.extraer('Total a pagar $ 100,00 1° vencimiento 05/01/2027 Total a pagar $ 110,00 2° vencimiento 15/01/2027', '<a href="https://a.com">Pagar</a><a href="https://b.com">Pagar</a>')
  expect(f).toMatchObject({ importe: null, vence: null, enlace: null })
  expect(gs.extraer('Ofertas de verano', '')).toMatchObject({ importe: null, vence: null })
})
test('números y autenticidad', () => {
  expect(['1.234.567,89', '32500', '32.500', '1,234.50', '12.3.4'].map(gs.numero)).toEqual([1234567.89, 32500, 32500, 1234.5, null])
  expect(gs.dominio('Gas <facturas@mail.gas.ejemplo.com>')).toBe('mail.gas.ejemplo.com')
  expect(gs.autentico('mx.google.com; dkim=pass; dmarc=pass (p=REJECT) header.from=gas.ejemplo.com', 'gas.ejemplo.com')).toBe(true)
  expect(gs.autentico('dmarc=pass header.from=otro.com', 'gas.ejemplo.com')).toBe(false); expect(gs.autentico('spf=pass', 'gas.ejemplo.com')).toBe(false)
})
test('lista escrita o dictada', () => {
  expect(leerProductos('2 leches, un maple de huevos y pan').map(x => [x.nombre, x.cantidad, x.rubro])).toEqual([['Leches', '2', 'Lácteos y huevos'], ['Huevos', '1 maple', 'Lácteos y huevos'], ['Pan', undefined, 'Panadería']])
  expect(leerProductos('medio kilo de carne molida\n2kg de papas\nmaple de huevos').map(x => [x.nombre, x.cantidad])).toEqual([['Carne molida', '½ kilo'], ['Papas', '2 kg'], ['Huevos', '1 maple']])
  expect(leerProductos('jamón y queso', ['Jamón y queso']).length).toBe(1); expect(leerProductos(' , ')).toEqual([])
  expect(['Papel higiénico', 'Pan rallado', 'Tomate triturado', 'Papas fritas', 'Tapa de tarta', 'Pasta de dientes', 'Dulce de leche', 'Clavos'].map(rubroDe)).toEqual(['Limpieza', 'Almacén', 'Almacén', 'Almacén', 'Panadería', 'Perfumería', 'Almacén', 'Otros'])
  expect([esBasico('Sal'), esBasico('Aceite de oliva'), esBasico('Salsa')]).toEqual([true, true, false])
})
