import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'
import { cuanto, esBasico, leerProductos, rubroDe } from '../src/productos'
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
test('botón que es solo una imagen y comprobante (datos inventados)', () => {
  const t = 'Vencimiento: 04/01/2027 Total a pagar: $ 54.321,55 Vence el 04/01/2027', a = (u: string) => `<a href="${u}"><img src="1.png"></a>`, u = 'https://pagos.ejemplo.com/ui/ingreso?x=1&p=2'
  expect(gs.extraer(t, a('https://pagos.ejemplo.com/modo') + a(u.replace('&', '&amp;')) + a('https://pagos.ejemplo.com/pdf')).enlace).toBe(u)
  expect(gs.extraer(t, a(u) + a(u + '3')).enlace).toBeNull()
  const c = gs.extraer('"Confirmamos tu pago"\nHola, PERSONA Tu pago a EMPRESA/Zona fue aprobado. Monto $ 54321,55 1 cuota Tarjeta Visa Débito Fecha 02/01/2027 Código de operación abc_123 ¡Muchas gracias por tu compra!', '')
  expect(c).toMatchObject({ comprobante: true, importe: 54321.55, fecha: '2027-01-02', vence: null }); expect(gs.extraer(t, '').comprobante).toBeUndefined()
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
  expect(leerProductos('2 leches, un maple de huevos y pan').map(x => [x.nombre, cuanto(x) || undefined, x.rubro])).toEqual([['Leches', '2', 'Lácteos y huevos'], ['Huevos', '1 maple', 'Lácteos y huevos'], ['Pan', undefined, 'Panadería']])
  expect(leerProductos('medio kilo de carne molida\n2kg de papas\nmaple de huevos').map(x => [x.nombre, cuanto(x)])).toEqual([['Carne molida', '½ kilo'], ['Papas', '2 kg'], ['Huevos', '1 maple']])
  expect(leerProductos('papas 1,5 kg, zanahoria 0.5 kg, morcilla 4 a 6, arvejas 2 latas, 0,5 kg de pan').map(x => [x.nombre, x.cantidad, x.unidad])).toEqual([['Papas', '1,5', 'kg'], ['Zanahoria', '0.5', 'kg'], ['Morcilla', '4 a 6', undefined], ['Arvejas', '2', 'latas'], ['Pan', '0,5', 'kg']])
  expect(leerProductos('jamón y queso', ['Jamón y queso']).length).toBe(1); expect(leerProductos(' , ')).toEqual([])
  expect(['Papel higiénico', 'Pan rallado', 'Tomate triturado', 'Papas fritas', 'Tapa de tarta', 'Pasta de dientes', 'Dulce de leche', 'Clavos'].map(rubroDe)).toEqual(['Limpieza', 'Almacén', 'Almacén', 'Almacén', 'Panadería', 'Perfumería', 'Almacén', 'Otros'])
  expect([esBasico('Sal'), esBasico('Aceite de oliva'), esBasico('Salsa')]).toEqual([true, true, false])
})
test('el script entero, con un Gmail simulado', () => {
  const dia = 864e5, props: Record<string, string> = { vistos: '["viejo"]', ultima: String(Date.now()) }, envios: any[] = [], P: any = { getProperty: (k: string) => props[k] ?? null, setProperty: (k: string, v: string) => { props[k] = v; return P }, setProperties: (o: any) => { Object.assign(props, o); return P }, deleteProperty: (k: string) => { delete props[k]; return P } }
  const m = (id: string, de: string, asunto: string, cuerpo: string, html = '', hace = 1) => ({ getId: () => id, getSubject: () => asunto, getPlainBody: () => cuerpo, getBody: () => html, getFrom: () => `Empresa <avisos@${de}>`, getDate: () => new Date(Date.now() - hace * dia), getHeader: () => `dmarc=pass header.from=${de}` })
  const g = 'gas.ejemplo.com', l = 'luz.ejemplo.com', fila = (v: string) => `<tr><td>1234567</td><td></td><td>12345678</td><td>${v}</td><td>01-2027</td></tr>`, tabla = `<table><tr><td>NIC</td><td>Vencimiento</td></tr>${fila('10/02/2027')}${fila('10/01/2027')}</table>`
  const casilla: any = { [g]: [m('viejo', g, 'Factura', 'Total a pagar: $ 100,50 Vence el 04/01/2027', '<a href="https://x.gas.ejemplo.com/ui/ingreso?a=1"><img></a>'), m('anterior', g, 'Factura', 'Total a pagar: $ 90,00', '', 30), m('pago', g, 'Confirmamos tu pago', 'Monto $ 100,50 Fecha 02/01/2027'), m('promo', g, 'Novedades', 'Hola')], [l]: [m('luz', l, 'Recordatorio', 'facturas', tabla)] }
  const G: any = { ScriptApp: { getProjectTriggers: () => [], newTrigger: () => ({ timeBased: () => ({ everyHours: () => ({ create: () => 0 }) }) }) }, PropertiesService: { getScriptProperties: () => P }, Logger: { log: () => 0 }, MailApp: { sendEmail: (...a: any[]) => { throw new Error('mandó un correo: ' + a) } }, Session: {},
    GmailApp: { search: (q: string) => [{ getMessages: () => casilla[q.includes(g) ? g : l] }] }, UrlFetchApp: { fetch: (_: string, o: any) => { const d = JSON.parse(o.payload); envios.push(d); return { getResponseCode: () => 200, getContentText: () => JSON.stringify(d.p_facturas ? { resultado: {} } : { remitentes: { gas: g, luz: l }, correos: [], cron_ok: true, seguido: true }) } } } }
  const s = new Function(...Object.keys(G), readFileSync(new URL('../gmail/correo.gs', import.meta.url), 'utf8') + '; return { instalar, revisar }')(...Object.values(G)); s.instalar()
  expect(envios[1].p_facturas.map((f: any) => [f.id, f.vence, f.importe, f.enlace, !!f.comprobante])).toEqual([['viejo', '2027-01-04', 100.5, 'https://x.gas.ejemplo.com/ui/ingreso?a=1', false], ['pago', null, 100.5, null, true], ['luz', '2027-01-10', null, null, false], ['luz:1', '2027-02-10', null, null, false]])
  s.revisar(); expect(envios[3].p_facturas).toEqual([]); expect(JSON.parse(props.vistos).sort()).toEqual(['anterior', 'luz', 'pago', 'promo', 'viejo'])
})
