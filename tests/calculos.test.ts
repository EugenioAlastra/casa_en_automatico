import { expect, test } from 'vitest'
import * as C from '../src/calculos'
import { leerCsv } from '../src/csv'
import { leerQr, leerTicket, proponerNombre } from '../src/ticket'
const cs: C.Con[] = [{ id: 'luz', nombre: 'Luz', categoria: 'servicios', mensual: true, tipo: 'factura' }, { id: 'expensas', nombre: 'Expensas', categoria: 'expensas', mensual: true, tipo: 'transferencia' }, { id: 'camion', nombre: 'Camión de agua', categoria: 'agua', mensual: false, tipo: 'transferencia' }]
const pago = (concepto: string, mes: string, importe: number, consumo: number | null = null, dia = '10'): C.PagoP => ({ id: concepto + mes + dia, concepto, periodo: mes + '-01', vence: `${mes}-${dia}`, estimado: false, estado: 'pagado', importe, firme: true, pagado: `${mes}-${dia}`, persona: 'm', consumo, unidad: 'kWh' })
const base = (x: Partial<C.Panel> = {}): C.Panel => ({ hoy: '2027-02-20', pagos: [], gastos: [], compras: [], comprados: [], precios: [], alias: {}, menu: [], ipc: {}, clima: {}, pedidos: [], cambios: [], tareas: [], toques: [], presupuestos: {}, ...x })

