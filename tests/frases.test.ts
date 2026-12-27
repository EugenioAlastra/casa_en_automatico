import { expect, test } from 'vitest'
import * as C from '../src/calculos'
import { achicados, frases, paraComparar, principales } from '../src/frases'
const con = (id: string, nombre: string, categoria: string, tipo: string, x = {}): C.Con => ({ id, nombre, categoria, tipo, mensual: true, ...x })
const cs = [con('luz', 'Luz', 'servicios', 'factura'), con('gas', 'Gas', 'servicios', 'factura'), con('expensas', 'Expensas', 'expensas', 'transferencia'), con('auto', 'Cuota del auto', 'autos', 'debito', { ultima_cuota: '2028-02-01' }), con('patentes', 'Patentes', 'patentes', 'presencial', { mensual: false })]
const pago = (concepto: string, mes: string, importe: number | null, x: Partial<C.PagoP> = {}): C.PagoP => ({ id: concepto + mes, concepto, periodo: mes + '-01', vence: `${mes}-10`, estimado: false, estado: 'pagado', importe, firme: true, pagado: `${mes}-10`, persona: 'm', consumo: null, unidad: null, ...x })
const base = (x: Partial<C.Panel> = {}): C.Panel => ({ hoy: '2027-03-02', pagos: [], gastos: [], compras: [], comprados: [], precios: [], alias: {}, menu: [], ipc: {}, clima: {}, pedidos: [], cambios: [], tareas: [], toques: [], presupuestos: {}, ...x })
const de = (p: C.Panel, id: string, mes = '2027-02') => frases(p, cs, mes, 4).find(f => f.id.split(':')[0] === id)?.texto
const compra = (fecha: string, total: number | null, negocio = 'Vea') => ({ id: fecha, fecha, persona: 'p', total, negocio })
const precio = (producto: string, fecha: string, importe: number, x: Partial<C.Precio> = {}): C.Precio => ({ producto, rubro: 'Almacén', fecha, negocio: 'Vea', importe, cantidad: 1, unidad: null, compra: fecha, fuera: false, ...x })
const meses = (n: number, hasta = '2027-02') => [...Array(n)].map((_, i) => C.sumarMes(hasta, i - n + 1))
const ipc = Object.fromEntries(meses(30).map(m => [m, 2]))

