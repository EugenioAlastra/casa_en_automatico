import { expect, test } from 'vitest'
import { casa } from './base'

test('nadie lee ni escribe las tablas directo', async () => {
  const c = await casa('2027-01-04 10:00')
  for (const t of ['personas','conceptos','pagos','historial','avisos','suscripciones','config','precios_historial','tandas_bidones','pedidos_agua','toques','latidos','feriados','productos','compras','compra_items','comidas','menu','gastos','compra_precios','presupuestos'])
    for (const q of ['mama', 'admin', null] as const) await expect(c.como(q, `select * from ${t}`), t).rejects.toThrow(/permission denied/)
  await expect(c.como('mama', `select * from privado.ajustes`)).rejects.toThrow(/permission denied/)
  await expect(c.como('mama', `select tareas_ajustes()`)).rejects.toThrow(/permission denied/)
  await expect(c.como('mama', `select tareas_tomar()`)).rejects.toThrow(/permission denied/)
  await expect(c.como(null, `select estado_app()`)).rejects.toThrow(/permission denied/)
  await expect(c.como(null, `select hacer('se_acabo')`)).rejects.toThrow(/permission denied/)
  await expect(c.como('mama', `select claves_instalacion()`)).rejects.toThrow('Sin permiso')
  await expect(c.como('mama', `select sensor_cisterna('x','baja')`)).rejects.toThrow(/permission denied/)
  await expect(c.como(null, `select correo_sincronizar('x')`)).rejects.toThrow('Clave incorrecta')
  await expect(c.como('mama', `update pulso set version=9`)).rejects.toThrow(/permission denied/)
})
test('todas las tablas tienen seguridad por fila', async () => {
  const c = await casa('2027-01-04 10:00')
  expect(await c.fila(`select relname from pg_class c join pg_namespace n on n.oid=c.relnamespace where relkind='r' and nspname in ('public','privado') and not relrowsecurity`)).toEqual([])
})
test('una cuenta de Google no invitada no entra', async () => {
  const c = await casa('2027-01-04 10:00')
  const u = await c.uno(`insert into auth.users(email,email_confirmed_at) values ('extra@ejemplo.com',now()) returning id`)
  c.ids.mama.user_id = u.id
  expect((await c.como('mama', `select vincular() r`))[0].r).toBe(false)
  expect(await c.estado('mama')).toBeNull()
  await expect(c.hacer('mama', 'se_acabo')).rejects.toThrow('Sin permiso')
})
test('vincular exige Google y correo verificado', async () => {
  const c = await casa('2027-01-04 10:00')
  await c.db.exec(`update personas set user_id=null where nombre='Papá'`)
  const v = async () => (await c.como('papa', `select vincular() r`))[0].r
  expect(await v()).toBe(false) // cuenta con contraseña, sin Google
  await c.db.query(`insert into auth.identities values ($1,'google','{"email":"papa@ejemplo.com"}')`, [c.ids.papa.user_id])
  expect(await v()).toBe(true)
  expect((await c.estado('papa')).yo.nombre).toBe('Papá')
})
test('la hermana no ve importes ni datos de cobro', async () => {
  const c = await casa('2027-01-04 10:00')
  await c.hacer('admin', 'guardar_concepto', { id: 'camion', alias: 'ALIAS.SECRETO', titular: 'Fulano', importe: 81234 })
  await c.db.exec('select privado.generar_pagos()')
  await c.hacer('papa', 'cisterna_baja'); await c.hacer('hermana', 'ya_cargaron')
  const e = JSON.stringify(await c.estado('hermana'))
  expect(e).not.toMatch(/81234|ALIAS|Fulano|"config"|"mensaje_aguatero": ?"/)
  const p = (await c.uno(`select id from pagos where concepto_id='camion'`)).id
  expect((await c.hacer('hermana', 'pagado', { pago: p })).ok).toBe(false)
  await c.hacer('mama', 'pagado', { pago: p })
  const h = JSON.stringify((await c.como('hermana', `select ver_historial() r`))[0].r)
  expect(h).toContain('Mamá pagó'); expect(h).not.toMatch(/81234|ALIAS/)
  expect(JSON.stringify(await c.estado('mama'))).toMatch(/81234/)
})
test('solo el administrador configura; el cambio de alias se advierte', async () => {
  const c = await casa('2027-01-04 10:00')
  await c.db.exec('select privado.generar_pagos()')
  for (const a of ['guardar_concepto', 'guardar_persona', 'guardar_config', 'cargar_factura', 'agregar_patente', 'anular_pago', 'aviso_prueba'])
    expect((await c.hacer('mama', a, { id: 'expensas', alias: 'OTRO' })).ok, a).toBe(false)
  const expensas = async () => (await c.estado('mama')).conceptos.find((x: any) => x.id === 'expensas')
  await c.hacer('admin', 'guardar_concepto', { id: 'expensas', alias: 'UNO', titular: 'Barrio', importe: 100 })
  expect((await expensas()).cobro_cambio).toBeNull() // la primera carga no es un cambio
  await c.hacer('admin', 'guardar_concepto', { id: 'expensas', alias: 'DOS', titular: 'Barrio', importe: 100 })
  expect((await expensas()).cobro_cambio).toContain('Cambió el alias')
  await c.hacer('mama', 'pagado', { pago: (await c.pago('expensas:2027-01')).id })
  expect((await expensas()).cobro_cambio).toBeNull()
})
test('el historial no se puede editar ni borrar, ni siquiera desde la base', async () => {
  const c = await casa('2027-01-04 10:00')
  await c.hacer('papa', 'se_acabo')
  for (const s of [`update historial set texto='x'`, `delete from historial`, `truncate historial`, `delete from precios_historial`])
    await expect(c.db.exec(s)).rejects.toThrow('no se edita ni se borra')
})
test('deshacer agrega un registro y conserva el anterior', async () => {
  const c = await casa('2027-01-04 10:00')
  await c.db.exec('select privado.generar_pagos()')
  const p = await c.pago('camioneta:2027-01'); const antes = (await c.avisos(`entidad_id='${p.id}'`)).length
  const r = await c.hacer('mama', 'pagado', { pago: p.id })
  expect((await c.hacer('papa', 'deshacer', { historial_id: r.historial_id })).ok).toBe(false)
  expect((await c.hacer('mama', 'deshacer', { historial_id: r.historial_id })).ok).toBe(true)
  expect((await c.hacer('mama', 'deshacer', { historial_id: r.historial_id })).ok).toBe(false)
  expect((await c.pago('camioneta:2027-01')).estado).toBe('pendiente')
  expect((await c.avisos(`entidad_id='${p.id}'`)).length).toBe(antes)
  expect((await c.fila(`select accion from historial where persona_id is not null order by id`)).map(x => x.accion)).toEqual(['pagado', 'deshacer'])
})
test('una acción reenviada sin conexión no se duplica y conserva la hora', async () => {
  const c = await casa('2027-01-04 10:00')
  const k = '11111111-1111-4111-8111-111111111111'
  const a = await c.hacer('papa', 'se_acabo', {}, k, '2027-01-04T11:30:00Z')
  const b = await c.hacer('papa', 'se_acabo', {}, k, '2027-01-04T11:30:00Z')
  expect(b).toMatchObject({ ok: true, historial_id: a.historial_id })
  const h = await c.fila(`select en, registrado_en from historial`)
  expect(h.length).toBe(1); expect(h[0].en.toISOString()).toBe('2027-01-04T11:30:00.000Z'); expect(h[0].registrado_en.toISOString()).toBe('2027-01-04T13:00:00.000Z')
})
