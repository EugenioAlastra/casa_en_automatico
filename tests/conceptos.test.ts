import { agenda } from '../src/agenda'
import { expect, test } from 'vitest'
import { casa } from './base'
const mios = async (c: any, clave: string) => { const p = await c.pago(clave); return p && (await c.avisos(`entidad_id='${p.id}'`)).map((x: any) => `${x.cuando} ${x.nombre}`) }

test('cambiar las fechas corre los avisos ya programados y queda guardado para los meses siguientes', async () => {
  const c = await casa('2027-03-01 08:00'); await c.db.exec('select privado.generar_pagos()')
  const con = (await c.estado('admin')).conceptos.find((x: any) => x.id === 'expensas')
  const g = (d: any) => c.hacer('admin', 'guardar_concepto', { ...con, ...d })
  expect((await g({ desde: 12, hasta: 5 })).ok).toBe(false); expect((await g({ desde: 0, hasta: 5 })).ok).toBe(false)
  expect((await g({ desde: 8, hasta: 18, dias_admin: 6 })).ok).toBe(true)
  expect(await mios(c, 'expensas:2027-03')).toEqual(['2027-03-08 10:00 Mamá', '2027-03-12 10:00 Administrador', '2027-03-17 10:00 Mamá', '2027-03-18 09:00 Mamá', '2027-03-18 18:00 Mamá'])
  expect((await c.pago('expensas:2027-04')).v).toBe('2027-04-18')
  await c.reloj('2027-04-02 00:00'); await c.db.exec('select privado.cada_hora()'); expect((await c.pago('expensas:2027-05')).v).toBe('2027-05-18')
  expect((await c.hacer('mama', 'guardar_concepto', { id: 'expensas', desde: 1 })).ok).toBe(false)
})
test('la configuración la cambia solo el administrador', async () => {
  const c = await casa('2027-01-04 09:00'); await c.db.exec('select privado.generar_pagos()')
  const antes = JSON.stringify(await c.fila('select * from conceptos order by id')) + JSON.stringify(await c.fila('select * from config order by clave')), pago = (await c.pago('gas:2027-01')).id
  const nuevo = { nombre: 'X', tipo: 'transferencia', categoria: 'otros', desde: 1, hasta: 2 }
  for (const q of ['mama', 'papa', 'hermana'] as const) {
    for (const [a, d] of [['guardar_concepto', { id: 'gas', desde: 2, hasta: 3 }], ['agregar_concepto', nuevo], ['eliminar_concepto', { id: 'gas' }], ['recuperar_concepto', { id: 'gas' }], ['guardar_ajustes', { correo_gas: 'a@b.com' }], ['guardar_config', { mensaje_aguatero: 'x' }],
      ['guardar_persona', { id: c.ids[q].id, es_admin: true }], ['cargar_factura', { pago, importe: 1 }], ['anular_pago', { pago }], ['agregar_patente', { vence: '2027-05-05' }]] as const) expect((await c.hacer(q, a, d)).ok, `${q} ${a}`).toBe(false)
    expect((await c.estado(q)).admin ?? null).toBeNull()
  }
  expect(JSON.stringify(await c.fila('select * from conceptos order by id')) + JSON.stringify(await c.fila('select * from config order by clave'))).toBe(antes)
})
test('una fecha de factura ya cargada no se pisa', async () => {
  const c = await casa('2027-03-01 08:00'); await c.db.exec('select privado.generar_pagos()')
  await c.hacer('admin', 'cargar_factura', { pago: (await c.pago('gas:2027-03')).id, importe: 100, vence: '2027-03-04' })
  await c.hacer('admin', 'guardar_concepto', { id: 'gas', desde: 6, hasta: 9 })
  expect((await c.pago('gas:2027-03')).v).toBe('2027-03-04'); expect((await c.pago('gas:2027-04')).v).toBe('2027-04-06')
})
test('agregar, eliminar y recuperar un pago', async () => {
  const c = await casa('2027-02-20 08:00'); await c.db.exec('select privado.generar_pagos()')
  const nuevo = { nombre: 'Internet', tipo: 'transferencia', categoria: 'servicios', desde: 5, hasta: 31, importe: 30000, alias: 'X.Y', titular: 'Z', dias_admin: 2, responsable: c.ids.mama.id }
  expect((await c.hacer('mama', 'agregar_concepto', nuevo)).ok).toBe(false)
  expect((await c.hacer('admin', 'agregar_concepto', { ...nuevo, tipo: 'raro' })).ok).toBe(false)
  expect((await c.hacer('admin', 'agregar_concepto', nuevo)).ok).toBe(true); expect((await c.hacer('admin', 'agregar_concepto', nuevo)).ok).toBe(false)
  const id = (await c.uno(`select id from conceptos where nombre='Internet'`)).id
  expect(await mios(c, `${id}:2027-02`)).toEqual(['2027-02-24 10:00 Administrador', '2027-02-25 10:00 Mamá', '2027-02-26 09:00 Mamá', '2027-02-26 18:00 Mamá']) // febrero termina domingo 28
  await c.hacer('mama', 'pagado', { pago: (await c.pago(`${id}:2027-02`)).id })
  expect((await c.hacer('admin', 'eliminar_concepto', { id })).ok).toBe(true)
  expect(await mios(c, `${id}:2027-03`)).toEqual([]); await c.reloj('2027-03-01 00:00'); await c.db.exec('select privado.cada_hora()'); expect(await c.pago(`${id}:2027-04`)).toBeUndefined()
  const e = await c.estado('mama'); expect(e.conceptos.some((x: any) => x.id === id)).toBe(false); expect(e.eliminados).toMatchObject([{ id, nombre: 'Internet' }]); expect(e.pagos.filter((x: any) => x.concepto_id === id).map((x: any) => x.estado)).toEqual(['pagado'])
  expect(JSON.stringify((await c.estado('hermana')).eliminados)).not.toContain('30000')
  expect((await c.hacer('admin', 'recuperar_concepto', { id })).ok).toBe(true); expect((await mios(c, `${id}:2027-03`)).length).toBe(5)
})
test('si el mes ya pasó, el pago nuevo empieza el siguiente; una factura nueva también se lee del correo', async () => {
  const c = await casa('2027-02-20 08:00')
  expect((await c.hacer('admin', 'agregar_concepto', { nombre: 'Agua corriente', tipo: 'factura', categoria: 'servicios', desde: 3, hasta: 9, responsable: c.ids.mama.id })).ok).toBe(true)
  const id = (await c.uno(`select id from conceptos where nombre='Agua corriente'`)).id
  await c.db.exec('select privado.diaria()'); expect(await c.pago(`${id}:2027-02`)).toBeUndefined(); expect((await c.pago(`${id}:2027-03`)).v).toBe('2027-03-03')
  expect((await c.hacer('admin', 'guardar_ajustes', { [`correo_${id}`]: 'f@agua.ejemplo.com' })).ok).toBe(true); expect((await c.hacer('admin', 'guardar_ajustes', { correo_x: 'a' })).ok).toBe(false)
  const k = (await c.uno(`select valor from privado.ajustes where clave='clave_correo'`)).valor, sync = async (f: any = null) => (await c.como(null, 'select correo_sincronizar($1,$2::jsonb) r', [k, f && JSON.stringify(f)]))[0].r
  expect((await sync()).remitentes[id]).toBe('f@agua.ejemplo.com')
  expect((await sync([{ id: 'z', concepto: id, dominio: 'agua.ejemplo.com', autentico: true, importe: '900', vence: '2027-03-08' }])).resultado).toEqual({ z: 'cargada' })
  expect((await mios(c, `${id}:2027-03`))[0]).toBe('2027-02-20 08:00 Mamá')
})
test('eliminar el camión: cargar la cisterna no crea un pago; los bidones no adelantan el suyo', async () => {
  const c = await casa('2027-01-04 09:00'); await c.db.exec('select privado.generar_pagos()')
  await c.hacer('admin', 'eliminar_concepto', { id: 'camion' }); await c.hacer('papa', 'cisterna_baja')
  expect((await c.hacer('papa', 'ya_cargaron')).ok).toBe(true); expect(await c.fila(`select 1 from pagos where concepto_id='camion'`)).toEqual([])
  expect((await mios(c, 'bidones:2027-01'))[0]).toBe('2027-01-10 10:00 Mamá')
})
test('cuotas que faltan, datos extra de la factura y cambios anotados', async () => {
  const c = await casa('2027-01-04 09:00'); await c.db.exec('select privado.generar_pagos()')
  const g = (cuotas: any) => c.hacer('admin', 'guardar_concepto', { id: 'auto', desde: 10, hasta: 10, importe: 300000, cuotas }), fin = async () => (await c.uno(`select ultima_cuota::text f from conceptos where id='auto'`)).f
  expect((await g('1')).ok).toBe(true); expect(await fin()).toBe('2027-01-01'); expect(await c.pago('auto:2027-02')).toBeUndefined(); expect(await c.pago('auto:2027-01')).toBeDefined()
  await c.reloj('2027-02-01 00:00'); await c.db.exec('select privado.diaria()'); expect(await c.pago('auto:2027-02')).toBeUndefined()
  expect((await g('14')).ok).toBe(true); expect(await fin()).toBe('2028-02-01'); expect(await c.pago('auto:2027-02')).toBeDefined(); expect((await g('0')).ok).toBe(false); await g(null); expect(await fin()).toBeNull()
  const pago = (await c.pago('gas:2027-02')).id
  expect((await c.hacer('admin', 'cargar_factura', { pago, importe: 100, impuestos: 200 })).ok).toBe(false)
  expect((await c.hacer('admin', 'cargar_factura', { pago, importe: 100, vence: '2027-02-05', dias: 31, impuestos: 40, recargo: null })).ok).toBe(true)
  expect((await c.hacer('hermana', 'anotar_cambio', { texto: 'x', concepto: 'luz' })).ok).toBe(false); expect((await c.hacer('mama', 'anotar_cambio', { texto: 'x', concepto: 'expensas' })).ok).toBe(false)
  expect((await c.hacer('mama', 'anotar_cambio', { texto: 'Lámparas', concepto: 'luz' })).ok).toBe(true)
  const p = (await c.como('papa', 'select datos_panel() r'))[0].r; expect(p.anotaciones).toMatchObject([{ texto: 'Lámparas', concepto: 'luz' }]); expect(p.pagos.find((x: any) => x.id === pago)).toMatchObject({ dias: 31, impuestos: 40, recargo: null })
  expect((await c.como('hermana', 'select datos_panel() r'))[0].r.anotaciones).toEqual([]); await c.hacer('papa', 'quitar_cambio', { id: p.anotaciones[0].id }); expect((await c.como('papa', 'select datos_panel() r'))[0].r.anotaciones).toEqual([])
})
test('cuotas que cambian todos los meses: nunca se da por bueno el importe anterior', async () => {
  const c = await casa('2027-01-04 09:00'); await c.db.exec('select privado.generar_pagos()')
  await c.hacer('admin', 'guardar_concepto', { id: 'camioneta', desde: 7, hasta: 7, importe: 410000 }); await c.hacer('admin', 'guardar_concepto', { id: 'auto', desde: 10, hasta: 10, importe: 350000 })
  const cam = async (m: string) => c.pago('camioneta:2027-' + m), ene = await cam('01'); expect(ene).toMatchObject({ importe: '410000.00', importe_confirmado: false })
  expect((await c.hacer('hermana', 'pagado', { pago: ene.id })).ok).toBe(false); expect((await cam('01')).importe).toBe('410000.00')
  expect((await c.hacer('mama', 'pagado', { pago: ene.id })).ok).toBe(true); expect(await cam('01')).toMatchObject({ estado: 'pagado', importe: null, importe_confirmado: false })
  expect((await c.hacer('hermana', 'poner_importe', { pago: ene.id, importe: 5 })).ok).toBe(false); expect((await c.hacer('mama', 'poner_importe', { pago: ene.id, importe: 0 })).ok).toBe(false)
  expect((await c.hacer('mama', 'poner_importe', { pago: ene.id, importe: 421300 })).ok).toBe(true); expect((await c.hacer('mama', 'poner_importe', { pago: ene.id, importe: 9 })).ok).toBe(false)
  expect(await cam('01')).toMatchObject({ importe: '421300.00', importe_confirmado: true }); expect(await cam('02')).toMatchObject({ importe: '421300.00', importe_confirmado: false })
  await c.hacer('admin', 'cargar_factura', { pago: (await c.pago('auto:2027-02')).id, importe: 366000 }); await c.reloj('2027-01-11 10:00')
  expect((await c.hacer('mama', 'debito_si', { pago: (await c.pago('auto:2027-01')).id, importe: 420000 })).ok).toBe(true); expect(await c.pago('auto:2027-01')).toMatchObject({ importe: '420000.00', importe_confirmado: true })
  expect(await c.pago('auto:2027-02')).toMatchObject({ importe: '366000.00', importe_confirmado: true }) // el que ya estaba cargado se respeta
})
test('bidones: el importe sale de la boleta de cada mes', async () => {
  const c = await casa('2027-01-04 09:00'); await c.db.exec('select privado.generar_pagos()')
  const g = (x: any) => c.hacer('admin', 'guardar_concepto', { id: 'bidones', desde: 10, hasta: 15, importe: 24500, alias: 'A.B.C', titular: 'X', ...x }), bid = (m: string) => c.pago('bidones:2027-' + m)
  await g({ varia: true }); const p = await bid('01'); expect(p).toMatchObject({ importe: '24500.00', importe_confirmado: false })
  expect((await c.hacer('hermana', 'poner_importe', { pago: p.id, importe: 9 })).ok).toBe(false)
  expect((await c.hacer('mama', 'poner_importe', { pago: p.id, importe: 38000 })).ok).toBe(true); expect((await c.hacer('mama', 'poner_importe', { pago: p.id, importe: 38700 })).ok).toBe(true)
  expect(await bid('01')).toMatchObject({ importe: '38700.00', importe_confirmado: true, estado: 'pendiente' }); expect((await bid('02')).importe).toBe('24500.00')
  expect((await c.avisos(`entidad_id='${p.id}' and a.estado='pendiente'`))[0].cuerpo).toContain('$38.700. ')
  await c.hacer('mama', 'pagado', { pago: p.id }); expect(await bid('01')).toMatchObject({ estado: 'pagado', importe: '38700.00' }); expect(await bid('02')).toMatchObject({ importe_confirmado: false })
  await c.hacer('mama', 'pagado', { pago: (await bid('02')).id }); expect(await bid('02')).toMatchObject({ estado: 'pagado', importe: null })
  const exp = await c.pago('expensas:2027-01'); expect((await c.hacer('mama', 'poner_importe', { pago: exp.id, importe: 5 })).ok).toBe(false) // las expensas son fijas: se cambian para adelante
  await c.hacer('admin', 'guardar_concepto', { id: 'expensas', desde: 1, hasta: 10, importe: 100, varia: false }); expect((await c.pago('expensas:2027-01')).importe_confirmado).toBe(true)
  await c.hacer('admin', 'guardar_concepto', { id: 'expensas', desde: 1, hasta: 10, importe: 100, varia: true }); expect((await c.pago('expensas:2027-01')).importe_confirmado).toBe(false)
})
test('débito simple: avisa unos días antes y el mismo día, sin saldo ni demoras', async () => {
  const c = await casa('2027-01-05 10:00', true), nuevo = { nombre: 'Internet', tipo: 'debito', categoria: 'servicios', desde: 28, hasta: 31, dias_admin: 0, importe: 45000, cuenta: 'Banco', responsable: c.ids.admin.id }
  expect((await c.hacer('admin', 'agregar_concepto', { ...nuevo, pide_saldo: false })).ok).toBe(true); const k = (await c.uno(`select id from conceptos where nombre='Internet'`)).id
  const ver = async (mes: string) => (await c.avisos(`entidad_id=(select id::text from pagos where clave='${k}:${mes}')`)).map(x => `${x.cuando} ${x.nombre} ${x.cuerpo}`)
  expect(await ver('2027-01')).toEqual(['2027-01-28 10:00 Administrador El domingo 31 se debita solo: $45.000, de Banco.', '2027-01-31 10:00 Administrador Hoy se debita: $45.000. ¿Ya se debitó?'])
  expect((await ver('2027-02')).map(x => x.slice(0, 16))).toEqual(['2027-02-25 10:00', '2027-02-28 10:00']) // mes corto: también 3 días antes
  const p = (await c.uno(`select id from pagos where clave='${k}:2027-01'`)).id, est = async () => agenda(await c.estado('admin')).cosas.filter(x => x.titulo.includes('Internet')).map(x => `${x.dia} ${x.titulo}`)
  await c.reloj('2027-01-28 09:00'); expect(await est()).toEqual(['2027-01-28 Se debita: Internet · $45.000 (a confirmar)', '2027-01-31 Se debita: Internet']); expect((await c.hacer('admin', 'debito_si', { pago: p })).ok).toBe(false)
  await c.reloj('2027-01-31 09:00'); expect(await est()).toEqual(['2027-01-31 Confirmar débito: Internet · $45.000 (a confirmar)']); expect((await c.hacer('admin', 'debito_si', { pago: p, importe: 45000 })).ok).toBe(true); expect(await est()).toEqual([])
  // Con saldo, como la cuota del auto; y se puede cambiar después.
  await c.hacer('admin', 'guardar_concepto', { ...nuevo, id: k, pide_saldo: true }); expect((await ver('2027-02')).some(x => x.includes('Fijate que haya saldo'))).toBe(true)
  await c.hacer('admin', 'guardar_concepto', { ...nuevo, id: k, pide_saldo: false }); expect((await ver('2027-02')).length).toBe(2)
})
