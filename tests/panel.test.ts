import { expect, test } from 'vitest'
import { casa } from './base'
const panel = async (c: any, q: any = 'papa') => (await c.como(q, 'select datos_panel() r'))[0].r

test('gastos: agregar, deshacer, y la hermana no los ve', async () => {
  const c = await casa('2027-01-11 10:00')
  const r = await c.hacer('papa', 'agregar_gasto', { nombre: 'Plomero', importe: 45000, categoria: 'otros' })
  expect((await panel(c)).gastos.length).toBe(1); expect((await panel(c, 'hermana')).gastos).toEqual([]); expect((await panel(c, 'hermana')).pagos).toEqual([])
  expect((await c.hacer('mama', 'deshacer', { historial_id: r.historial_id })).ok).toBe(false)
  expect((await c.hacer('papa', 'deshacer', { historial_id: r.historial_id })).ok).toBe(true); expect((await c.hacer('papa', 'deshacer', { historial_id: r.historial_id })).ok).toBe(false)
  expect((await panel(c)).gastos).toEqual([]); expect((await c.hacer('papa', 'agregar_gasto', { nombre: 'x', importe: -1 })).ok).toBe(false)
  await expect(panel(c, null)).rejects.toThrow()
})
test('importar: facturas a su servicio, no duplica, tolera filas malas y se deshace entero', async () => {
  const c = await casa('2027-01-11 10:00')
  const filas = [{ fecha: '2026-11-10', nombre: 'Luz', importe: 30000, consumo: 200, unidad: 'kWh' }, { fecha: '2026-11-12', nombre: 'Dentista', importe: 20000 }, { fecha: 'x', nombre: 'Mal', importe: 1 }]
  const r = await c.hacer('admin', 'importar_gastos', { filas }); expect(r.mensaje).toBe('Listo, se cargaron 2. 1 filas no se entendieron')
  expect(await c.pago('luz:2026-11')).toMatchObject({ estado: 'pagado', importe: '30000.00', consumo: '200.00' })
  expect((await c.hacer('admin', 'importar_gastos', { filas: filas.slice(0, 2) })).ok).toBe(false); expect((await c.hacer('papa', 'importar_gastos', { filas })).ok).toBe(false)
  await c.hacer('admin', 'deshacer', { historial_id: r.historial_id }); expect(await c.pago('luz:2026-11')).toBeUndefined()
})
test('ticket: guarda precios, aprende nombres y marca lo que no estaba en la lista', async () => {
  const c = await casa('2027-01-11 10:00')
  await c.hacer('papa', 'agregar_compra', { items: [{ nombre: 'Leche' }] })
  await c.hacer('papa', 'compra_hecha', { total: 3200, negocio: 'Almacén', precios: [{ nombre: 'Leche', texto: 'LECHE ENT. 1L', importe: 2400, cantidad: 2 }, { nombre: 'Alfajor', texto: 'ALFAJOR', importe: 800 }] })
  const p = await panel(c); expect(p.precios.map((x: any) => [x.producto, x.fuera])).toEqual([['Leche', false], ['Alfajor', true]]); expect(p.alias['leche ent. 1l']).toBe('Leche')
  await c.hacer('mama', 'guardar_ticket', { compra: p.compras[0].id, total: 3300, precios: [] }); expect((await panel(c)).precios).toEqual([]); expect((await panel(c)).compras[0].total).toBe(3300)
})
test('fuentes, resumen del mes y permisos', async () => {
  const c = await casa('2027-02-02 00:00')
  const [{ r }] = await c.fila(`select tareas_fuentes('[{"fecha":"2026-12-31","valor":2.1}]','{"time":["2027-01-30","2027-01-31"],"temperature_2m_mean":[24.5,null]}') r`)
  expect(r).toEqual({ ipc: '2026-12-01', clima: '2027-01-30', dias: 1 })
  await c.fila(`insert into gastos(fecha,nombre,categoria,importe) values ('2027-01-15','x','otros',10)`)
  await c.db.exec('select privado.diaria()'); expect((await c.avisos(`tipo='resumen'`)).map(a => [a.nombre, a.titulo])).toEqual([['Administrador', 'Ya está el resumen de enero']])
  await c.hacer('admin', 'guardar_presupuesto', { categoria: 'comida', importe: 200000 }); expect((await panel(c)).presupuestos).toEqual({ comida: 200000 }); expect((await panel(c, 'hermana')).presupuestos).toEqual({})
  expect((await c.estado('admin')).admin.uso.mb).toBeGreaterThan(0)
  await expect(c.como('mama', `select tareas_fuentes('[]','{}')`)).rejects.toThrow(/permission denied/)
})
