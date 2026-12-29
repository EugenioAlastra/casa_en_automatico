import { expect, test } from 'vitest'
import { casa } from './base'
import { agenda } from '../src/agenda'
const it = (...n: string[]) => ({ items: n.map(nombre => ({ nombre })) })
const lista = async (c: any) => (await c.estado('papa')).compras

test('aprende: un maple por semana se recomienda la semana siguiente', async () => {
  const c = await casa('2027-01-08 10:00')
  for (const s of ['2027-01-09', '2027-01-16', '2027-01-23']) {
    expect((await lista(c)).sugerencias).toEqual([])
    await c.reloj(`${s} 11:00`); await c.hacer('papa', 'agregar_compra', { items: [{ nombre: s === '2027-01-16' ? 'huevo' : 'Huevos', cantidad: '1 maple' }] })
    expect((await c.hacer('papa', 'compra_hecha', {})).ok).toBe(true)
  }
  expect((await c.fila('select 1 from productos')).length).toBe(1) // "huevo" y "Huevos" son lo mismo
  await c.reloj('2027-01-24 10:00'); expect((await lista(c)).sugerencias).toEqual([]) // recién comprado
  await c.reloj('2027-01-26 10:00')
  const [s] = (await lista(c)).sugerencias
  expect(s).toMatchObject({ nombre: 'Huevos', cantidad: '1 maple', motivo: 'Se compra cada semana' })
  await c.hacer('hermana', 'agregar_compra', { items: [{ producto: s.producto, origen: 'habitual', motivo: s.motivo }] })
  const l = await lista(c); expect(l.sugerencias).toEqual([]); expect(l.items[0]).toMatchObject({ nombre: 'Huevos', cantidad: '1 maple' })
})
test('"Ya hay" calla la sugerencia por un ciclo', async () => {
  const c = await casa('2027-01-08 10:00')
  for (const s of ['2027-01-09', '2027-01-16', '2027-01-23']) { await c.reloj(`${s} 11:00`); await c.hacer('papa', 'agregar_compra', it('Leche')); await c.hacer('papa', 'compra_hecha') }
  await c.reloj('2027-01-28 10:00')
  const [s] = (await lista(c)).sugerencias; const r = await c.hacer('papa', 'callar_sugerencia', { producto: s.producto })
  expect((await lista(c)).sugerencias).toEqual([])
  await c.hacer('papa', 'deshacer', { historial_id: r.historial_id }); expect((await lista(c)).sugerencias.length).toBe(1)
})
test('compra hecha: todo menos lo que no había, que sigue en la lista; y se deshace', async () => {
  const c = await casa('2027-01-09 10:00')
  await c.hacer('papa', 'agregar_compra', it('Pan', 'Leche', 'Yerba'))
  expect((await c.hacer('mama', 'agregar_compra', it('leches'))).mensaje).toBe('Ya estaba en la lista')
  const yerba = (await lista(c)).items.find((x: any) => x.nombre === 'Yerba')
  const r = await c.hacer('hermana', 'compra_hecha', { faltaron: [yerba.id], total: 15000, negocio: 'Almacén' })
  let l = await lista(c)
  expect(l.items.map((x: any) => [x.nombre, x.no_habia])).toEqual([['Yerba', true]]); expect(l.compras[0]).toMatchObject({ productos: 2, negocio: 'Almacén' })
  await c.hacer('papa', 'agregar_compra', it('Pan'))
  expect((await c.hacer('hermana', 'deshacer', { historial_id: r.historial_id })).ok).toBe(true)
  l = await lista(c); expect(l.items.map((x: any) => x.nombre)).toEqual(['Leche', 'Pan', 'Yerba']); expect(l.compras).toEqual([])
  expect((await c.hacer('hermana', 'compra_hecha', { total: -5 })).ok).toBe(false)
})
test('avisos: jueves, viernes si nadie se anotó, lunes y miércoles si falta; nunca a mamá', async () => {
  const c = await casa('2027-01-06 23:00')
  await c.hacer('mama', 'agregar_compra', it('Pan'))
  const dia = async (d: string) => { await c.reloj(`${d} 00:00`); await c.db.exec('select privado.cada_hora()'); return (await c.avisos(`entidad='compras'`)).map(a => `${a.cuando.slice(11)} ${a.nombre}`) }
  const tres = (h: string) => [`${h} Administrador`, `${h} Papá`, `${h} Hermana`]
  expect(await dia('2027-01-07')).toEqual(tres('19:00')); expect(await dia('2027-01-08')).toEqual(tres('19:00'))
  expect((await c.hacer('papa', 'compro_yo')).ok).toBe(true); expect((await c.hacer('hermana', 'compro_yo')).mensaje).toContain('Papá')
  expect(await c.avisos(`entidad='compras'`)).toEqual([])
  expect(await dia('2027-01-09')).toEqual([]); expect(await dia('2027-01-11')).toEqual(['10:00 Papá'])
  await c.hacer('papa', 'compra_hecha'); expect(await dia('2027-01-13')).toEqual([])
  expect(await dia('2027-01-14')).toEqual([]) // lista vacía: no molesta
})
test('menú: propone sin repetir y sugiere ingredientes con el motivo', async () => {
  const c = await casa('2027-01-11 10:00')
  expect((await c.hacer('papa', 'proponer_menu')).ok).toBe(false)
  for (const [n, i] of [['Tarta', ['Acelga', 'Tapa de tarta']], ['Guiso', ['Lentejas']], ['Milanesas', ['Carne']], ['Fideos', ['Fideos']]] as const)
    expect((await c.hacer('papa', 'guardar_comida', { nombre: n, ingredientes: [...i.map(nombre => ({ nombre })), { nombre: 'Sal', basico: true }] })).ok).toBe(true)
  expect((await c.hacer('papa', 'proponer_menu')).ok).toBe(true)
  let l = await lista(c); const m = Object.keys(l.menu).sort().map(k => l.menu[k])
  expect(m.length).toBe(7); expect(new Set(m.slice(0, 4)).size).toBe(4)
  expect(l.sugerencias.find((x: any) => x.nombre === 'Sal').motivo).toMatch(/^Fijate si hay/)
  const tarta = l.comidas.find((x: any) => x.nombre === 'Tarta').id
  await c.hacer('mama', 'elegir_menu', { fecha: '2027-01-12', comida: tarta }); l = await lista(c)
  expect(l.sugerencias.find((x: any) => x.nombre === 'Acelga').motivo).toMatch(/^Para tarta del /)
  await c.hacer('papa', 'quitar_comida', { id: tarta }); l = await lista(c); expect(Object.values(l.menu)).not.toContain(tarta)
})
test('tres columnas: queda exactamente lo que se escribe, se puede corregir y no arrastra la cantidad vieja', async () => {
  const c = await casa('2027-01-08 10:00'), ver = async () => (await lista(c)).items.map((x: any) => [x.nombre, x.cantidad, x.unidad])
  const xs = [['ajo', '2 a 4', 'cabezas'], ['Garbanzos secos', '1', 'paquete de 400gr aprox'], ['Leche, la de siempre', null, null], ['Pan', '0.5', 'KG'], ['Papas medianas/grandes', '1,5', 'kg'], ['Queso', '1/2', null], ['Sal', null, 'poca'], ['Zanahoria', '0,5', 'kg']]
  expect((await c.hacer('papa', 'agregar_compra', { items: xs.map(([nombre, cantidad, unidad]) => ({ nombre, cantidad: cantidad ?? '', unidad: unidad ?? '' })) })).ok).toBe(true)
  const orden = (a: any[]) => a.slice().sort((p, q) => String(p[0]).localeCompare(q[0])); expect(orden(await ver())).toEqual(orden(xs))
  expect((await c.hacer('mama', 'agregar_compra', { items: [{ nombre: 'Pan', cantidad: '2', unidad: '' }] })).mensaje).toBe('Ya estaba en la lista. Ahora dice Pan: 2')
  const pan = (await lista(c)).items.find((x: any) => x.nombre === 'Pan'); expect(pan).toMatchObject({ cantidad: '2', unidad: null })
  expect((await c.hacer('hermana', 'editar_compra', { item: pan.id, nombre: 'Queso', cantidad: '1' })).mensaje).toBe('Eso ya está en la lista'); expect((await c.hacer('hermana', 'editar_compra', { item: pan.id, nombre: ' ' })).ok).toBe(false)
  expect((await c.hacer('hermana', 'editar_compra', { item: pan.id, nombre: 'Pan casero', cantidad: '0,75', unidad: 'kg' })).mensaje).toBe('Listo. Pan casero: 0,75 kg'); expect(await ver()).toContainEqual(['Pan casero', '0,75', 'kg'])
  await c.hacer('papa', 'compra_hecha'); await c.hacer('papa', 'agregar_compra', it('Papas medianas/grandes')); expect(await ver()).toEqual([['Papas medianas/grandes', null, null]])
})
test('listas con fecha: cada una se compra por separado y aparece en su día', async () => {
  const c = await casa('2027-01-06 10:00'), ver = async () => (await lista(c)).items.map((x: any) => `${x.lista ?? '-'} ${x.nombre}`).sort()
  await c.hacer('papa', 'agregar_compra', it('Pan', 'Leche', 'Yerba')); await c.hacer('papa', 'agregar_compra', { ...it('Pan', 'Carne'), lista: '2027-01-09' })
  expect(await ver()).toEqual(['- Leche', '- Pan', '- Yerba', '2027-01-09 Carne', '2027-01-09 Pan']) // el mismo producto puede ir en dos listas
  for (const f of ['2027-01-05', 'x', '2031-01-01']) { expect((await c.hacer('papa', 'agregar_compra', { ...it('Sal'), lista: f })).ok).toBe(false); expect((await c.hacer('papa', 'mover_compra', { items: [], lista: f })).ok).toBe(false) }
  const id = async (n: string, l: string | null) => (await lista(c)).items.find((x: any) => x.nombre === n && x.lista === l).id
  expect((await c.hacer('mama', 'mover_compra', { items: [await id('Pan', null)], lista: '2027-01-09' })).mensaje).toBe('Ya está en la otra lista: pan')
  expect((await c.hacer('mama', 'mover_compra', { items: [await id('Leche', null), await id('Yerba', null)], lista: '2027-01-08' })).mensaje).toBe('Listo, 2 productos a la lista del viernes 8')
  const ag = agenda(await c.estado('mama')).cosas.filter(x => x.clave.startsWith('lista:')); expect(ag.map(x => [x.dia, x.titulo, x.nota])).toEqual([['2027-01-08', 'Comprar · 2 productos', 'Leche, Yerba'], ['2027-01-09', 'Comprar · 2 productos', 'Carne, Pan']])
  const r = await c.hacer('papa', 'compra_hecha', { lista: '2027-01-08', faltaron: [await id('Yerba', '2027-01-08')] }); expect(r.ok).toBe(true)
  expect(await ver()).toEqual(['- Pan', '2027-01-08 Yerba', '2027-01-09 Carne', '2027-01-09 Pan']); expect((await lista(c)).hecha).toBe(false) // la compra semanal sigue pendiente
  expect((await c.hacer('papa', 'deshacer', { historial_id: r.historial_id })).ok).toBe(true); expect(await ver()).toContain('2027-01-08 Leche')
  await c.hacer('papa', 'compra_hecha', { lista: '' }); expect((await ver()).filter((x: string) => x.startsWith('-'))).toEqual([]); expect((await lista(c)).hecha).toBe(true)
  await c.reloj('2027-01-10 10:00'); expect(agenda(await c.estado('papa')).cosas.find(x => x.limite === '2027-01-09')).toMatchObject({ dia: '2027-01-10', urgente: 'Era para el sábado 9' })
})
test('listas con nombre: dos el mismo día, cambiarles el día y mover o crear desde un producto', async () => {
  const c = await casa('2027-01-06 10:00'), nueva = (lista_nombre: string, lista_fecha: string) => ({ lista: 'nueva', lista_nombre, lista_fecha })
  const ver = async () => { const l = await lista(c); return l.items.map((i: any) => { const x = l.listas.find((y: any) => y.id === i.lista_id); return `${x ? [x.nombre, x.fecha].filter(Boolean).join(' ') : '-'} | ${i.nombre}` }).sort() }
  await c.hacer('papa', 'agregar_compra', { ...it('Carne', 'Pollo'), ...nueva('Carnicería', '2027-01-09') }); await c.hacer('papa', 'agregar_compra', { ...it('Pan'), ...nueva('Súper', '2027-01-09') }); await c.hacer('papa', 'agregar_compra', it('Leche'))
  expect(await ver()).toEqual(['- | Leche', 'Carnicería 2027-01-09 | Carne', 'Carnicería 2027-01-09 | Pollo', 'Súper 2027-01-09 | Pan'])
  expect(agenda(await c.estado('mama')).cosas.filter(x => x.clave.startsWith('lista:')).map(x => x.titulo)).toEqual(['Comprar: Carnicería · 2 productos', 'Comprar: Súper · 1 producto'])
  const l = async (n: string) => (await lista(c)).listas.find((x: any) => x.nombre === n).id, p = async (n: string) => (await lista(c)).items.find((x: any) => x.nombre === n).id
  expect((await c.hacer('hermana', 'editar_lista', { lista: await l('Súper'), nombre: 'Súper', fecha: '2027-01-10' })).mensaje).toBe('Listo, ahora es Súper del domingo 10')
  for (const x of [{ fecha: '2027-01-02' }, { fecha: 'x' }, { nombre: '', fecha: '' }]) expect((await c.hacer('papa', 'editar_lista', { lista: await l('Súper'), nombre: 'Súper', ...x })).ok).toBe(false)
  expect((await c.hacer('papa', 'editar_compra', { item: await p('Pollo'), nombre: 'Pollo', cantidad: '1,5', unidad: 'kg', lista: await l('Súper') })).ok).toBe(true)
  expect((await c.hacer('papa', 'editar_compra', { item: await p('Leche'), nombre: 'Leche', ...nueva('Almacén', '2027-01-10') })).ok).toBe(true)
  expect((await c.hacer('papa', 'mover_compra', { items: [await p('Carne')], ...nueva('', '') })).mensaje).toBe('Ponele un nombre o un día a la lista')
  expect(await ver()).toEqual(['Almacén 2027-01-10 | Leche', 'Carnicería 2027-01-09 | Carne', 'Súper 2027-01-10 | Pan', 'Súper 2027-01-10 | Pollo'])
  await c.hacer('papa', 'compra_hecha', { lista: await l('Súper') }); expect(await ver()).toEqual(['Almacén 2027-01-10 | Leche', 'Carnicería 2027-01-09 | Carne'])
  await expect(c.como('papa', 'select * from listas')).rejects.toThrow(/permission denied/)
})
test('hacer compras: salen los tildados, lo que falta queda en la misma lista y la compra sigue pendiente', async () => {
  const c = await casa('2027-01-08 10:00'), por = async (n: string) => (await lista(c)).items.find((x: any) => x.nombre === n)
  await c.hacer('papa', 'agregar_compra', it('Pan', 'Leche', 'Yerba')); await c.hacer('papa', 'agregar_compra', { ...it('Carne', 'Pollo'), lista: 'nueva', lista_nombre: 'Carnicería', lista_fecha: '2027-01-09' }); await c.hacer('papa', 'compro_yo')
  expect((await c.hacer('papa', 'compra_hecha', { lista: '', comprados: [] })).ok).toBe(false)
  const r = await c.hacer('papa', 'compra_hecha', { lista: '', comprados: [(await por('Pan')).id] }); expect(r.mensaje).toBe('Listo. Quedan 2 productos por comprar')
  let l = await lista(c); expect(l.items.map((x: any) => x.nombre)).toEqual(['Carne', 'Leche', 'Pollo', 'Yerba']); expect(l.hecha).toBe(false)
  expect(agenda(await c.estado('papa')).cosas.find(x => x.clave === 'compras')!.titulo).toBe('Compras · 2 productos')
  await c.reloj('2027-01-11 00:00'); await c.db.exec('select privado.cada_hora()'); expect((await c.avisos(`entidad='compras'`)).map(a => a.nombre)).toEqual(['Papá']) // el lunes recuerda lo que falta
  const antes = (await por('Carne')).lista_id; await c.hacer('papa', 'compra_hecha', { lista: antes, comprados: [(await por('Pollo')).id] }); expect((await por('Carne')).lista_id).toBe(antes); expect((await lista(c)).listas).toMatchObject([{ id: antes, nombre: 'Carnicería', fecha: '2027-01-09' }])
  expect((await c.hacer('papa', 'compra_hecha', { lista: '', comprados: [(await por('Leche')).id, (await por('Yerba')).id] })).mensaje).not.toContain('Quedan'); l = await lista(c); expect(l.hecha).toBe(true); expect(l.compras.length).toBe(3)
  expect((await c.hacer('admin', 'deshacer', { historial_id: r.historial_id })).ok).toBe(true); expect((await por('Pan')).lista_id).toBeNull()
})
test('tildes: los ven todos en el momento, sin llenar el historial, y se van al finalizar o deshacer', async () => {
  const c = await casa('2027-01-08 10:00'), pulso = async () => (await c.uno('select version from pulso')).version, hist = async () => (await c.uno('select count(*)::int n from historial')).n
  await c.hacer('papa', 'agregar_compra', it('Pan', 'Leche')); const ids = (await lista(c)).items.map((x: any) => x.id), ver = async (q: any) => (await c.estado(q)).compras.items.map((x: any) => x.carrito_por)
  const p = await pulso(), h = await hist(); expect((await c.hacer('papa', 'tildar', { items: [ids[0]], si: true })).ok).toBe(true)
  expect(await pulso()).toBeGreaterThan(p); expect(await hist()).toBe(h); for (const q of ['mama', 'admin', 'hermana']) expect(await ver(q)).toEqual([c.ids.papa.id, null])
  await c.hacer('hermana', 'tildar', { items: ids, si: true }); expect(await ver('mama')).toEqual([c.ids.papa.id, c.ids.hermana.id]) // el primero que lo puso
  await c.hacer('mama', 'tildar', { items: [ids[1]], si: false }); expect(await ver('papa')).toEqual([c.ids.papa.id, null])
  const r = await c.hacer('papa', 'compra_hecha', { lista: '', comprados: [ids[0]] }); await c.hacer('papa', 'deshacer', { historial_id: r.historial_id }); expect(await ver('papa')).toEqual([null, null])
})
