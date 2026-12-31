import { diasEntre, mesTxt, pesos } from './util'

export type PagoP = { id: string; concepto: string; periodo: string; vence: string; estimado: boolean; estado: 'pendiente' | 'pagado'; importe: number | null; firme: boolean; pagado: string | null; persona: string | null; consumo: number | null; unidad: string | null; dias?: number | null; impuestos?: number | null; recargo?: number | null }
export type Precio = { producto: string; rubro: string; fecha: string; negocio: string | null; importe: number; cantidad: number; unidad: string | null; compra: string; fuera: boolean; texto?: string | null; sku?: string | null }
export type Panel = {
  hoy: string; pagos: PagoP[]; gastos: { id: string; fecha: string; nombre: string; categoria: string; importe: number; persona: string | null }[]
  compras: { id: string; fecha: string; persona: string; total: number | null; negocio: string | null }[]
  comprados: { producto: string; rubro: string; fecha: string; compra: string | null }[]; precios: Precio[]; alias: Record<string, string>
  menu: { fecha: string; comida: string }[]; ipc: Record<string, number>; clima: Record<string, number>
  pedidos: { pedida: string | null; cargada: string }[]; cambios: string[]
  tareas: { mes: string; persona: string | null; accion: string; n: number }[]; toques: { mes: string; persona: string; n: number }[]; presupuestos: Record<string, number>
  anotaciones?: { id: string; fecha: string; texto: string; concepto: string }[]
}
export type Con = { id: string; nombre: string; categoria: string; mensual?: boolean; tipo: string; ultima_cuota?: string | null }
export type Mov = { fecha: string; nombre: string; categoria: string; importe: number; concepto?: string; persona: string | null; negocio?: string | null; consumo?: number | null }

