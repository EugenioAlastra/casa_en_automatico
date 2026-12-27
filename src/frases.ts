import * as C from './calculos'
import { diasEntre, fechaTxt, mesTxt, pesos } from './util'

/** Una estadística contada en una frase. Si los datos no alcanzan, no hay frase y no se muestra nada. */
export type Frase = { id: string; tema: 'pagos' | 'super' | 'agua' | 'viene'; texto: string; peso: number; sobre?: string }
const { sumarMes, suma, pct, pctTxt, decir } = C
const mm = (mes: string) => mesTxt(mes + '-01'), lista = (x: string[]) => x.length < 2 ? x.join('') : `${x.slice(0, -1).join(', ')} y ${x.at(-1)}`
const mediana = (n: number[]) => { const s = [...n].sort((a, b) => a - b), i = s.length >> 1; return s.length % 2 ? s[i] : (s[i - 1] + s[i]) / 2 }
const diasDelMes = (mes: string) => diasEntre(mes + '-01', sumarMes(mes, 1) + '-01')
const enTiempo = (n: number) => n === 12 ? 'un año' : n === 1 ? 'un mes' : `${n} meses`

/** Cuánto suma de consumo cada grado de frío (o calor), solo si los datos lo muestran con claridad. */
export function porGrado(p: C.Panel, ps: C.Punto[], frio: boolean): number | null {
  const xy = ps.filter(x => x.consumo).flatMap(x => {
    const d = [...Array(30)].map((_, i) => p.clima[C.sumarDias(x.vence, -20 - i)]).filter(t => t != null).map(Number)
    return d.length < 25 ? [] : [[suma(d.map(t => Math.max(0, frio ? 18 - t : t - 24))) / d.length * 30, x.consumo! / (x.dias ?? 30) * 30]]
  })
  if (xy.length < 6) return null
  const mx = suma(xy.map(q => q[0])) / xy.length, my = suma(xy.map(q => q[1])) / xy.length
  const sxy = suma(xy.map(([x, y]) => (x - mx) * (y - my))), sxx = suma(xy.map(([x]) => (x - mx) ** 2)), syy = suma(xy.map(([, y]) => (y - my) ** 2))
  return sxx > 100 && syy > 0 && sxy > 0 && sxy ** 2 / (sxx * syy) >= .5 ? sxy / sxx : null
}
/** Separa el cambio del súper en precios, cantidad y productos distintos. Las tres partes suman la diferencia. */
export function porQueSuper(p: C.Panel, mes: string) {
  const datos = (m: string) => {
    const cs = p.compras.filter(x => x.fecha.startsWith(m)), con = p.precios.filter(x => x.fecha.startsWith(m)), t = suma(cs.map(x => Number(x.total ?? 0)))
    if (!cs.length || cs.some(x => !x.total) || suma(con.map(x => Number(x.importe))) < t * .8) return null
    return new Map(Object.entries(C.juntar(con, x => `${x.producto}|${x.unidad ?? ''}`)).map(([k, xs]) => { const i = suma(xs.map(x => Number(x.importe))), q = suma(xs.map(x => Number(x.cantidad))); return [k, { i, q, u: i / q }] }))
  }
  const a = datos(sumarMes(mes, -1)), b = datos(mes); if (!a || !b) return null
  let precio = 0, cantidad = 0, distintos = 0, iguales = 0
  for (const k of new Set([...a.keys(), ...b.keys()])) { const x = a.get(k), y = b.get(k)
    if (x && y) { iguales++; precio += (y.u - x.u) * y.q; cantidad += (y.q - x.q) * x.u } else distintos += (y?.i ?? 0) - (x?.i ?? 0) }
  return iguales < 3 ? null : { precio, cantidad, distintos, total: precio + cantidad + distintos }
}
const TAM = /(\d+(?:[.,]\d+)?)\s*(kg|grs?|g|ml|cc|lts?|l)\b\.?/i
const tamanio = (t?: string | null) => { const m = t?.match(TAM); if (!m) return null; const n = Number(m[1].replace(',', '.')), u = m[2].toLowerCase(); return { n: /^(kg|l)/.test(u) ? n * 1000 : n, u: /^(l|ml|cc)/.test(u) ? 'ml' : 'g', resto: t!.replace(TAM, '').replace(/\s+/g, ' ').trim().toLowerCase() } }
/** El mismo producto, con menos adentro. Exige que el resto del nombre sea idéntico, para no comparar marcas distintas. */
export function achicados(p: C.Panel) {
  return Object.values(C.juntar(p.precios.filter(x => !x.unidad), x => x.producto)).flatMap(xs => {
    const u = xs.at(-1)!, h = tamanio(u.texto); if (!h) return []
    const a = xs.map(x => ({ x, t: tamanio(x.texto) })).filter(q => q.t && q.t.u === h.u && q.t.resto === h.resto && q.t.n > h.n && q.t.n < h.n * 1.6 && q.x.fecha < u.fecha).at(-1); if (!a) return []
    return [{ nombre: u.producto, menos: a.t!.n - h.n, unidad: h.u, sube: pct(C.unitario(u) / h.n, C.unitario(a.x) / a.t!.n), precio: pct(C.unitario(u), C.unitario(a.x)) }]
  })
}
/** Productos de almacén o limpieza que suben más rápido que la inflación. */
export function suben(p: C.Panel) {
  const ipc = Number(Object.entries(p.ipc).sort().at(-1)?.[1] ?? 3)
  return Object.values(C.juntar(p.precios.filter(x => ['Almacén', 'Limpieza', 'Perfumería'].includes(x.rubro)), x => x.producto)).flatMap(xs => {
    const u = xs.at(-1)!, s = xs.filter(x => (x.unidad ?? '') === (u.unidad ?? '') && diasEntre(x.fecha, u.fecha) <= 200), d = diasEntre(s[0].fecha, u.fecha)
    if (new Set(s.map(x => x.fecha)).size < 3 || d < 45 || diasEntre(u.fecha, p.hoy) > 60) return []
    const porMes = ((C.unitario(u) / C.unitario(s[0])) ** (30.4 / d) - 1) * 100
    return porMes >= Math.max(3, ipc * 1.5) ? [{ nombre: u.producto, porMes }] : []
  }).sort((a, b) => b.porMes - a.porMes)
}
/** La última compra con ticket, para compararla con el súper online. Solo si varios productos ya están elegidos ahí. */
export function paraComparar(p: C.Panel) {
  const c = p.compras.filter(x => !/carrefour/i.test(x.negocio ?? '') && diasEntre(x.fecha, p.hoy) <= 30).at(-1); if (!c) return null
  const xs = p.precios.filter(x => x.compra === c.id && x.sku && !x.unidad); return xs.length < 5 ? null : { compra: c, items: xs }
}
/** La plata que falta para lo que queda del mes; si ya está todo pago, la del mes que viene. */
export function loQueHaceFalta(p: C.Panel, cs: C.Con[]) {
  for (const mes of [p.hoy.slice(0, 7), sumarMes(p.hoy.slice(0, 7), 1)]) {
    const xs = p.pagos.filter(x => x.estado === 'pendiente' && (x.vence.startsWith(mes) || (mes === p.hoy.slice(0, 7) && x.vence < p.hoy))); if (!xs.length) continue
    const de = xs.map(x => { const c = cs.find(q => q.id === x.concepto)!; return { x, c, n: Number(x.importe) || (c && C.estimar(p, c, mes)) || 0 } }).filter(q => q.c)
    const corte = `${mes}-10`, antes = suma(de.filter(q => q.x.vence <= corte).map(q => q.n)), despues = suma(de.filter(q => q.x.vence > corte).map(q => q.n))
    if (antes + despues > 0) return { mes, antes, despues, faltan: de.filter(q => !q.n).map(q => q.c), estima: de.some(q => q.n && !q.x.firme) }
  }
  return null
}