test('separa tarifa y consumo, y las partes suman la diferencia', () => {
  const r = C.precioYConsumo({ importe: 20000, consumo: 200 }, { importe: 36000, consumo: 240 })!
  expect([r.consumo, r.precio, Math.round(r.pctPrecio), Math.round(r.pctConsumo)]).toEqual([4000, 12000, 50, 20]); expect(C.precioYConsumo({ importe: 1, consumo: null }, { importe: 1, consumo: 2 })).toBeNull()
})
test('las causas suman exactamente el cambio del mes', () => {
  const p = base({ pagos: [pago('luz', '2027-01', 20000, 200), pago('luz', '2027-02', 36000, 240), pago('expensas', '2027-01', 95000), pago('expensas', '2027-02', 95000), pago('camion', '2027-01', 80000), pago('camion', '2027-02', 90000), pago('camion', '2027-02', 90000, null, '18')],
    gastos: [{ id: 'g', fecha: '2027-02-03', nombre: 'Plomero', categoria: 'otros', importe: 45000, persona: 'p' }], compras: [{ id: 'c', fecha: '2027-01-09', persona: 'p', total: 50000, negocio: null }] })
  const m = C.movimientos(p, cs), q = C.porQue(m, '2027-02', '2027-01')
  expect(Math.round(C.suma(q.map(x => x.monto)))).toBe(C.total(C.delMes(m, '2027-02')) - C.total(C.delMes(m, '2027-01')))
  expect(q.map(x => [x.nombre, x.tipo, Math.round(x.monto)])).toEqual([['Camión de agua', 'cantidad', 80000], ['Comida y compras', 'no estuvo', -50000], ['Plomero', 'nuevo', 45000], ['Camión de agua', 'precio', 20000], ['Luz', 'precio', 12000], ['Luz', 'consumo', 4000]])
})
test('resumen: explica con la tarifa solo si el consumo lo respalda', () => {
  const p = base({ pagos: [pago('luz', '2027-01', 20000, 200), pago('luz', '2027-02', 24400, 200)] })
  expect(C.resumen({ ...p, hoy: '2027-03-02' }, cs, '2027-02')).toEqual(['Se gastaron $4.400 más que en enero (22 %).', 'La luz subió 22 %. Consumieron casi lo mismo: fue la tarifa.'])
  expect(C.resumen(base({ hoy: '2027-03-02', pagos: [pago('luz', '2027-01', 20000, 200), pago('luz', '2027-02', 24000, 160)] }), cs, '2027-02')[1]).toBe('La luz subió 20 %. La tarifa subió, pero usaron menos.')
  expect(C.resumen(base(), cs, '2027-02')).toEqual([]); expect(C.resumen(base({ pagos: [pago('luz', '2027-02', 100)] }), cs, '2027-02')).toEqual(['Van $100. Lo más grande fue servicios: $100.'])
})
test('inflación acumulada, propia y meses sin dato', () => {
  expect(C.inflacion({ '2027-01': 10, '2027-02': 10 }, '2026-12', '2027-02')).toBeCloseTo(21); expect(C.inflacion({ '2027-01': 10 }, '2026-12', '2027-02')).toBeNull()
  const p = base({ ipc: { '2026-12': 2, '2027-01': 2, '2027-02': 2 }, pagos: [pago('luz', '2026-11', 100, 10), pago('luz', '2027-02', 300, 20), pago('expensas', '2026-11', 100), pago('expensas', '2027-02', 110)] })
  const r = C.inflacionPropia(p, cs)!; expect([r.meses, Math.round(r.propia), r.empujan[0].nombre]).toEqual([3, 30, 'Luz']); expect(r.oficial).toBeCloseTo(6.12, 1)
  const a = C.aumentos(p, cs).find(x => x.id === 'expensas')!; expect(a.acumulado[3]!.nominal).toBeCloseTo(10); expect(a.acumulado[12]).toBeNull(); expect(a.forma).toBeNull()
})
test('clima: distingue frío de cambio de uso', () => {
  const clima = Object.fromEntries([...Array(120)].map((_, i) => { const d = new Date(Date.UTC(2027, 3, 1) + i * 864e5).toISOString().slice(0, 10); return [d, d < '2027-05-21' ? 18 : 8] }))
  const gas = [{ id: 'gas', nombre: 'Gas', categoria: 'servicios', mensual: true, tipo: 'factura' }], f = (c: number, k = clima) => C.aumentos(base({ clima: k, pagos: [pago('gas', '2027-06', 100, 50), pago('gas', '2027-07', 200, c)] }), gas)[0].clima
  expect(f(90)).toContain('el clima lo explica'); expect(f(30)).toContain('no fue por el clima'); expect(f(90, {})).toBeNull()
  expect(f(90, Object.fromEntries(Object.keys(clima).map(k => [k, 15])))).toContain('cambio de uso')
})
test('proyección, tarifas de hace un año, ahorro y tendencia', () => {
  const ms = [...Array(13)].map((_, i) => C.sumarMes('2026-01', i)), p = base({ hoy: '2027-01-20', pagos: [...ms.map((m, i) => pago('luz', m, 1000 * (i + 1), 100)), ...ms.slice(0, 12).map(m => pago('expensas', m, 5000))] })
  expect(C.conTarifasViejas(p, cs, '2027-01')).toEqual({ ahora: 13000, viejo: 1000, cuantos: 1 }); expect(C.aumentos(p, cs)[0].forma).toContain('tendencia')
  p.pagos.push({ ...pago('expensas', '2027-01', 6000), estado: 'pendiente', pagado: null }); expect(C.proyeccion(p, cs, '2027-01').importe).toBe(19000)
  expect(C.proyeccion(p, cs, '2027-02').importe).toBe(13000 + 6000); expect(C.ahorro(p, cs)[0].nombre).toBe('Luz'); expect(C.proyeccion(base(), cs, '2027-03').faltan).toEqual(['Luz', 'Expensas'])
})
test('precios: canasta, dónde conviene, sin mezclar unidades', () => {
  const x = (producto: string, fecha: string, importe: number, negocio = 'A', cantidad = 1, unidad: string | null = null): C.Precio => ({ producto, rubro: 'r', fecha, negocio, importe, cantidad, unidad, compra: fecha, fuera: false })
  const p = base({ precios: ['Pan', 'Leche', 'Yerba'].flatMap(n => [x(n, '2027-01-15', 100), x(n, '2027-02-15', 130, 'B', 1)]).concat(x('Carne', '2027-02-01', 8000, 'A', 1, 'kg'), x('Carne', '2027-02-10', 900)) })
  expect(C.canasta(p, 1)).toEqual({ productos: 3, antes: 300, ahora: 390 }); expect(C.canasta(p, 6)).toBeNull()
  const r = C.preciosPorProducto(p); expect(r.find(q => q.nombre === 'Carne')!.cambio).toBeNull(); expect(r.find(q => q.nombre === 'Pan')!.conviene).toMatchObject({ negocio: 'A' })
})
const T = `VEA SUPERMERCADOS\nC.U.I.T. 30-00000000-0\nFecha 09/01/2027 Hora 11:20\n2 x 1.200,00\nLECHE ENT 1L (21%) 2.400,00\n7790000000001 PAN LACTAL 1.850,50\n0,450 kg x 8.000,00\nQUESO CREMOSO 3.600,00\nDESCUENTO -500,00\nSUBTOTAL 7.850,50\nTOTAL $ 7.350,50\nEfectivo 8.000,00\nVuelto 649,50`
test('ticket inventado: renglones, cantidades y total', () => {
  expect(leerTicket(T)).toEqual({ total: 7350.5, fecha: '2027-01-09', negocio: 'Vea', renglones: [{ texto: 'LECHE ENT 1L', importe: 2400, cantidad: 2, unidad: null }, { texto: 'PAN LACTAL', importe: 1850.5, cantidad: 1, unidad: null }, { texto: 'QUESO CREMOSO', importe: 3600, cantidad: .45, unidad: 'kg' }] })
  expect(leerTicket('TOTAL 100,00\nTOTAL 180,00').total).toBeNull(); expect(leerTicket('')).toEqual({ total: null, fecha: null, negocio: null, renglones: [] })
  expect(proponerNombre('LECHE ENT 1L', {}, ['Leches', 'Pan'])).toBe('Leches'); expect(proponerNombre('LECHE ENT 1L', { 'leche ent 1l': 'Leche entera' }, [])).toBe('Leche entera'); expect(proponerNombre('GALL SURTIDAS', {}, ['Leche'])).toBe('Gall surtidas')
})
test('QR fiscal: solo del organismo oficial', () => {
  const p = btoa(JSON.stringify({ ver: 1, fecha: '2027-01-09', cuit: 1, importe: 7350.5 }))
  expect(leerQr(`https://www.afip.gob.ar/fe/qr/?p=${p}`)).toEqual({ total: 7350.5, fecha: '2027-01-09' }); expect(leerQr(`https://afip.gob.ar.malo.com/?p=${p}`)).toBeNull(); expect(leerQr('hola')).toBeNull()
})
test('planilla', () => {
  expect(leerCsv('\ufeffFecha;Nombre;Importe;Categoría;Consumo\n10/11/2026;Luz;"30.000,50";servicios;200\nmal;x;1;;')).toEqual({ filas: [{ fecha: '2026-11-10', nombre: 'Luz', importe: 30000.5, categoria: 'servicios', consumo: 200, unidad: undefined }], mal: 1 })
  expect(leerCsv('a,b\n1,2')).toBeNull(); expect(leerCsv('fecha,gasto,monto\n2026-11-10,"Pan, leche",500')!.filas[0].nombre).toBe('Pan, leche')
})
test('servicios: luz, gas e internet suman en una sola categoría y adentro sale cada uno', () => {
  const s = ['Luz', 'Gas', 'Internet'].map(n => ({ id: n.toLowerCase(), nombre: n, categoria: 'servicios', mensual: true, tipo: 'factura' })), xs = C.movimientos(base({ pagos: [pago('luz', '2027-02', 100), pago('gas', '2027-02', 200), pago('internet', '2027-02', 45000)] }), s)
  expect(C.CATEGORIAS.servicios).toBe('Servicios'); expect(C.ranking(xs, x => x.categoria, x => x.importe)).toEqual([['servicios', 45300]]); expect(xs.map(x => [x.nombre, x.importe]).sort()).toEqual([['Gas', 200], ['Internet', 45000], ['Luz', 100]])
})