export const CATEGORIAS: Record<string, string> = { servicios: 'Servicios', agua: 'Agua', autos: 'Autos', expensas: 'Expensas', patentes: 'Patentes', comida: 'Comida y compras', otros: 'Otros' }
export const sumarMes = (mes: string, n: number) => new Date(Date.UTC(+mes.slice(0, 4), +mes.slice(5, 7) - 1 + n, 1)).toISOString().slice(0, 7)
export const sumarDias = (d: string, n: number) => new Date(Date.parse(d + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10)
export const suma = (n: number[]) => n.reduce((a, b) => a + b, 0)
export const pct = (ahora: number, antes: number) => (ahora / antes - 1) * 100
export const pctTxt = (n: number) => `${Math.abs(n) < 10 ? Math.abs(Math.round(n * 10) / 10).toString().replace('.', ',') : Math.abs(Math.round(n))} %`
export const juntar = <T,>(xs: T[], k: (x: T) => string) => { const r: Record<string, T[]> = {}; for (const x of xs) (r[k(x)] ??= []).push(x); return r }
const num = (n: unknown) => n == null ? null : Number(n)

/** Todo lo gastado, con la fecha en que salió la plata. De acá salen todos los totales, para que coincidan. */
export function movimientos(p: Panel, cs: Con[]): Mov[] {
  const c = new Map(cs.map(x => [x.id, x]))
  return [
    ...p.pagos.filter(x => x.estado === 'pagado' && x.importe && x.pagado).map(x => ({ fecha: x.pagado!, nombre: c.get(x.concepto)?.nombre ?? x.concepto, categoria: c.get(x.concepto)?.categoria ?? 'otros', importe: Number(x.importe), concepto: x.concepto, persona: x.persona, consumo: num(x.consumo) })),
    ...p.gastos.map(x => ({ fecha: x.fecha, nombre: x.nombre, categoria: x.categoria, importe: Number(x.importe), persona: x.persona })),
    ...p.compras.filter(x => x.total).map(x => ({ fecha: x.fecha, nombre: x.negocio ? `Compra en ${x.negocio}` : 'Compra', categoria: 'comida', importe: Number(x.total), persona: x.persona, negocio: x.negocio })),
  ].sort((a, b) => b.fecha.localeCompare(a.fecha))
}
export const delMes = (m: Mov[], mes: string) => m.filter(x => x.fecha.startsWith(mes))
export const total = (m: Mov[]) => suma(m.map(x => x.importe))

/** Inflación acumulada después de `desde` y hasta `hasta` inclusive. Null si falta algún mes. */
export function inflacion(ipc: Record<string, number>, desde: string, hasta: string): number | null {
  let f = 1
  for (let m = sumarMes(desde, 1); m <= hasta; m = sumarMes(m, 1)) { if (ipc[m] == null) return null; f *= 1 + Number(ipc[m]) / 100 }
  return (f - 1) * 100
}
export type Punto = { mes: string; importe: number; consumo: number | null; unidad: string | null; vence: string; dias?: number | null }
/** Un punto por mes: lo pagado y lo pendiente con importe confirmado. En el camión, el promedio de las cargas del mes. */
export function serie(p: Panel, concepto: string): Punto[] {
  const g = new Map<string, PagoP[]>()
  for (const x of p.pagos) if (x.concepto === concepto && x.importe && (x.estado === 'pagado' || x.firme)) g.set(x.periodo.slice(0, 7), [...g.get(x.periodo.slice(0, 7)) ?? [], x])
  return [...g].sort(([a], [b]) => a.localeCompare(b)).map(([mes, xs]) => ({ mes, importe: suma(xs.map(x => Number(x.importe))) / xs.length, consumo: xs.length === 1 && Number(xs[0].consumo) > 0 ? Number(xs[0].consumo) : null, unidad: xs[0].unidad, vence: xs.at(-1)!.vence, ...(xs[0].dias ? { dias: Number(xs[0].dias) } : {}) }))
}
/** Parte una diferencia en precio y consumo. Las dos partes suman exactamente la diferencia. */
export function precioYConsumo(a: { importe: number; consumo: number | null }, b: { importe: number; consumo: number | null }) {
  if (!a.consumo || !b.consumo) return null
  const antes = a.importe / a.consumo, ahora = b.importe / b.consumo
  return { consumo: (b.consumo - a.consumo) * antes, precio: (ahora - antes) * b.consumo, pctPrecio: pct(ahora, antes), pctConsumo: pct(b.consumo, a.consumo) }
}
export type Aumento = { id: string; nombre: string; puntos: Punto[]; cambio: number | null; antes: Punto | null; ultimo: Punto; partes: ReturnType<typeof precioYConsumo>; acumulado: Record<3 | 6 | 12, { nominal: number; oficial: number | null; hasta: string } | null>; forma: string | null; meses: string[]; clima: string | null }
export function aumentos(p: Panel, cs: Con[]): Aumento[] {
  const ultimoIpc = Object.keys(p.ipc).sort().at(-1) ?? ''
  return cs.flatMap(c => {
    const s = serie(p, c.id), u = s.at(-1)
    if (!u || c.id === 'patentes') return []
    const a = s.at(-2) ?? null, por = new Map(s.map(x => [x.mes, x]))
    const acum = (n: number) => { const b = por.get(sumarMes(u.mes, -n)); if (!b) return null; const hasta = u.mes < ultimoIpc ? u.mes : ultimoIpc; return { nominal: pct(u.importe, b.importe), oficial: hasta > b.mes ? inflacion(p.ipc, b.mes, hasta) : null, hasta } }
    // Subas por precio cuando hay consumo; si no, por importe.
    const v = s.map(x => x.consumo ? x.importe / x.consumo : x.importe), comparables = s.every(x => x.consumo) || s.every(x => !x.consumo)
    const subas = s.slice(1).map((x, i) => ({ mes: x.mes, sube: comparables && v[i + 1] > v[i] * 1.01 })), ult = subas.slice(-4), n = ult.filter(x => x.sube).length
    const forma = ult.length < 4 || !comparables ? null : n >= 3 ? 'Viene subiendo casi todos los meses: es una tendencia.' : n === 1 ? 'Subió una sola vez en los últimos meses: no es una tendencia.' : n === 0 ? 'Hace varios meses que no sube.' : 'Sube cada tanto.'
    const cuenta = new Map<string, number>(); for (const x of subas) if (x.sube) cuenta.set(x.mes.slice(5), (cuenta.get(x.mes.slice(5)) ?? 0) + 1)
    const meses = s.length >= 24 ? [...cuenta].filter(([, k]) => k >= 2).map(([m]) => mesTxt(`2027-${m}-01`)) : []
    return [{ id: c.id, nombre: c.nombre, puntos: s, cambio: a ? pct(u.importe, a.importe) : null, antes: a, ultimo: u, partes: a && precioYConsumo(a, u), acumulado: { 3: acum(3), 6: acum(6), 12: acum(12) }, forma, meses, clima: a && climaTxt(p, c, a, u) }]
  })
}
/** Grados-día: cuánto frío (bajo 18°) o calor (sobre 24°) hizo en los 30 días anteriores a cada factura. */
export function gradosDia(clima: Record<string, number>, vence: string, gas: boolean): number | null {
  const d = [...Array(30)].map((_, i) => clima[sumarDias(vence, -20 - i)]).filter(x => x != null).map(Number)
  return d.length < 25 ? null : suma(d.map(t => Math.max(0, 18 - t) + (gas ? 0 : Math.max(0, t - 24)))) / d.length * 30
}
function climaTxt(p: Panel, c: Con, a: Punto, b: Punto): string | null {
  if (!a.consumo || !b.consumo || c.tipo !== 'factura') return null
  const ga = gradosDia(p.clima, a.vence, c.id === 'gas'), gb = gradosDia(p.clima, b.vence, c.id === 'gas'), k = pct(b.consumo, a.consumo)
  if (ga == null || gb == null || Math.abs(k) < 8) return null
  const extremo = c.id === 'gas' ? 'frío' : 'frío o calor', mas = gb - ga
  if (Math.abs(mas) < 30) return `Usaron ${pctTxt(k)} ${k > 0 ? 'más' : 'menos'} con un clima parecido: parece un cambio de uso en casa.`
  return (mas > 0) === (k > 0) ? `Usaron ${pctTxt(k)} ${k > 0 ? 'más' : 'menos'} y también hizo ${mas > 0 ? 'más' : 'menos'} ${extremo}: el clima lo explica, al menos en parte.`
    : `Usaron ${pctTxt(k)} ${k > 0 ? 'más' : 'menos'} aunque hizo ${mas > 0 ? 'más' : 'menos'} ${extremo}: no fue por el clima.`
}

/** Cómo se nombra cada gasto en una frase. `s` elige singular o plural. */
const NOMBRES: Record<string, [string, string, boolean?]> = { luz: ['Luz', 'la luz'], gas: ['Gas', 'el gas'], expensas: ['Expensas', 'las expensas', true], camioneta: ['Cuota de la camioneta', 'la cuota de la camioneta'], auto: ['Cuota del auto', 'la cuota del auto'], bidones: ['Bidones de agua', 'los bidones de agua', true], camion: ['Camión de agua', 'el camión de agua'], patentes: ['Patentes', 'las patentes', true] }
export function decir(c: { id: string; nombre: string }) {
  const n = NOMBRES[c.id], igual = n?.[0] === c.nombre, t = igual ? n[1] : c.nombre
  return { t, T: t[0].toUpperCase() + t.slice(1), s: (uno: string, varios: string) => igual && n[2] ? varios : uno }
}
export type Causa = { nombre: string; monto: number; tipo: 'precio' | 'consumo' | 'nuevo' | 'no estuvo' | 'cantidad' | 'compras'; texto: string }
/** Por qué un mes salió distinto que otro. La suma de las causas es exactamente la diferencia. */
export function porQue(m: Mov[], mes: string, contra: string): Causa[] {
  const agrupar = (xs: Mov[]) => { const g = new Map<string, Mov[]>(); for (const x of xs) { const k = x.categoria === 'comida' ? 'Comida y compras' : x.nombre; g.set(k, [...g.get(k) ?? [], x]) } return g }
  const A = agrupar(delMes(m, contra)), B = agrupar(delMes(m, mes)), r: Causa[] = []
  for (const k of new Set([...A.keys(), ...B.keys()])) {
    const a = A.get(k), b = B.get(k), ta = total(a ?? []), tb = total(b ?? []), d = tb - ta, nom = k.toLowerCase()
    if (!a) r.push({ nombre: k, monto: d, tipo: 'nuevo', texto: `${k} no estaba en ${mesTxt(contra + '-01')}` })
    else if (!b) r.push({ nombre: k, monto: d, tipo: 'no estuvo', texto: `En ${mesTxt(mes + '-01')} no hubo ${nom}` })
    else if (k === 'Comida y compras') { if (d) r.push({ nombre: k, monto: d, tipo: 'compras', texto: `En comida y compras se gastó ${d > 0 ? 'más' : 'menos'}` }) }
    else {
      const pc = a.length === 1 && b.length === 1 && a[0].consumo && b[0].consumo ? precioYConsumo({ importe: ta, consumo: a[0].consumo }, { importe: tb, consumo: b[0].consumo }) : null
      if (pc) { if (Math.round(pc.precio)) r.push({ nombre: k, monto: pc.precio, tipo: 'precio', texto: `${k}: ${pc.precio > 0 ? 'subió' : 'bajó'} la tarifa` }); if (Math.round(pc.consumo)) r.push({ nombre: k, monto: pc.consumo, tipo: 'consumo', texto: `${k}: usaron ${pc.consumo > 0 ? 'más' : 'menos'}` }) }
      else if (a.length !== b.length) {
        const cant = (b.length - a.length) * ta / a.length, pre = d - cant
        r.push({ nombre: k, monto: cant, tipo: 'cantidad', texto: `${k}: ${b.length} ${b.length === 1 ? 'vez' : 'veces'} en lugar de ${a.length}` }); if (Math.round(pre)) r.push({ nombre: k, monto: pre, tipo: 'precio', texto: `${k}: cambió el importe` })
      } else if (d) r.push({ nombre: k, monto: d, tipo: 'precio', texto: `${k} ${d > 0 ? 'subió' : 'bajó'}` })
    }
  }
  return r.sort((x, y) => Math.abs(y.monto) - Math.abs(x.monto))
}
/** Las tres cosas más importantes del mes, solo con lo que los datos respaldan. */
export function resumen(p: Panel, cs: Con[], mes: string): string[] {
  const m = movimientos(p, cs), a = delMes(m, sumarMes(mes, -1)), b = delMes(m, mes); if (!b.length) return []
  const ant = mesTxt(sumarMes(mes, -1) + '-01'), r: string[] = []
  if (!a.length || mes === p.hoy.slice(0, 7)) {
    const g = Object.entries(juntar(b, x => x.categoria)).map(([k, x]) => [k, total(x)] as const).sort((x, y) => y[1] - x[1])[0]
    return [`${mes === p.hoy.slice(0, 7) ? 'Van' : 'Se gastaron'} ${pesos(total(b))}. Lo más grande fue ${CATEGORIAS[g[0]].toLowerCase()}: ${pesos(g[1])}.`]
  }
  const d = total(b) - total(a)
  r.push(Math.abs(pct(total(b), total(a))) < 1 ? `Se gastó casi lo mismo que en ${ant}.` : `Se gastaron ${pesos(Math.abs(d))} ${d > 0 ? 'más' : 'menos'} que en ${ant} (${pctTxt(pct(total(b), total(a)))}).`)
  for (const c of porQue(m, mes, sumarMes(mes, -1)).slice(0, 6)) {
    if (r.length === 3) break
    const x = aumentos({ ...p, pagos: p.pagos.filter(q => q.periodo.slice(0, 7) <= mes) }, cs).find(q => q.nombre === c.nombre)
    const D = x && decir(x); if (D && x?.partes && r.some(t => t.startsWith(D.T + ' '))) continue
    if (x?.partes && x.cambio != null && Math.abs(x.cambio) >= 3) r.push(`${D!.T} ${x.cambio > 0 ? D!.s('subió', 'subieron') : D!.s('bajó', 'bajaron')} ${pctTxt(x.cambio)}. ` + (Math.abs(x.partes.pctConsumo) < 5 ? 'Consumieron casi lo mismo: fue la tarifa.' : x.partes.precio * x.partes.consumo < 0 ? `La tarifa ${x.partes.precio > 0 ? 'subió' : 'bajó'}, pero usaron ${x.partes.consumo > 0 ? 'más' : 'menos'}.` : Math.abs(x.partes.precio) > Math.abs(x.partes.consumo) ? 'Pesó más la tarifa que el consumo.' : 'Pesó más el consumo que la tarifa.'))
    else r.push(`${c.texto}: ${pesos(Math.abs(c.monto))} ${c.monto > 0 ? 'más' : 'menos'}.`)
  }
  return r
}
/** Inflación de la casa: los mismos gastos, a los precios de antes y de ahora. */
export function inflacionPropia(p: Panel, cs: Con[]) {
  const au = aumentos(p, cs)
  for (const n of [12, 6, 3, 1]) {
    const mes = au.map(x => x.ultimo.mes).sort().at(-1); if (!mes) return null
    const filas = au.flatMap(x => {
      const h = x.ultimo, b = x.puntos.find(q => q.mes === sumarMes(h.mes, -n)); if (!b || h.mes <= sumarMes(mes, -3)) return []
      const con = b.consumo && h.consumo; return [{ nombre: x.nombre, antes: b.importe, ahora: con ? h.importe / h.consumo! * b.consumo! : h.importe, exacto: !!con || cs.find(c => c.id === x.id)?.tipo !== 'factura' }]
    }).filter(f => f.exacto)
    if (filas.length < 2) continue
    const ant = suma(filas.map(f => f.antes)), nom = pct(suma(filas.map(f => f.ahora)), ant), ult = Object.keys(p.ipc).sort().at(-1) ?? '', hasta = ult < mes ? ult : mes
    return { meses: n, desde: sumarMes(mes, -n), propia: nom, oficial: hasta > sumarMes(mes, -n) ? inflacion(p.ipc, sumarMes(mes, -n), hasta) : null, hasta, empujan: filas.map(f => ({ nombre: f.nombre, puntos: (f.ahora - f.antes) / ant * 100 })).sort((x, y) => y.puntos - x.puntos).slice(0, 3) }
  }
  return null
}
/** Lo de este mes con las tarifas de hace un año. */
export function conTarifasViejas(p: Panel, cs: Con[], mes: string) {
  const f = cs.flatMap(c => { const s = serie(p, c.id), h = s.find(x => x.mes === mes), v = s.find(x => x.mes === sumarMes(mes, -12)); return !h || !v || (c.tipo === 'factura' && !(h.consumo && v.consumo)) ? [] : [{ ahora: h.importe, viejo: h.consumo && v.consumo ? v.importe / v.consumo * h.consumo : v.importe }] })
  return f.length ? { ahora: suma(f.map(x => x.ahora)), viejo: suma(f.map(x => x.viejo)), cuantos: f.length } : null
}
export function ahorro(p: Panel, cs: Con[]) {
  return cs.filter(c => c.tipo === 'factura' || c.id === 'camion').flatMap(c => { const n = c.id === 'camion' ? p.pagos.filter(x => x.concepto === 'camion' && x.importe && x.periodo >= sumarMes(p.hoy.slice(0, 7), -11)) : serie(p, c.id).slice(-12); if (n.length < 3) return []
    return [{ nombre: c.nombre, anual: suma(n.map(x => Number(x.importe))) / Math.max(1, new Set(n.map(x => 'mes' in x ? x.mes : x.periodo)).size) * 12 * .1 }] }).sort((a, b) => b.anual - a.anual)
}
export function estimar(p: Panel, c: Con, mes: string): number | null {
  const s = serie(p, c.id).filter(x => x.mes < mes), u = s.at(-1); if (!u || !c.mensual) return null
  if (c.tipo !== 'factura') return u.importe
  const va = s.find(x => x.mes === sumarMes(mes, -12)); // mismo mes del año pasado, a la tarifa de hoy
  if (va?.consumo && u.consumo) return va.consumo * u.importe / u.consumo
  return suma(s.slice(-3).map(x => x.importe)) / Math.min(3, s.length)
}
export function proyeccion(p: Panel, cs: Con[], mes: string): { importe: number; faltan: string[] } {
  const m = movimientos(p, cs), hoy = p.hoy.slice(0, 7), faltan: string[] = []; let t = mes === hoy ? total(delMes(m, mes)) : 0
  for (const x of p.pagos) if (x.estado === 'pendiente' && x.importe && x.periodo.startsWith(mes) && !cs.find(c => c.id === x.concepto)?.mensual) t += Number(x.importe) // patentes ya cargadas
  for (const c of cs.filter(x => x.mensual && !(x.ultima_cuota && x.ultima_cuota.slice(0, 7) < mes))) {
    const q = p.pagos.find(x => x.concepto === c.id && x.periodo.startsWith(mes)); if (q?.estado === 'pagado' || (!q && mes === hoy)) continue
    const n = Number(q?.importe) || estimar(p, c, mes); if (n) t += n; else faltan.push(c.nombre)
  }
  // Lo que no tiene fecha fija (comida, camión y sueltos): el promedio de los últimos tres meses completos.
  const prev = [1, 2, 3].map(i => delMes(m, sumarMes(hoy, -i)).filter(x => !cs.find(c => c.id === x.concepto)?.mensual)).filter(x => x.length)
  if (prev.length) { const media = suma(prev.map(total)) / prev.length; t += mes === hoy ? Math.max(0, media - total(delMes(m, hoy).filter(x => !cs.find(c => c.id === x.concepto)?.mensual))) : media }
  return { importe: t, faltan }
}
export const ranking = <T,>(xs: T[], clave: (x: T) => string | null, valor: (x: T) => number) => { const g = new Map<string, number>(); for (const x of xs) { const k = clave(x); if (k) g.set(k, (g.get(k) ?? 0) + valor(x)) } return [...g].sort((a, b) => b[1] - a[1]) }

// ---------- Compras ----------
export const unitario = (x: Precio) => Number(x.importe) / Number(x.cantidad)
const mismaUnidad = (a: Precio, b: Precio) => (a.unidad ?? '') === (b.unidad ?? '')
export function preciosPorProducto(p: Panel) {
  const g = juntar(p.precios, x => x.producto)
  return Object.entries(g).map(([nombre, xs]) => {
    const u = xs!.at(-1)!, prev = xs!.filter(x => x.fecha < u.fecha && mismaUnidad(x, u)), a = prev[0]
    const n = new Map<string, Precio>(); for (const x of xs!) if (x.negocio && mismaUnidad(x, u) && diasEntre(x.fecha, p.hoy) <= 60) n.set(x.negocio, x)
    const donde = [...n.values()].sort((x, y) => unitario(x) - unitario(y))
    return { nombre, ultimo: u, cambio: a ? pct(unitario(u), unitario(a)) : null, desde: a?.fecha ?? null, conviene: donde.length > 1 && unitario(donde[0]) < unitario(donde.at(-1)!) * .98 ? { negocio: donde[0].negocio!, menos: -pct(unitario(donde[0]), unitario(donde.at(-1)!)) } : null }
  }).sort((a, b) => (b.cambio ?? -1e9) - (a.cambio ?? -1e9))
}
/** Los mismos productos, entonces y ahora. */
export function canasta(p: Panel, meses: number) {
  const corte = sumarDias(p.hoy, -Math.round(meses * 30.4)), g = Object.values(juntar(p.precios, x => x.producto))
  const f = g.flatMap(xs => { const u = xs!.at(-1)!, a = xs!.filter(x => x.fecha <= corte && mismaUnidad(x, u)).at(-1); return a && diasEntre(a.fecha, corte) < 45 && u.fecha > corte ? [[unitario(a), unitario(u)]] : [] })
  return f.length < 3 ? null : { productos: f.length, antes: suma(f.map(x => x[0])), ahora: suma(f.map(x => x[1])) }
}
export function costoComida(p: Panel, ingredientes: { nombre: string }[]) {
  const c = ingredientes.map(i => p.precios.filter(x => x.producto === i.nombre).at(-1)); const con = c.filter(Boolean) as Precio[]
  return { costo: suma(con.map(unitario)), faltan: c.length - con.length }
}