export function frases(p0: C.Panel, cs: C.Con[], mes: string, personas: number): Frase[] {
  const r: Frase[] = [], di = (id: string, tema: Frase['tema'], peso: number, texto: string | null | false | undefined, sobre?: string) => { if (texto) r.push({ id, tema, peso, texto, sobre }) }
  const p = { ...p0, pagos: p0.pagos.filter(x => x.periodo.slice(0, 7) <= mes) } // el mes elegido y los anteriores
  const hoyMes = p.hoy.slice(0, 7), actual = mes === hoyMes, cerrado = mes < hoyMes, ant = sumarMes(mes, -1), m = C.movimientos(p0, cs), este = C.delMes(m, mes), t = C.total(este), tAnt = C.total(C.delMes(m, ant))
  const con = (id?: string) => cs.find(c => c.id === id), au = C.aumentos(p, cs).filter(x => x.ultimo.mes === mes), dias = diasDelMes(mes)
  const cuotas = (c: C.Con) => c.ultima_cuota ? c.ultima_cuota.slice(0, 7) : null, minus = (c?: C.Con) => c ? decir(c).t : ''

  // El mes en una línea, y por qué
  C.resumen(p0, cs, mes).forEach((x, i) => { const c = cs.find(q => x.startsWith(decir(q).T + ' ') || x.startsWith(q.nombre)); di('mes:' + i, 'pagos', i ? 70 - i : cerrado && tAnt ? 93 : 55, x, i ? c?.id : undefined) })
  // 1. El culpable del mes
  if (cerrado && t && tAnt && Math.abs(pct(t, tAnt)) >= 1) {
    const q = C.porQue(m, mes, ant), g = Object.entries(C.juntar(q, x => x.nombre)).map(([k, xs]) => ({ k, n: suma(xs.map(x => x.monto)), nuevo: xs[0].tipo === 'nuevo' })).sort((a, b) => b.n - a.n)[0], d = t - tAnt
    if (d > 0 && g.n >= d * .4) {
      const c = cs.find(x => x.nombre === g.k), sin = d - g.n, nom = c ? decir(c) : { t: g.k === 'Comida y compras' ? 'el súper' : `«${g.k}»`, s: (a: string) => a }
      di('culpable', 'pagos', 90, `${g.nuevo ? `Sin ${nom.t}` : `Si ${nom.t} ${nom.s('hubiera', 'hubieran')} costado lo mismo que en ${mm(ant)}`}, habrían gastado ${Math.abs(sin) < tAnt * .01 ? `casi lo mismo que en ${mm(ant)}` : `${pesos(Math.abs(sin))} ${sin > 0 ? 'más' : 'menos'} que en ${mm(ant)}`}.`, c?.id)
    }
  }
  // 2. Lo que cuesta un aumento en un año
  const anual = au.flatMap(x => { const c = con(x.id)!, d = x.antes ? x.ultimo.importe - x.antes.importe : 0, fin = cuotas(c); return x.antes && c.mensual && c.tipo !== 'factura' && d > x.antes.importe * .01 && !(fin && fin < sumarMes(mes, 11)) ? [{ c, d }] : [] }).sort((a, b) => b.d - a.d)[0]
  if (anual) di('anual', 'pagos', 60, `${decir(anual.c).T} ${decir(anual.c).s('subió', 'subieron')} ${pesos(anual.d)}: son ${pesos(anual.d * 12)} más por año.`, anual.c.id)
  for (const x of au) {
    const c = con(x.id)!, N = decir(c), de = (k: string) => x.puntos.find(q => q.mes === k)
    // 3. ¿Es una suba normal?
    const a = de(sumarMes(mes, -12)), b = de(sumarMes(mes, -13))
    if (c.tipo === 'factura' && a && b && x.antes?.mes === ant && x.cambio! >= 5) { const v = pct(a.importe, b.importe), dif = x.cambio! - v
      di('normal:' + x.id, 'pagos', 58, `${N.T} ${N.s('subió', 'subieron')} ${pctTxt(x.cambio!)}. ${v >= 1 ? `El año pasado, para la misma época, había subido ${pctTxt(v)}: ${Math.abs(dif) <= 10 ? 'es lo habitual' : dif > 0 ? 'esta vez es más de lo habitual' : 'esta vez es menos'}` : 'El año pasado, para la misma época, no había subido'}.`, x.id) }
    // 5. ¿Subió, o la factura trajo más días?
    const u = x.ultimo, w = x.antes
    if (u.dias && w?.dias && Math.abs(u.dias - w.dias) >= 2) { const pd = pct(u.importe / u.dias, w.importe / w.dias), tot = x.cambio!
      if (Math.abs(tot) >= 3) di('dias:' + x.id, 'pagos', 57, `La factura de ${c.nombre.toLowerCase()} vino ${pctTxt(tot)} más ${tot > 0 ? 'cara' : 'barata'}, pero cubre ${u.dias} días en lugar de ${w.dias}. Por día, ${Math.abs(pd) < 3 ? 'salió casi igual' : `${pd > 0 ? 'subió' : 'bajó'} ${pctTxt(pd)}`}.`, x.id) }
    // 6. Lo que cuesta un día de frío o de calor
    if (c.tipo === 'factura' && u.consumo) for (const frio of c.id === 'gas' ? [true] : c.id === 'luz' ? [false] : []) { const k = porGrado(p, x.puntos, frio)
      if (k) di('grado:' + x.id, 'pagos', 35, `Un día de mucho ${frio ? 'frío (8° de promedio)' : 'calor (30° de promedio)'} suma unos ${pesos(k * (frio ? 10 : 6) * u.importe / u.consumo)} de ${c.nombre.toLowerCase()}.`, x.id) }
    // 9. Cuánto pesa de verdad cada cuota
    if (c.tipo === 'debito' || c.tipo === 'aprobacion' || cuotas(c)) for (const n of [12, 6, 3] as const) { const q = x.acumulado[n]; if (!q || q.oficial == null) continue
      if (Math.abs(q.nominal - q.oficial) >= 2) di('peso:' + x.id, 'pagos', 45, `${N.T} ${Math.abs(q.nominal) < 1 ? 'no cambió' : `${q.nominal > 0 ? N.s('subió', 'subieron') : N.s('bajó', 'bajaron')} ${pctTxt(q.nominal)}`} en ${enTiempo(n)} y la inflación fue ${pctTxt(q.oficial)}: hoy pesa ${q.nominal < q.oficial ? 'menos' : 'más'} que antes.`, x.id); break }
    // 13. ¿Están usando más que el año pasado?
    if (u.consumo && a?.consumo) { const k = pct(u.consumo / (u.dias ?? 30), a.consumo / (a.dias ?? 30)); di('uso:' + x.id, 'pagos', 56, Math.abs(k) < 3 ? `Usaron casi lo mismo de ${c.nombre.toLowerCase()} que en ${mm(mes)} del año pasado.` : `Usaron ${pctTxt(k)} ${k > 0 ? 'más' : 'menos'} ${c.nombre.toLowerCase()} que en ${mm(mes)} del año pasado.`, x.id) }
    // 23. Impuestos y cargos fijos de la factura
    const i = p.pagos.find(q => q.concepto === x.id && q.periodo.startsWith(mes)); if (i?.impuestos && i.importe) di('impuestos:' + x.id, 'pagos', 34, `De cada $100 de ${c.nombre.toLowerCase()}, $${Math.round(i.impuestos / i.importe * 100)} son impuestos y cargos fijos.`, x.id)
  }
  // 10. Quién le ganó a la inflación
  for (const n of [12, 6, 3] as const) {
    const q = au.flatMap(x => { const a = x.acumulado[n]; return a && a.oficial != null && a.hasta === x.ultimo.mes ? [{ x, a, extra: x.ultimo.importe - x.puntos.find(y => y.mes === sumarMes(x.ultimo.mes, -n))!.importe * (1 + a.oficial / 100) }] : [] }); if (q.length < 3) continue
    const g = q.filter(y => y.a.nominal > y.a.oficial! + 1)
    di('ganaron', 'pagos', 65, g.length ? `De ${q.length} pagos, ${g.length} ${g.length === 1 ? 'subió' : 'subieron'} más que la inflación en ${enTiempo(n)}: ${lista(g.map(y => minus(con(y.x.id))))}. ${g.length === 1 ? 'Eso cuesta' : 'Entre todos cuestan'} ${pesos(suma(g.map(y => y.extra)))} extra por mes.` : `Ningún pago subió más que la inflación en ${enTiempo(n)}.`); break
  }
  // 11. Cuánta plata hace falta y para cuándo
  const f = actual ? loQueHaceFalta(p0, cs) : null
  if (f) di('hacefalta', 'viene', 100, (f.antes && f.despues ? `Hasta el 10 de ${mm(f.mes)} hay que tener ${pesos(f.antes)}. Después, ${pesos(f.despues)} más.` : f.antes ? `Hasta el 10 de ${mm(f.mes)} hay que tener ${pesos(f.antes)}.` : `De acá a fin de ${mm(f.mes)} faltan pagar ${pesos(f.despues)}.`) + (f.faltan.length ? ` Sin contar ${lista(f.faltan.map(minus))}.` : ''))
  // 12 y 25. Lo que cuesta la casa por día, y lo que ya está comprometido
  if (cerrado && este.length >= 3) {
    di('pordia', 'pagos', 40, `La casa costó ${pesos(t / dias)} por día${personas > 1 ? `: ${pesos(t / dias / personas)} por persona` : ''}.`)
    const fijos = este.filter(x => { const c = con(x.concepto); return c?.mensual && c.tipo !== 'factura' }), n = Math.round(C.total(fijos) / t * 100)
    if (n > 0 && n < 100) di('comprometido', 'pagos', 42, `De cada $100, $${n} ya están comprometidos: ${lista([...new Set(fijos.map(x => minus(con(x.concepto))))])}.`)
  }
  // 14. Las subas que no se notan
  const seis = [...Array(7)].map((_, i) => sumarMes(cerrado ? mes : ant, i - 6)), lentas: { T: string; s: (a: string, b: string) => string; v: number[]; id?: string }[] = [
    { T: 'El súper', s: a => a, v: seis.map(k => C.total(C.delMes(m, k).filter(x => x.categoria === 'comida'))) }, ...au.filter(x => con(x.id)!.tipo !== 'factura').map(x => ({ ...decir(con(x.id)!), v: seis.map(k => x.puntos.find(q => q.mes === k)?.importe ?? 0), id: x.id }))]
  for (const x of lentas) if (x.v.every(Boolean) && pct(x.v[6], x.v[0]) >= 15) { const s = x.v.slice(1).map((n, i) => pct(n, x.v[i])); if (s.every(n => n >= -1 && n < 8)) di('lenta:' + (x.id ?? 'super'), x.id ? 'pagos' : 'super', 50, `${x.T} ${x.s('sube', 'suben')} de a poquito y casi no se nota: en 6 meses fue ${pctTxt(pct(x.v[6], x.v[0]))}.`, x.id) }
  // 15. ¿Sirvió el cambio?
  for (const a of p.anotaciones ?? []) { const c = con(a.concepto); if (!c) continue
    const s = C.serie(p, c.id).filter(x => x.consumo), k = a.fecha.slice(0, 7), des = s.filter(x => x.mes > k).slice(0, 6); if (des.length < 3 || des.length > 5 && s.at(-1)!.mes > sumarMes(k, 9)) continue
    const viejo = des.map(x => s.find(y => y.mes === sumarMes(x.mes, -12))), anio = viejo.every(Boolean), an = anio ? viejo as C.Punto[] : s.filter(x => x.mes < k).slice(-3); if (an.length < 3) continue
    const q = pct(suma(des.map(x => x.consumo!)) / des.length, suma(an.map(x => x.consumo!)) / an.length)
    di('cambio:' + a.id, 'pagos', 62, `Desde «${a.texto}», ${Math.abs(q) < 3 ? `usan casi lo mismo de ${c.nombre.toLowerCase()}` : `usan ${pctTxt(q)} ${q < 0 ? 'menos' : 'más'} de ${c.nombre.toLowerCase()}`} que ${anio ? 'un año antes' : 'en los meses anteriores. También puede influir el clima'}.`, c.id) }
  // 17 y 18. Los autos y las cuotas
  const autos = este.filter(x => x.categoria === 'autos' || x.categoria === 'patentes'); if (cerrado && autos.length > 1 && C.total(autos) < t) di('autos', 'pagos', 38, `Los autos costaron ${pesos(C.total(autos))}: ${Math.round(C.total(autos) / t * 100)} % de todos los gastos.`)
  if (actual) for (const c of cs) { const fin = cuotas(c); if (!fin || fin < hoyMes) continue
    const prox = p0.pagos.filter(x => x.concepto === c.id && x.estado === 'pendiente').map(x => x.periodo.slice(0, 7)).sort()[0] ?? hoyMes, n = (+fin.slice(0, 4) - +prox.slice(0, 4)) * 12 + +fin.slice(5) - +prox.slice(5) + 1
    if (n > 0) di('cuotas:' + c.id, 'viene', n <= 3 ? 70 : 44, `${n === 1 ? 'Falta una sola cuota' : `Faltan ${n} cuotas`} para terminar de pagar ${decir(c).t.replace(/^la cuota (de la|del) /, (_, x) => x === 'del' ? 'el ' : 'la ')}: termina en ${mm(fin)} de ${fin.slice(0, 4)}.`, c.id) }
  // 22. Lo que viene distinto
  if (actual) { const q = sumarMes(hoyMes, 1), hay = (k: string) => p0.pagos.some(x => x.concepto === 'patentes' && x.periodo.startsWith(k)), pat = p0.pagos.filter(x => x.concepto === 'patentes' && x.estado === 'pendiente' && x.periodo.startsWith(q)), imp = suma(pat.map(x => Number(x.importe ?? 0)))
    if (pat.length && !hay(hoyMes)) di('distinto', 'viene', 75, `En ${mm(q)} se suman las patentes${imp ? `: ${pesos(imp)} más` : ''}.`, 'patentes')
    for (const c of cs) if (cuotas(c) === hoyMes) { const n = C.serie(p, c.id).at(-1)?.importe; di('termina:' + c.id, 'viene', 76, `Desde ${mm(q)} ya no se paga ${minus(c)}${n ? `: ${pesos(n)} menos por mes` : ''}.`, c.id) } }
  // 21. El mes más caro del año
  const cerrados = [...Array(12)].map((_, i) => sumarMes(hoyMes, i - 12)), porMes = cerrados.map(k => ({ k, xs: C.delMes(m, k) })).filter(x => x.xs.length)
  if (porMes.length === 12) { const tot = porMes.map(x => C.total(x.xs)), i = tot.indexOf(Math.max(...tot)), media = (suma(tot) - tot[i]) / 11, k = porMes[i].k
    if (pct(tot[i], media) >= 10) { const de = (xs: C.Mov[]) => new Map(C.ranking(xs, x => x.concepto ? minus(con(x.concepto)) : x.categoria === 'comida' ? 'el súper' : 'otros gastos', x => x.importe)), otros = de(porMes.filter((_, j) => j !== i).flatMap(x => x.xs)), c = [...de(porMes[i].xs)].map(([n, v]) => [n, v - (otros.get(n) ?? 0) / 11] as const).sort((a, b) => b[1] - a[1])[0]
      di('mascaro', 'viene', 36, `El mes más caro fue ${mm(k)}: gastaron ${pctTxt(pct(tot[i], media))} más que en los otros. Lo que más pesó: ${c[0]}.`) } }
  // 24. Recargos por pagar tarde
  const rec = p0.pagos.filter(x => Number(x.recargo) > 0).sort((a, b) => a.periodo.localeCompare(b.periodo)), anioRec = rec.filter(x => x.periodo.startsWith(hoyMes.slice(0, 4)))
  if (rec.length) { const u = rec.at(-1)!.periodo.slice(0, 7), n = (+hoyMes.slice(0, 4) - +u.slice(0, 4)) * 12 + +hoyMes.slice(5) - +u.slice(5); if (anioRec.length || n < 12) di('recargos', 'pagos', 33, `${anioRec.length ? `Este año pagaron ${pesos(suma(anioRec.map(x => Number(x.recargo))))} de recargos por pagar tarde.` : ''}${n > 1 ? ` Hace ${n} meses que no pagan ninguno.` : ''}`.trim()) }

  // ---- Súper ----
  const compras = p0.compras.filter(x => x.fecha.startsWith(mes)), conT = compras.filter(x => x.total), tot = conT.map(x => Number(x.total))
  const q = cerrado ? porQueSuper(p0, mes) : null // 4. Por qué subió el súper
  if (q && Math.abs(q.total) > 1) { const partes = ([[q.precio, 'por precios'], [q.cantidad, 'por la cantidad'], [q.distintos, 'por llevar otros productos']] as const).filter(x => Math.abs(x[0]) >= Math.abs(q.total) * .05).sort((a, b) => Math.abs(b[0]) - Math.abs(a[0]))
    di('porquesuper', 'super', 68, `En el súper gastaron ${pesos(Math.abs(q.total))} ${q.total > 0 ? 'más' : 'menos'}: ${lista(partes.map(([n, x]) => `${pesos(Math.abs(n))} ${n > 0 ? 'más' : 'menos'} ${x}`))}.`) }
  const ach = achicados(p0).filter(x => x.sube > 1).sort((a, b) => b.sube - a.sube)[0] // 8. Envases más chicos
  if (ach && actual) di('envase', 'super', 48, `${ach.nombre} ahora trae ${Math.round(ach.menos)} ${ach.unidad} menos${Math.abs(ach.precio) < 2 ? ' y cuesta lo mismo' : ''}: en realidad subió ${pctTxt(ach.sube)}.`)
  if (tot.length >= 4) { const max = Math.max(...tot), ch = tot.filter(x => x < max * .4), s = suma(ch) // 16. Las compras chicas
    if (ch.length >= 3 && s > max) di('chicas', 'super', 52, `Las ${ch.length} compras chicas sumaron ${pesos(s)}: más que la compra más grande.`) }
  const sub = actual ? suben(p0)[0] : null // 19. Lo que conviene comprar de más
  if (sub) di('demas', 'super', 46, `${sub.nombre} viene subiendo ${pctTxt(sub.porMes)} por mes${Object.keys(p0.ipc).length ? ', más que la inflación' : ''}. Conviene llevar dos.`)
  const ult = conT.at(-1), previas = p0.compras.filter(x => x.total && ult && x.fecha < ult.fecha).slice(-12).map(x => Number(x.total)) // 26. El gasto raro
  if (ult && previas.length >= 8 && Number(ult.total) >= mediana(previas) * 1.8) di('raro', 'super', 66, `La compra del ${fechaTxt(ult.fecha)} (${pesos(ult.total)}) fue ${(v => v >= 1.8 && v < 2.3 ? 'el doble' : `${v.toFixed(1).replace('.', ',')} veces`)(Number(ult.total) / mediana(previas))} de lo habitual.`)
  if (cerrado && conT.length >= 3 && conT.length === compras.length) di('comidadia', 'super', 41, `La comida y las compras costaron ${pesos(suma(tot) / dias)} por día${personas > 1 ? ` para los ${personas}` : ''}.`) // 27
  const olvido = Object.entries(C.juntar(p0.precios.filter(x => diasEntre(x.fecha, p.hoy) <= 120), x => x.producto)).map(([k, xs]) => ({ k, n: xs.slice(-10).length, f: xs.slice(-10).filter(x => x.fuera).length })).filter(x => x.n >= 5 && x.f / x.n >= .6).sort((a, b) => b.f - a.f)[0] // 28
  if (olvido && actual) di('olvido', 'super', 43, `${olvido.k}: ${olvido.f} de las últimas ${olvido.n} veces no estaba en la lista. Conviene anotarlo siempre.`)

  // ---- Agua ---- 7. ¿La cisterna dura menos con calor?
  const cargas = p0.pedidos.map(x => x.cargada.slice(0, 10)).sort(), tramos = cargas.slice(1).flatMap((c, i) => { const d = diasEntre(cargas[i], c), g = [...Array(Math.max(0, d))].map((_, j) => p.clima[C.sumarDias(cargas[i], j)]).filter(x => x != null).map(Number); return d > 0 && g.length >= d * .7 ? [{ d, g: suma(g) / g.length }] : [] }).sort((a, b) => a.g - b.g)
  if (tramos.length >= 5) { const k = tramos.length >> 1, media = (x: typeof tramos, c: 'd' | 'g') => suma(x.map(y => y[c])) / x.length, fr = tramos.slice(0, k), ca = tramos.slice(-k), a = Math.round(media(ca, 'd')), b = Math.round(media(fr, 'd'))
    if (media(ca, 'g') - media(fr, 'g') >= 4 && b > a) di('cisterna', 'agua', 47, `Con calor la cisterna dura unos ${a} días; con fresco, ${b}.`) }

  // 29. Buenas noticias: solo si algo mejoró de verdad
  const buenas = au.flatMap(x => { const c = con(x.id)!, N = decir(c), a = x.puntos.find(y => y.mes === sumarMes(mes, -12)), u = x.ultimo
    if (a && u.importe < a.importe * .95) return [{ v: a.importe - u.importe, t: `${N.T} ${N.s('costó', 'costaron')} ${pesos(a.importe - u.importe)} menos que en ${mm(mes)} del año pasado.`, id: c.id }]
    const w = x.antes; if (c.tipo === 'factura' && w?.mes === ant && u.importe < w.importe * .9) return [{ v: w.importe - u.importe, t: `${N.T} ${N.s('costó', 'costaron')} ${pesos(w.importe - u.importe)} menos que en ${mm(ant)}.`, id: c.id }]
    return [] }).sort((a, b) => b.v - a.v)[0]
  if (buenas) di('buena', 'pagos', 85, `Buena noticia: ${buenas.t[0].toLowerCase()}${buenas.t.slice(1)}`, buenas.id)
  // 30. El año en una frase
  if (mes.endsWith('-12') || (mes.endsWith('-01') && actual)) { const y = mes.endsWith('-12') ? mes.slice(0, 4) : ant.slice(0, 4), ms = [...Array(12)].map((_, i) => `${y}-${String(i + 1).padStart(2, '0')}`).map(k => ({ k, n: C.total(C.delMes(m, k)) })).filter(x => x.n && x.k < hoyMes)
    if (ms.length >= 6) { const s = C.aumentos({ ...p0, pagos: p0.pagos.filter(x => x.periodo.startsWith(y)) }, cs).filter(x => x.puntos.length >= 6).map(x => ({ x, v: pct(x.ultimo.importe, x.puntos[0].importe) })).sort((a, b) => b.v - a.v)[0], bajo = [...ms].sort((a, b) => a.n - b.n)[0]
      di('anio', 'pagos', 95, `En ${y} gastaron ${pesos(suma(ms.map(x => x.n)))}.${s && s.v >= 1 ? ` Lo que más subió: ${minus(con(s.x.id))}, ${pctTxt(s.v)}.` : ''} El mes más barato fue ${mm(bajo.k)}.`) } }
  return r.sort((a, b) => b.peso - a.peso)
}
/** Las tres que van arriba: las que más importan, sin repetir el mismo gasto ni dejar afuera una buena noticia. */
export function principales(fs: Frase[]): Frase[] {
  const r: Frase[] = [], usados = new Set<string>()
  for (const f of fs) { if (r.length === 3 || f.peso < 50) break; if (f.sobre && usados.has(f.sobre)) continue; r.push(f); if (f.sobre) usados.add(f.sobre) }
  return r
}