test('sin datos no hay ninguna frase', () => { for (const m of ['2027-03', '2027-02', '2026-12']) expect(frases(base({ ipc, clima: { '2027-01-01': 25 } }), cs.map(c => ({ ...c, ultima_cuota: null })), m, 4)).toEqual([]) })
test('1, 2, 12, 17 y 25: el mes explicado', () => {
  const p = base({ pagos: [pago('gas', '2027-01', 30000), pago('gas', '2027-02', 50000), pago('expensas', '2027-01', 100000), pago('expensas', '2027-02', 112000), pago('auto', '2027-01', 300000), pago('auto', '2027-02', 300000), pago('patentes', '2027-01', 20000)] })
  expect(de(p, 'culpable')).toBe('Si el gas hubiera costado lo mismo que en enero, habrían gastado $8.000 menos que en enero.')
  expect(de(p, 'anual')).toBe('Las expensas subieron $12.000: son $144.000 más por año.')
  expect(de(p, 'pordia')).toBe('La casa costó $16.500 por día: $4.125 por persona.')
  expect(de(p, 'comprometido')).toBe('De cada $100, $89 ya están comprometidos: las expensas y la cuota del auto.')
  expect(de(p, 'autos', '2027-01')).toBe('Los autos costaron $320.000: 71 % de todos los gastos.')
  expect(de({ ...p, hoy: '2027-02-20' }, 'culpable')).toBeUndefined() // el mes en curso no se compara entero
})
test('3, 5, 13, 23, 24 y 29: facturas', () => {
  const f = (m: string, i: number, k: number, x = {}) => pago('gas', m, i, { consumo: k, unidad: 'm³', ...x })
  const p = base({ hoy: '2027-07-02', pagos: [f('2026-05', 100, 50), f('2026-06', 138, 60), f('2027-05', 200, 40, { dias: 29 }), f('2027-06', 280, 54, { dias: 34, impuestos: 117.6, recargo: 20 })] })
  expect(de(p, 'normal', '2027-06')).toBe('El gas subió 40 %. El año pasado, para la misma época, había subido 38 %: es lo habitual.')
  expect(de(p, 'dias', '2027-06')).toBe('La factura de gas vino 40 % más cara, pero cubre 34 días en lugar de 29. Por día, subió 19 %.')
  expect(de(p, 'uso', '2027-06')).toBe('Usaron 21 % menos gas que en junio del año pasado.')
  expect(de(p, 'impuestos', '2027-06')).toBe('De cada $100 de gas, $42 son impuestos y cargos fijos.'); expect(de(p, 'recargos', '2027-06')).toBe('Este año pagaron $20 de recargos por pagar tarde.')
  expect(de(p, 'buena', '2027-06')).toBeUndefined(); expect(de(base({ pagos: [f('2026-02', 9000, 9), f('2027-02', 5000, 9)] }), 'buena')).toBe('Buena noticia: el gas costó $4.000 menos que en febrero del año pasado.')
})
test('6: lo que cuesta un día de frío, solo si se ve claro', () => {
  const clima: Record<string, number> = {}, frio = [18, 16, 12, 8, 6, 10, 15, 18]
  meses(8, '2027-08').forEach((m, i) => { for (let d = 0; d < 31; d++) clima[C.sumarDias(`${m}-10`, -20 - d)] = frio[i] })
  const pagos = (k: (i: number) => number) => meses(8, '2027-08').map((m, i) => pago('gas', m, k(i) * 100, { consumo: k(i) }))
  expect(de(base({ hoy: '2027-08-20', clima, pagos: pagos(i => 20 + (18 - frio[i]) * 30 * .5) }), 'grado', '2027-08')).toMatch(/^Un día de mucho frío \(8° de promedio\) suma unos \$[45]\d\d de gas\.$/)
  expect(de(base({ hoy: '2027-08-20', clima, pagos: pagos(i => [90, 20, 80, 30, 85, 25, 70, 40][i]) }), 'grado', '2027-08')).toBeUndefined()
})
test('9, 10 y 14: contra la inflación y subas de a poquito', () => {
  const serie = (c: string, a: number, f: number) => meses(13).map((m, i) => pago(c, m, a * f ** i)), p = base({ ipc, pagos: [...serie('auto', 300000, 1.005), ...serie('expensas', 100000, 1.04), ...serie('luz', 30000, 1.05)] })
  expect(de(p, 'peso')).toBe('La cuota del auto subió 6,2 % en un año y la inflación fue 27 %: hoy pesa menos que antes.')
  expect(de(p, 'ganaron')).toMatch(/^De 3 pagos, 2 subieron más que la inflación en un año: la luz y las expensas\. Entre todos cuestan \$\d+\.\d{3} extra por mes\.$/)
  expect(de(p, 'lenta')).toBe('Las expensas suben de a poquito y casi no se nota: en 6 meses fue 27 %.')
})
test('11, 18 y 22: lo que viene', () => {
  const pen = (c: string, v: string, i: number | null) => pago(c, v.slice(0, 7), i, { estado: 'pendiente', pagado: null, vence: v, firme: !!i })
  const p = base({ hoy: '2027-01-02', pagos: [pen('expensas', '2027-01-10', 120000), pen('auto', '2027-01-10', 300000), pen('gas', '2027-01-01', null), pen('patentes', '2027-02-12', 180000)] })
  p.pagos.push(pen('luz', '2027-01-14', 40000))
  expect(de(p, 'hacefalta', '2027-01')).toBe('Hasta el 10 de enero hay que tener $420.000. Después, $40.000 más. Sin contar el gas.')
  expect(de(p, 'cuotas', '2027-01')).toBe('Faltan 14 cuotas para terminar de pagar el auto: termina en febrero de 2028.')
  expect(de(p, 'distinto', '2027-01')).toBe('En febrero se suman las patentes: $180.000 más.'); expect(de(p, 'hacefalta', '2026-12')).toBeUndefined()
  const fin = cs.map(c => c.id === 'auto' ? { ...c, ultima_cuota: '2027-01-01' } : c); expect(frases(p, fin, '2027-01', 4).find(f => f.id === 'termina:auto')!.texto).toBe('Desde febrero ya no se paga la cuota del auto: $300.000 menos por mes.')
})
test('15: si sirvió el cambio', () => {
  const s = (d: number) => base({ hoy: '2027-07-02', anotaciones: [{ id: 'a', fecha: '2027-03-05', texto: 'lámparas nuevas', concepto: 'luz' }], pagos: [...meses(3, '2026-06'), ...meses(3, '2027-06')].map((m, i) => pago('luz', m, 1000, { consumo: i < 3 ? 200 : d })) })
  expect(de(s(164), 'cambio', '2027-06')).toBe('Desde «lámparas nuevas», usan 18 % menos de luz que un año antes.'); expect(de(s(164), 'cambio', '2027-05')).toBeUndefined()
})
test('21 y 30: el año', () => {
  const p = base({ hoy: '2027-01-15', pagos: meses(12, '2026-12').flatMap((m, i) => [pago('gas', m, i === 6 ? 90000 : 20000 + i * 100), pago('expensas', m, i === 3 ? 90000 : 100000 + i * 2000)]) })
  expect(de(p, 'mascaro', '2027-01')).toMatch(/^El mes más caro fue julio: gastaron \d+ % más que en los otros\. Lo que más pesó: el gas\.$/)
  expect(de(p, 'anio', '2026-12')).toMatch(/^En 2026 gastaron \$1\.[\d.]+\. Lo que más subió: las expensas, 22 %\. El mes más barato fue abril\.$/)
})
test('4, 8, 16, 19, 26, 27 y 28: súper', () => {
  const xs = (f: string, v: number, q: number) => ['Pan', 'Leche', 'Yerba'].map(n => precio(n, f, v * q, { cantidad: q }))
  const p = base({ compras: [compra('2027-01-10', 300), compra('2027-02-10', 780)], precios: [...xs('2027-01-10', 100, 1), ...xs('2027-02-10', 120, 2), precio('Queso', '2027-02-10', 60)] })
  expect(de(p, 'porquesuper')).toBe('En el súper gastaron $480 más: $300 más por la cantidad, $120 más por precios y $60 más por llevar otros productos.')
  expect(de({ ...p, compras: [...p.compras, compra('2027-02-20', null)] }, 'porquesuper')).toBeUndefined()
  const g = (f: string, t: string, i: number) => precio('Galletitas', f, i, { texto: t })
  expect(de(base({ precios: [g('2027-01-10', 'GALLETITAS X 250G', 1000), g('2027-03-01', 'GALLETITAS X 220 G', 1000)] }), 'envase', '2027-03')).toBe('Galletitas ahora trae 30 g menos y cuesta lo mismo: en realidad subió 14 %.')
  expect(achicados(base({ precios: [g('2027-01-10', 'GALLETITAS A 250G', 1000), g('2027-03-01', 'GALLETITAS B 220G', 1000)] }))).toEqual([])
  const ch = base({ compras: [compra('2027-02-01', 50000), ...[3, 5, 8, 12].map(d => compra(`2027-02-${String(d).padStart(2, '0')}`, 15000))] })
  expect(de(ch, 'chicas')).toBe('Las 4 compras chicas sumaron $60.000: más que la compra más grande.'); expect(de(ch, 'comidadia')).toBe('La comida y las compras costaron $3.929 por día para los 4.')
  const a = ['2027-01-01', '2027-02-01', '2027-03-01'].map((f, i) => precio('Aceite', f, 1000 * 1.06 ** i)); expect(de(base({ ipc, precios: a }), 'demas', '2027-03')).toMatch(/^Aceite viene subiendo [56](,\d)? % por mes, más que la inflación\. Conviene llevar dos\.$/); expect(de(base({ ipc, precios: a.map(x => ({ ...x, rubro: 'Verdulería' })) }), 'demas', '2027-03')).toBeUndefined()
  expect(de(base({ compras: [...meses(8, '2027-01').map(m => compra(m + '-05', 10000)), compra('2027-02-09', 20000)] }), 'raro')).toBe('La compra del 9 de febrero ($20.000) fue el doble de lo habitual.')
  expect(de(base({ precios: [1, 2, 3, 4, 5].map(d => precio('Pan', `2027-02-0${d}`, 10, { fuera: d < 5 })) }), 'olvido', '2027-03')).toBe('Pan: 4 de las últimas 5 veces no estaba en la lista. Conviene anotarlo siempre.')
})
test('20: solo compara con el súper online si hay bastante para comparar', () => {
  const xs = (n: number, x = {}) => base({ compras: [compra('2027-02-25', 5000)], precios: [...Array(n)].map((_, i) => precio('P' + i, '2027-02-25', 100, { sku: String(i + 1), ...x })) })
  expect(paraComparar(xs(5))!.items.length).toBe(5); expect(paraComparar(xs(4))).toBeNull(); expect(paraComparar(xs(6, { unidad: 'kg' }))).toBeNull()
})
test('7: la cisterna con calor', () => {
  const clima: Record<string, number> = {}; for (let i = 0; i < 400; i++) { const d = C.sumarDias('2026-06-01', i); clima[d] = d < '2026-10-15' ? 12 : 26 }
  const f = (ds: string[]) => de(base({ clima, pedidos: ds.map(c => ({ pedida: null, cargada: c + 'T12:00:00Z' })) }), 'cisterna')
  expect(f(['2026-08-20', '2026-09-04', '2026-09-19', '2026-10-04', '2026-11-01', '2026-11-10', '2026-11-19', '2026-11-28'])).toMatch(/^Con calor la cisterna dura unos 9 días; con fresco, \d+\.$/); expect(f(['2026-08-20', '2026-09-04', '2026-11-10'])).toBeUndefined()
})
test('arriba van tres como máximo y sin repetir el mismo gasto', () => {
  const f = (id: string, peso: number, sobre?: string) => ({ id, tema: 'pagos' as const, texto: id, peso, sobre })
  expect(principales([f('a', 90, 'gas'), f('b', 80, 'gas'), f('c', 70), f('d', 60, 'luz'), f('e', 55)]).map(x => x.id)).toEqual(['a', 'c', 'd']); expect(principales([f('a', 40)])).toEqual([])
})
