import { expect, test } from 'vitest'
import { casa } from './base'
const armar = async (ahora: string) => {
  const c = await casa(ahora); await c.db.exec('select privado.cada_hora()')
  await c.hacer('admin', 'guardar_ajustes', { correo_gas: 'facturas@gas.ejemplo.com', enlace_gas: 'pagos.ejemplo.com' })
  const k = (await c.uno(`select valor from privado.ajustes where clave='clave_correo'`)).valor
  const sync = async (f: any = null) => (await c.como(null, `select correo_sincronizar($1,$2::jsonb) r`, [k, f && JSON.stringify(f)]))[0].r
  const fac = (x: any = {}) => ({ id: 'm1', concepto: 'gas', dominio: 'gas.ejemplo.com', autentico: true, importe: '32500.50', vence: '2027-02-04', enlace: 'https://pagos.ejemplo.com/a?b=1', consumo: '80', unidad: 'm³', ...x })
  return { c, sync, fac }
}
test('carga la factura una sola vez y queda a nombre del sistema', async () => {
  const { c, sync, fac } = await armar('2027-01-28 10:00')
  expect((await sync([fac()])).resultado).toEqual({ m1: 'cargada' }); expect((await sync([fac()])).resultado).toEqual({ m1: 'ya estaba' })
  const p = await c.pago('gas:2027-02'); expect(p).toMatchObject({ v: '2027-02-04', vence_estimado: false, importe: '32500.50', enlace: 'https://pagos.ejemplo.com/a?b=1' })
  expect((await c.fila(`select persona_id from historial where accion='factura_correo'`))).toEqual([{ persona_id: null }])
  expect((await c.avisos(`entidad_id='${p.id}' and p.nombre='Mamá'`))[0].acciones[0].url).toContain('pagos.ejemplo.com')
})
test('ante la duda no aplica nada y avisa al administrador, no a mamá', async () => {
  const { c, sync, fac } = await armar('2027-01-28 10:00')
  const casos = { importe: null, vence: 'mañana', autentico: false, enlace: 'https://pagos.ejemplo.com.malo.net/x' }
  let i = 0
  for (const [k, v] of Object.entries(casos)) expect((await sync([fac({ id: 'd' + i, [k]: v })])).resultado['d' + i++], k).toBe('revisar')
  for (const enlace of ['http://pagos.ejemplo.com/x', 'https://pagos.ejemplo.com@malo.net/x', 'javascript:alert(1)']) expect((await sync([fac({ id: enlace, enlace })])).resultado[enlace]).toBe('revisar')
  expect((await sync([fac({ id: 'z', dominio: 'otrogas.ejemplo.com.ar' })])).resultado.z).toBe('ignorada')
  expect((await c.pago('gas:2027-02')).importe).toBeNull()
  expect([...new Set((await c.avisos(`tipo='revision' and clave like 'correo:%'`)).map(a => a.nombre))]).toEqual(['Administrador'])
})
test('un aumento de más de 15 % se avisa al administrador', async () => {
  const { c, sync, fac } = await armar('2027-01-04 10:00')
  const e = await c.pago('gas:2027-01'); await c.hacer('admin', 'cargar_factura', { pago: e.id, importe: 28000 }); await c.hacer('mama', 'pagado', { pago: e.id })
  await sync([fac()]); expect((await c.avisos(`tipo='aumento'`)).map(a => [a.nombre, a.titulo])).toEqual([['Administrador', 'Gas subió 16 %']])
  await c.hacer('mama', 'cambiar_importe', { concepto: 'camion', importe: 90000 }); expect((await c.avisos(`tipo='aumento'`)).length).toBe(1) // 12,5 %
  await c.hacer('mama', 'cambiar_importe', { concepto: 'camion', importe: 120000 }); expect((await c.avisos(`tipo='aumento'`)).length).toBe(2)
})
test('correo de respaldo: lo que no llegó, una sola vez', async () => {
  const { c, sync } = await armar('2027-01-04 09:00')
  await c.reloj('2027-01-07 10:00'); await c.db.exec('select privado.cada_hora()')
  const t = (await c.uno('select tareas_tomar() r')).r.filter((x: any) => x.para === c.ids.mama.id && x.entidad === 'pago')
  await c.db.query('select tareas_cerrar($1,false,$2)', [t.map((x: any) => x.id), 'x'])
  const r = await sync(); expect(r.correos.length).toBeGreaterThan(0); expect(r.correos[0].para).toBe('mama@ejemplo.com'); expect(r.cron_ok).toBe(true)
  expect((await sync()).correos).toEqual([])
  await c.reloj('2027-01-07 13:30'); expect((await sync()).cron_ok).toBe(false)
})
test('si no llegó la factura avisa cuando empiezan los días de pago; si se corta la lectura también', async () => {
  const { c, sync } = await armar('2027-01-08 09:00')
  await sync([]); await c.reloj('2027-01-10 00:00'); await c.db.exec('select privado.cada_hora()')
  expect((await c.avisos(`clave like 'sin_factura:%'`)).map(a => a.titulo)).toEqual(['No llegó la factura de luz'])
  expect((await c.avisos(`clave like 'falla:correo:%'`)).length).toBe(1)
})
test('sensor: avisa, no duplica y al recuperarse crea el pago solo si se había pedido', async () => {
  const c = await casa('2027-01-04 03:00')
  const k = (await c.uno(`select valor from privado.ajustes where clave='clave_sensor'`)).valor
  const s = async (e: string, clave = k) => (await c.uno(`select sensor_cisterna($1,$2) r`, [clave, e])).r
  await expect(s('baja', 'mala')).rejects.toThrow('Clave incorrecta')
  const hora = async (h: string) => { await c.reloj(`2027-01-04 ${h}`); await c.db.exec('select privado.confirmar_cisterna()') }, abiertos = async () => (await c.fila(`select 1 from pedidos_agua`)).length
  // Falsa alarma: vuelve a normal antes de los 10 minutos.
  await c.reloj('2027-01-04 02:00'); expect((await s('baja')).ok).toBe(true); await hora('02:03'); await s('normal'); await hora('02:30'); expect(await abiertos()).toBe(0); expect(await c.avisos(`a.tipo='cisterna'`)).toEqual([])
  // Llegaron al revés: le pregunta solo al administrador.
  await s('normal'); await s('baja'); await hora('02:50'); expect(await abiertos()).toBe(0); expect((await c.avisos(`a.tipo='cisterna'`)).map(a => `${a.nombre} ${a.titulo}`)).toEqual(['Administrador ¿Falta agua en la cisterna?'])
  await c.reloj('2027-01-04 03:00'); expect((await s('baja')).ok).toBe(true); expect((await s('baja')).ok).toBe(false)
  await hora('03:09'); expect(await abiertos()).toBe(0); await hora('03:10'); await hora('03:11'); expect(await abiertos()).toBe(1)
  expect((await c.avisos(`entidad='pedido'`)).map(a => `${a.cuando} ${a.nombre}`)).toEqual(['2027-01-04 03:10 Mamá', '2027-01-04 06:00 Administrador'])
  await s('recuperada'); expect(await c.fila(`select 1 from pagos where concepto_id='camion'`)).toEqual([]); expect((await c.avisos(`clave like '%recupero'`)).length).toBe(1)
  await c.hacer('mama', 'agua_pedida'); await s('normal'); expect(await c.fila(`select 1 from pagos where concepto_id='camion'`)).toEqual([]); await s('recuperada'); await s('recuperada')
  expect((await c.fila(`select 1 from pagos where concepto_id='camion'`)).length).toBe(1)
  expect((await s('baja')).mensaje).toBe('Recién se cargó')
})
test('recordatorio sin importe: vale el vencimiento y se paga en la página con el número', async () => {
  const { c, sync, fac } = await armar('2027-01-10 11:00'); await c.hacer('admin', 'guardar_ajustes', { correo_luz: 'luz.ejemplo.com' })
  const luz = (x: any = {}) => fac({ concepto: 'luz', dominio: 'luz.ejemplo.com', importe: null, enlace: null, consumo: undefined, unidad: undefined, vence: '2027-01-14', nic: '1234567', sin_importe: true, ...x })
  expect((await sync([luz({ id: 'a' })])).resultado.a).toBe('revisar') // sin página cargada no hay dónde ver el importe
  const g = (x: any) => c.hacer('admin', 'guardar_concepto', { id: 'luz', desde: 10, hasta: 13, ...x })
  expect((await g({ pagina: 'http://malo' })).ok).toBe(false); expect((await g({ pagina: 'https://luz.ejemplo.com/', cliente: '1234567' })).ok).toBe(true)
  expect((await c.hacer('mama', 'guardar_concepto', { id: 'luz', cliente: '9' })).ok).toBe(false)
  expect((await sync([luz({ id: 'b', nic: '7654321' })])).resultado.b).toBe('ignorada'); expect((await sync([luz({ id: 'c', vence: '2026-12-14' })])).resultado.c).toBe('vieja')
  expect((await sync([luz({ id: 'd' })])).resultado.d).toBe('cargada'); expect((await sync([luz({ id: 'e' })])).resultado.e).toBe('ya estaba')
  const p = await c.pago('luz:2027-01'); expect(p).toMatchObject({ v: '2027-01-14', vence_estimado: false, importe: null, importe_confirmado: false })
  expect((await c.avisos(`entidad_id='${p.id}' and p.nombre='Mamá'`))[0]).toMatchObject({ titulo: 'Luz', cuerpo: 'Importe a confirmar. Vence el jueves 14.' })
  await c.hacer('mama', 'pagado', { pago: p.id, importe: 21000 }); expect(await c.pago('luz:2027-01')).toMatchObject({ estado: 'pagado', importe: '21000.00' })
  expect((await sync([luz({ id: 'f' })])).resultado.f).toBe('ya estaba')
})
test('un botón desconocido nunca se muestra; si hay página oficial, la factura se carga igual', async () => {
  const { c, sync, fac } = await armar('2027-01-28 10:00'); await c.hacer('admin', 'guardar_concepto', { id: 'gas', desde: 1, hasta: 5, pagina: 'https://gas.ejemplo.com/', cliente: '12345678' })
  expect((await sync([fac({ nic: '12345678', enlace: 'https://otro.net/x' })])).resultado).toEqual({ m1: 'cargada' })
  expect(await c.pago('gas:2027-02')).toMatchObject({ importe: '32500.50', enlace: null })
  const a = await c.avisos(`clave like 'boton:%'`); expect(a.map(x => x.nombre)).toEqual(['Administrador']); expect(a[0].cuerpo).toContain('otro.net')
})
test('un correo con dos facturas: avisa por la primera y la segunda espera a sus días', async () => {
  const { c, sync, fac } = await armar('2027-02-20 11:00'); await c.hacer('admin', 'guardar_ajustes', { correo_luz: 'luz.ejemplo.com' })
  await c.hacer('admin', 'guardar_concepto', { id: 'luz', desde: 10, hasta: 13, pagina: 'https://luz.ejemplo.com/', cliente: '1234567' })
  const luz = (id: string, vence: string) => fac({ id, concepto: 'luz', dominio: 'luz.ejemplo.com', importe: null, enlace: null, consumo: undefined, unidad: undefined, vence, nic: '1234567', sin_importe: true })
  const dos = [luz('a', '2027-03-10'), luz('a:1', '2027-04-12')]
  expect((await sync(dos)).resultado).toEqual({ a: 'cargada', 'a:1': 'cargada' }); expect((await sync(dos)).resultado).toEqual({ a: 'ya estaba', 'a:1': 'ya estaba' })
  const [m, a] = [await c.pago('luz:2027-03'), await c.pago('luz:2027-04')]; expect(a).toMatchObject({ v: '2027-04-12', vence_estimado: false, estado: 'pendiente' })
  const claves = async (id: string) => (await c.avisos(`entidad_id='${id}'`)).map(x => x.clave.split(':')[2]); expect(await claves(m.id)).toContain('llego'); expect(await claves(a.id)).not.toContain('llego')
  expect((await c.uno(`select min(momento at time zone 'America/Argentina/Mendoza')::date::text d, count(*)::int n from avisos where estado='pendiente' and entidad_id='${a.id}'`))).toMatchObject({ d: '2027-04-10' })
  await c.reloj('2027-03-01 00:10'); await c.db.exec('select privado.diaria()'); expect((await c.db.query(`select 1 from pagos where concepto_id='luz' and periodo='2027-04-01'`)).rows.length).toBe(1)
  expect((await c.hacer('mama', 'pagado', { pago: a.id })).ok).toBe(true)
})
test('el comprobante marca el pago solo si coincide todo', async () => {
  const { c, sync, fac } = await armar('2027-01-28 10:00'); await sync([fac()])
  const v = async (id: string, x: any = {}) => (await sync([{ id, concepto: 'gas', dominio: 'gas.ejemplo.com', autentico: true, comprobante: true, importe: 32500.5, vence: null, fecha: '2027-01-30', ...x }])).resultado[id]
  await c.reloj('2027-01-30 18:00')
  for (const [i, x] of [{ importe: 32500 }, { importe: null }, { fecha: null }, { fecha: '2027-02-15' }, { fecha: 'ayer' }].entries()) expect(await v('n' + i, x)).toBe('sin coincidencia')
  expect(await v('f', { autentico: false })).toBe('ignorada'); expect(await v('g', { dominio: 'otro.com' })).toBe('ignorada'); expect((await c.pago('gas:2027-02')).estado).toBe('pendiente')
  expect(await v('ok')).toBe('pagada'); const p = await c.pago('gas:2027-02'); expect(p).toMatchObject({ estado: 'pagado', pagado_por: null, importe: '32500.50' })
  expect((await c.avisos(`entidad_id='${p.id}' and a.estado='pendiente'`)).length).toBe(0); expect((await c.avisos(`tipo='revision' and clave like 'correo:%'`)).length).toBe(0)
  expect(await v('ok2')).toBe('sin coincidencia'); const r = await c.hacer('mama', 'pagado', { pago: p.id }); expect(r.ok).toBe(false); expect(r.mensaje).toContain('el comprobante del correo')
  const h = await c.uno(`select id from historial where accion='pagado' and entidad_id='${p.id}'`); expect((await c.hacer('admin', 'deshacer', { historial_id: h.id })).ok).toBe(true); expect((await c.pago('gas:2027-02')).estado).toBe('pendiente')
})
