import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'
import { esBasico, leerProductos, rubroDe } from '../src/productos'
const gs = new Function(readFileSync(new URL('../gmail/correo.gs', import.meta.url), 'utf8') + '; return { extraer, autentico, dominio, numero }')()

test('factura clara (texto inventado)', () => {
  expect(gs.extraer('Tu factura ya está. Total a pagar: $ 32.500,50 Vencimiento: 05/01/2027 Consumo 120 m3',
    '<a href="https://x.com/ver">Ver factura</a><a style="a" href="https://pagos.ejemplo.com/p?a=1&amp;b=2"><b>PAGAR</b></a>'))
    .toEqual({ importe: 32500.5, vence: '2027-01-05', enlace: 'https://pagos.ejemplo.com/p?a=1&b=2', consumo: '120', unidad: 'm³' })
})
test('recordatorio con tabla y sin importe (números inventados)', () => {
  const fila = (nic: string, v: string) => `<tr><td>${nic}</td><td></td><td>12345678</td><td>${v}</td><td>06-<br>2026</td><td><a href="https://x.com/v">VER FACTURA</a></td></tr>`
  const html = (...f: string[]) => `<style>.a{width:100px}</style><p>tenés una o más facturas de energía eléctrica por vencer.</p><table><tr><th>NIC</th><th>Referencia</th><th>N° de<br>Factura</th><th>Vencimiento</th><th>Período</th><th>Factura</th></tr>${f.join('')}</table><p>Agendá: 261 0000000</p><a href="https://x.com/o">INGRESAR</a>`
  const leer = (h: string) => gs.extraer('Recordatorio Vencimiento de Factura.\n' + h.replace(/<style.*?<\/style>/, '').replace(/<[^>]+>/g, ' '), h)
  expect(leer(html(fila('1234567', '14/12/2026')))).toMatchObject({ importe: null, vence: '2026-12-14', nic: '1234567', sin_importe: true, enlace: null })
  const dos = leer(html(fila('1234567', '14/12/2026'), fila('1234567', '14/10/2026'))); expect(dos).toMatchObject({ vencimientos: ['2026-10-14', '2026-12-14'], nic: '1234567', sin_importe: true })
  const mezcla = leer(html(fila('1234567', '14/12/2026'), fila('7654321', '14/12/2026'))); expect(mezcla).toMatchObject({ vence: null, dudoso: true }); expect(mezcla.sin_importe).toBeUndefined()
})
test('con varios medios de pago elige el de la tarjeta (datos inventados)', () => {
  const b = (u: string, x: string) => `<a href="https://pagos.ejemplo.com/${u}">${x}</a>`, texto = 'Factura Digital - Vencimiento: 04/01/2027\nYa está disponible tu factura Total a pagar: $ \n 54.321,55 Vence el 04/01/2027 N° de cuenta: 12345678 Rapipago con tu número de cuenta.'
  const espera = { importe: 54321.55, vence: '2027-01-04', nic: '12345678', enlace: 'https://pagos.ejemplo.com/t' }
  expect(gs.extraer(texto, b('m', 'PAGÁ CON MODO ACÁ') + b('t', '<b>PAG&Aacute; CON TU TARJETA<br>AC&Aacute;</b>') + b('p', 'PAGÁ CON MERCADO PAGO ACÁ') + b('d', 'DESCARGAR FACTURA'))).toEqual(espera)
  expect(gs.extraer(texto, b('m', '<img alt="Pagá con MODO">') + b('t', '<img alt="Pagá con tu tarjeta acá">'))).toEqual(espera)
  expect(gs.extraer(texto, b('m', '<img src="1.png">') + b('t', '<img src="2.png">')).enlace).toBeNull()
})
test('días que cubre la factura', () => {
  expect(gs.extraer('Período facturado 01/12/2026 al 03/01/2027 Total a pagar $ 100,00', '').dias).toBe(34); expect(gs.extraer('Período 01/12/2026 al 03/12/2026', '').dias).toBeUndefined()
})
test('no elige cuando hay más de una posibilidad', () => {
  const f = gs.extraer('Total a pagar $ 100,00 1° vencimiento 05/01/2027 Total a pagar $ 110,00 2° vencimiento 15/01/2027', '<a href="https://a.com">Pagar</a><a href="https://b.com">Pagar</a>')
  expect(f).toMatchObject({ importe: null, vence: null, enlace: null })
  expect(f.dudoso).toBe(true); expect(gs.extraer('Ofertas de verano', '').dudoso).toBeUndefined()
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
