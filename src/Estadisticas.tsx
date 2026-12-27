import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { guardar, leer, supa } from './api'
import { frases, paraComparar, principales, type Frase } from './frases'
import { Boton, useCasa } from './casa'
import * as C from './calculos'
import { leerCsv } from './csv'
import { Historial } from './Historial'
import { bajarCsv, diasEntre, diaTxt, fechaTxt, leerImporte, mesTxt, pesos } from './util'

const { CATEGORIAS, sumarMes, suma, pctTxt } = C
const mesAnio = (m: string) => `${mesTxt(m + '-01')} de ${m.slice(0, 4)}`
const Dato = ({ n, t, toca }: { n: ReactNode; t: ReactNode; toca?: () => void }) => toca ? <button className="dato" onClick={toca}><strong>{n}</strong><span>{t}</span></button> : <div><strong>{n}</strong><span>{t}</span></div>
const Barras = ({ xs, f = pesos, toca }: { xs: [string, number][]; f?: (n: number) => string; toca?: (k: string) => void }) => { const max = Math.max(...xs.map(x => x[1]), 1)
  return <ul className="barras">{xs.map(([k, n]) => <li key={k}>{toca ? <button className="enlace" onClick={() => toca(k)}>{k}</button> : <span>{k}</span>}<span>{f(n)}</span><i style={{ width: `${Math.max(1, n / max * 100)}%` }} /></li>)}</ul> }
const Frases = ({ xs }: { xs: Frase[] }) => xs.length > 0 && <><ul className="lista">{xs.slice(0, 4).map(f => <li key={f.id}>{f.texto}</li>)}</ul>
  {xs.length > 4 && <details><summary>Más datos</summary><ul className="lista">{xs.slice(4).map(f => <li key={f.id}>{f.texto}</li>)}</ul></details>}</>
const Sec = ({ t, children, id }: { t: string; children: ReactNode; id?: string }) => <details className="tarjeta" id={id}><summary>{t}</summary>{children}</details>

/** Una columna por mes. Se toca una para ver su valor; la tabla de abajo tiene todos. */
function Columnas({ ps, hoy }: { ps: C.Punto[]; hoy: C.Punto | undefined }) {
  const xs = ps.slice(-12), [i, setI] = useState(xs.length - 1), max = Math.max(...xs.map(x => x.importe)), x = xs[Math.min(i, xs.length - 1)]
  if (!x) return null
  return <div className="columnas"><p aria-live="polite"><strong>{pesos(x.importe)}</strong> en {mesAnio(x.mes)}{x.consumo && ` · ${Math.round(x.consumo)} ${x.unidad ?? ''}`}</p>
    <div>{xs.map((p, j) => <button key={p.mes} aria-label={`${mesAnio(p.mes)}: ${pesos(p.importe)}`} aria-pressed={p === x} onClick={() => setI(j)} onMouseEnter={() => setI(j)}><i style={{ height: `${Math.max(2, p.importe / max * 100)}%` }} /></button>)}</div>
    <small><span>{mesTxt(xs[0].mes + '-01')}</span><span>{hoy && mesTxt(hoy.mes + '-01')}</span></small></div>
}

function Registros({ m, titulo }: { m: C.Mov[]; titulo: string }) {
  const { nombre, hoja, e } = useCasa(); const [f, setF] = useState({ cat: '', per: '', neg: '', desde: '', hasta: '' })
  const xs = m.filter(x => (!f.cat || x.categoria === f.cat) && (!f.per || x.persona === f.per) && (!f.neg || x.negocio === f.neg) && (!f.desde || x.fecha >= f.desde) && (!f.hasta || x.fecha <= f.hasta))
  const op = (k: keyof typeof f, t: string, vs: [string, string][]) => vs.length > 1 && <label>{t}<select value={f[k]} onChange={ev => setF({ ...f, [k]: ev.target.value })}><option value="">Todos</option>{vs.map(([v, n]) => <option key={v} value={v}>{n}</option>)}</select></label>
  const unicos = (g: (x: C.Mov) => string | null | undefined) => [...new Set(m.map(g).filter((x): x is string => !!x))]
  return <><h2>{titulo}</h2><p><strong>{pesos(C.total(xs))}</strong> en {xs.length} {xs.length === 1 ? 'gasto' : 'gastos'}</p>
    <details><summary>Filtrar o descargar</summary>{op('cat', 'Categoría', unicos(x => x.categoria).map(k => [k, CATEGORIAS[k]]))}{op('per', 'Persona', unicos(x => x.persona).map(k => [k, nombre(k)]))}{op('neg', 'Negocio', unicos(x => x.negocio).map(k => [k, k]))}
      <label>Desde<input type="date" value={f.desde} onChange={ev => setF({ ...f, desde: ev.target.value })} /></label><label>Hasta<input type="date" value={f.hasta} onChange={ev => setF({ ...f, hasta: ev.target.value })} /></label>
      <Boton onClick={() => bajarCsv(`gastos-${e.hoy}`, xs.map(x => ({ Fecha: x.fecha, Nombre: x.nombre, Categoría: CATEGORIAS[x.categoria], Importe: x.importe, Consumo: x.consumo ?? '', Persona: x.persona ? nombre(x.persona) : '' })))}>Descargar planilla (CSV)</Boton></details>
    <ul className="lista">{xs.slice(0, 200).map((x, i) => <li key={i}><span>{x.nombre} · {pesos(x.importe)}</span><small>{fechaTxt(x.fecha)}{x.persona && ` · ${nombre(x.persona)}`}</small></li>)}</ul>
    <Boton tipo="texto" onClick={() => hoja(null)}>Volver</Boton></>
}
/** "Cambiamos las lámparas": se anota una vez y después la app cuenta si se notó. */
function CambiosEnCasa({ p }: { p: C.Panel }) {
  const { e, hacer } = useCasa(); const facturas = e.conceptos.filter(c => c.tipo === 'factura'); if (!facturas.length) return null
  return <details><summary>Anotar un cambio en casa</summary><p className="ayuda">Por ejemplo, «cambiamos las lámparas». En unos meses te cuenta si sirvió.</p>
    <form onSubmit={async ev => { ev.preventDefault(); const f = ev.currentTarget; if ((await hacer('anotar_cambio', Object.fromEntries(new FormData(f)))).ok) f.reset() }}>
      <label>Qué cambiaron<input name="texto" required maxLength={60} autoComplete="off" /></label><label>Dónde se tiene que notar<select name="concepto">{facturas.map(c => <option key={c.id} value={c.id}>{c.nombre}</option>)}</select></label>
      <label>Desde<input name="fecha" type="date" max={e.hoy} defaultValue={e.hoy} /></label><button className="boton">Guardar</button></form>
    {!!p.anotaciones?.length && <ul className="lista">{p.anotaciones.map(a => <li key={a.id}><span>{a.texto}</span><small>{fechaTxt(a.fecha)}</small><Boton tipo="texto" onClick={() => hacer('quitar_cambio', { id: a.id })}>Quitar</Boton></li>)}</ul>}</details>
}
const ENVIO = 3990
/** La última compra, al precio de hoy en el súper online. Se consulta solo al tocar. */
function Online({ x }: { x: NonNullable<ReturnType<typeof paraComparar>> }) {
  const [r, setR] = useState<string | null>(null), [va, setVa] = useState(false)
  const ver = async () => { setVa(true)
    const { data, error } = await supa.functions.invoke('super', { body: { productos: x.items.map(i => ({ nombre: i.producto, sku: i.sku })) } }), d = data as Record<string, { sku: string; precio: number }[]> | null
    const hay = error || !d ? [] : x.items.flatMap(i => { const o = d[i.producto]?.find(q => q.sku === i.sku); return o ? [{ ahi: Number(i.importe), alla: o.precio * Number(i.cantidad) }] : [] })
    if (hay.length < 5) setR('No se pudo comparar ahora.')
    else { const ahi = suma(hay.map(q => q.ahi)), alla = suma(hay.map(q => q.alla)) + ENVIO, dif = Math.abs(alla - ahi)
      setR(`${hay.length} productos de la compra del ${fechaTxt(x.compra.fecha)} costaron ${pesos(ahi)}. En Carrefour online serían ${pesos(alla)}, con unos ${pesos(ENVIO)} de envío: ${dif < ahi * .02 ? 'casi igual' : `${pesos(dif)} ${alla > ahi ? 'más' : 'menos'}`}.`) }
    setVa(false) }
  return r ? <p>{r}</p> : <Boton onClick={ver}>{va ? 'Comparando…' : 'Comparar la última compra con Carrefour online'}</Boton>
}
export function AgregarGasto() {
  const { e, hacer, hoja, avisar } = useCasa(); const [n, setN] = useState(''); const [m, setM] = useState(''); const [c, setC] = useState('otros'); const [f, setF] = useState(e.hoy)
  return <form onSubmit={ev => { ev.preventDefault(); const i = leerImporte(m); if (!i) { avisar('No entendí el importe. Escribilo así: 32500'); return } hoja(null); void hacer('agregar_gasto', { nombre: n, importe: i, categoria: c, fecha: f }) }}><h2>Agregar gasto</h2>
    <label>En qué<input required maxLength={60} value={n} onChange={ev => setN(ev.target.value)} placeholder="Plomero" /></label><label>Cuánto<input required inputMode="decimal" value={m} onChange={ev => setM(ev.target.value)} /></label>
    <label>Categoría<select value={c} onChange={ev => setC(ev.target.value)}>{Object.entries(CATEGORIAS).map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></label><label>Fecha<input type="date" max={e.hoy} value={f} onChange={ev => setF(ev.target.value)} /></label>
    <button className="boton principal">Guardar</button><Boton tipo="texto" onClick={() => hoja(null)}>Volver</Boton></form>
}
export function Importar() {
  const { hacer, avisar } = useCasa()
  return <><p className="ayuda">Es opcional. La planilla (CSV) necesita las columnas fecha, nombre e importe. También puede tener categoria, consumo y unidad.</p><label className="boton">Elegir planilla<input className="oculto" type="file" accept=".csv,text/csv" onChange={async ev => {
    const f = ev.target.files?.[0]; ev.target.value = ''; if (!f) return; const r = leerCsv(await f.text()); if (!r?.filas.length) { avisar('No encontré las columnas fecha, nombre e importe'); return } await hacer('importar_gastos', { filas: r.filas })
  }} /></label></>
}

export function Estadisticas({ filtro }: { filtro: string }) {
  const { e, hoja, nombre, hacer } = useCasa(); const [p, setP] = useState<C.Panel | null>(() => leer('panel', null)); const [mes, setMes] = useState(e.hoy.slice(0, 7)); const [real, setReal] = useState(false)
  useEffect(() => { void supa.rpc('datos_panel').then(({ data }) => { if (data) { setP(data as C.Panel); guardar('panel', data) } }) }, [e])
  const listo = !!p
  useEffect(() => { if (filtro) setMas(true); const x = listo && filtro && document.getElementById('de-' + filtro) as HTMLDetailsElement | null; if (x) { x.open = true; x.scrollIntoView({ block: 'start' }) } }, [filtro, listo])
  const cs = [...e.conceptos, ...e.eliminados ?? []] as C.Con[], ve = !!e.yo.ve_importes
  const [mas, setMas] = useState(!!filtro)
  const d = useMemo(() => { if (!p) return null; const m = C.movimientos(p, cs); return { m, au: C.aumentos(p, cs), casa: C.inflacionPropia(p, cs), fr: frases(p, cs, mes, e.personas.length), por: C.porQue(m, mes, sumarMes(mes, -1)), viejas: C.conTarifasViejas(p, cs, mes), ah: C.ahorro(p, cs), prod: C.preciosPorProducto(p) } }, [p, cs, mes])
  if (!p || !d) return <p>Abriendo…</p>
  const hoyMes = e.hoy.slice(0, 7), ant = sumarMes(mes, -1), este = C.delMes(d.m, mes), t = C.total(este), tAnt = C.total(C.delMes(d.m, ant)), tAnio = C.total(C.delMes(d.m, sumarMes(mes, -12))), ver = (m: C.Mov[], titulo: string) => hoja(<Registros m={m} titulo={titulo} />)
  const meses = [...new Set([hoyMes, ...d.m.map(x => x.fecha.slice(0, 7))])].sort().reverse(), cat = C.ranking(este, x => x.categoria, x => x.importe)
  const lunes = new Date(Date.parse(e.hoy + 'T12:00:00Z') - ((new Date(e.hoy + 'T12:00:00Z').getUTCDay() + 6) % 7) * 864e5).toISOString().slice(0, 10), semana = d.m.filter(x => x.fecha >= lunes)
  const ordenar = d.au.filter(x => x.cambio != null).sort((a, b) => ((b.partes?.pctPrecio ?? b.cambio) ?? -1e9) - ((a.partes?.pctPrecio ?? a.cambio) ?? -1e9)), ultimoIpc = Object.keys(p.ipc).sort().at(-1) ?? ''
  const deHoy = (n: number, m: string) => { const f = m < ultimoIpc ? C.inflacion(p.ipc, m, ultimoIpc) : 0; return f == null ? n : n * (1 + f / 100) }
  const fijo = (x: C.Mov) => !!cs.find(c => c.id === x.concepto && c.mensual && c.tipo !== 'factura'), proy = [0, 1, 2, 3].map(n => ({ m: sumarMes(hoyMes, n), ...C.proyeccion(p, cs, sumarMes(hoyMes, n)) }))
  const compras = p.compras.filter(x => x.fecha.startsWith(mes)), conT = compras.filter(x => x.total), precMes = p.precios.filter(x => x.fecha.startsWith(mes)), fuera = precMes.filter(x => x.fuera)
  const veces = C.ranking(p.comprados.filter(x => diasEntre(x.fecha, e.hoy) <= 90), x => x.producto, () => 1), fechas = C.juntar(p.comprados, x => x.producto)
  const dejados = Object.entries(fechas).filter(([, x]) => new Set(x.map(y => y.fecha)).size >= 3).filter(([, x]) => { const f = [...new Set(x.map(y => y.fecha))].sort(); return diasEntre(f.at(-1)!, e.hoy) > 3 * diasEntre(f[0], f.at(-1)!) / (f.length - 1) }).map(x => x[0]), nuevos = Object.entries(fechas).filter(([, x]) => x.every(y => diasEntre(y.fecha, e.hoy) <= 30)).map(x => x[0]), viejos = p.comprados.some(x => diasEntre(x.fecha, e.hoy) > 45)
  const cargas = p.pedidos.map(x => x.cargada.slice(0, 10)), cada = cargas.length > 2 ? Math.round(diasEntre(cargas[0], cargas.at(-1)!) / (cargas.length - 1)) : null, demoras = p.pedidos.filter(x => x.pedida).map(x => (Date.parse(x.cargada) - Date.parse(x.pedida!)) / 36e5)
  const tareas = p.tareas.filter(x => x.mes === mes), auto = suma(tareas.filter(x => !x.persona).map(x => x.n)), tt = suma(tareas.map(x => x.n)), mama = e.conceptos.find(c => c.id === 'expensas')?.responsable, toques = (m: string) => p.toques.find(x => x.persona === mama && x.mes === m)?.n ?? 0
  const pagos = p.pagos.filter(x => x.estado === 'pagado' && x.pagado?.startsWith(mes) && !x.estimado && x.concepto !== 'camion'), antes = pagos.map(x => diasEntre(x.pagado!, x.vence)), dias = C.ranking(este, x => x.fecha, x => x.importe).slice(0, 5)
  const agua = este.filter(x => x.categoria === 'agua'), comidas = C.ranking(p.menu.filter(x => diasEntre(x.fecha, e.hoy) <= 60), x => x.comida, () => 1), costos = e.compras.comidas.map(c => ({ n: c.nombre, ...C.costoComida(p, c.ingredientes) })).filter(c => c.costo).sort((a, b) => a.costo - b.costo)
  const canastas = [1, 3, 6, 12].flatMap(n => { const c = C.canasta(p, n); return c ? [{ n, ...c }] : [] })
  const arriba = ve ? principales(d.fr) : [], resto = (k: Frase['tema']) => d.fr.filter(f => f.tema === k && !arriba.includes(f)), online = paraComparar(p)
  return <>
    <label>Mes<select value={mes} onChange={ev => setMes(ev.target.value)}>{meses.map(m => <option key={m} value={m}>{mesAnio(m)}</option>)}</select></label>
    {ve && <article className="tarjeta"><header><h2>Lo más importante</h2></header>
      <div className="datos"><Dato n={pesos(t)} t={mes === hoyMes ? 'en lo que va del mes' : `en ${mesTxt(mes + '-01')}`} toca={() => ver(este, `Gastos de ${mesAnio(mes)}`)} /></div>
      <Frases xs={arriba} /></article>}
    {!mas && <Boton onClick={() => setMas(true)}>Ver más</Boton>}

    {mas && <>
    {ve && d.m.length > 0 && <Sec t="Pagos" id="de-pagos"><Frases xs={resto('pagos')} />
      {tAnt > 0 && <div className="datos"><Dato n={pesos(tAnt)} t={`en todo ${mesTxt(ant + '-01')}`} toca={() => ver(C.delMes(d.m, ant), `Gastos de ${mesAnio(ant)}`)} />{tAnio > 0 && <Dato n={pesos(tAnio)} t="el mismo mes del año pasado" />}</div>}
      {tAnt > 0 && t > 0 && <details><summary>Por qué cambió el gasto</summary><p className="ayuda">Comparado con {mesTxt(ant + '-01')}</p>
        {<>{mes === hoyMes && <p className="ayuda">El mes no terminó: lo que falta pagar aparece como si no estuviera.</p>}
          <ul className="lista">{d.por.slice(0, 8).map((x, i) => <li key={i}><span>{x.texto}</span><strong>{x.monto > 0 ? '+' : '−'}{pesos(Math.abs(x.monto))}</strong></li>)}</ul>
          <p className="ayuda">{([['precio', 'por precios'], ['consumo', 'por consumo'], ['nuevo', 'por gastos nuevos'], ['no estuvo', 'por gastos que no se repitieron'], ['cantidad', 'por cantidad de veces'], ['compras', 'en compras']] as const).flatMap(([k, n]) => { const s = suma(d.por.filter(x => x.tipo === k).map(x => x.monto)); return Math.round(s) ? [`${s > 0 ? '+' : '−'}${pesos(Math.abs(s))} ${n}`] : [] }).join(' · ')}</p></>}</details>}
      {ordenar.length > 0 && <details id="aumentos"><summary>Qué aumentó</summary>{ultimoIpc && <p className="ayuda">Inflación oficial hasta {mesTxt(ultimoIpc + '-01')}</p>}
        {ordenar.map(x => <details key={x.id}><summary><span>{x.nombre}<small>{x.cambio == null ? 'Desde el mes que viene se puede comparar' : Math.abs(x.cambio) < 1 ? 'Sin cambios' : `${x.cambio > 0 ? 'Subió' : 'Bajó'} ${pctTxt(x.cambio)}`}</small></span></summary>
          <Columnas ps={real ? x.puntos.map(q => ({ ...q, importe: deHoy(q.importe, q.mes) })) : x.puntos} hoy={x.puntos.at(-1)} />
          {x.puntos.length > 1 && ultimoIpc && <label className="si"><input type="checkbox" checked={real} onChange={ev => setReal(ev.target.checked)} /> Ver en pesos de {mesTxt(ultimoIpc + '-01')}</label>}
          {x.partes && <p>La tarifa {x.partes.pctPrecio >= 0 ? 'subió' : 'bajó'} {pctTxt(x.partes.pctPrecio)} y usaron {pctTxt(x.partes.pctConsumo)} {x.partes.pctConsumo >= 0 ? 'más' : 'menos'}.</p>}
          {x.clima && <p>{x.clima}</p>}{x.forma && <p>{x.forma}</p>}{x.meses.length > 0 && <p>Suele aumentar en {x.meses.join(', ')}.</p>}
          {([3, 6, 12] as const).map(n => { const a = x.acumulado[n]; return a && <p key={n}>En {n} meses: {a.nominal >= 0 ? '+' : '−'}{pctTxt(a.nominal)}{a.oficial != null && `. La inflación fue ${pctTxt(a.oficial)}: ${a.nominal > a.oficial + 1 ? 'subió más' : a.nominal < a.oficial - 1 ? 'subió menos' : 'subió parecido'}`}{a.oficial != null && a.hasta < x.ultimo.mes && ` (hasta ${mesTxt(a.hasta + '-01')})`}.</p> })}
          {(() => { const c = cs.find(q => q.id === x.id)!, s = sumarMes(x.ultimo.mes, 1), n = C.estimar(p, c, s); return n && x.puntos.length > 2 && <p>Para {mesTxt(s + '-01')} se estima {pesos(n)}.</p> })()}
          <details><summary>Ver todos los importes</summary><ul className="lista">{x.puntos.map((q, i) => <li key={q.mes}><span>{mesAnio(q.mes)} · {pesos(q.importe)}</span>{i > 0 && <small>{q.importe === x.puntos[i - 1].importe ? 'Igual' : `${q.importe > x.puntos[i - 1].importe ? '+' : '−'}${pctTxt(C.pct(q.importe, x.puntos[i - 1].importe))}`}{q.consumo && ` · ${Math.round(q.consumo)} ${q.unidad ?? ''}`}</small>}</li>)}</ul></details></details>)}</details>}
      {(d.casa || d.viejas) && <details><summary>La inflación de esta casa</summary>{d.casa && <><div className="datos"><Dato n={`${d.casa.propia < 0 ? '−' : ''}${pctTxt(d.casa.propia)}`} t={`en casa, desde ${mesTxt(d.casa.desde + '-01')}`} />{d.casa.oficial != null && <Dato n={pctTxt(d.casa.oficial)} t={`la oficial, hasta ${mesTxt(d.casa.hasta + '-01')}`} />}</div>
        {d.casa.empujan[0].puntos > .5 && <p>Lo que más empuja: {d.casa.empujan.filter(x => x.puntos > .5).map(x => x.nombre.toLowerCase()).join(', ')}.</p>}<p className="ayuda">Compara los mismos gastos a los precios de antes y de ahora. No cuenta si usaron más o menos.</p></>}
        {d.viejas && <p>Lo de {mesTxt(mes + '-01')} costó {pesos(d.viejas.ahora)}. Con los precios de hace un año hubieran sido {pesos(d.viejas.viejo)}.</p>}</details>}
      {d.ah.length > 0 && <details><summary>Dónde conviene ahorrar</summary><p className="ayuda">Si bajaran cada uno un 10 %, por año serían:</p><Barras xs={d.ah.map(x => [x.nombre, x.anual])} /></details>}
      {cat.length > 0 && <details><summary>En qué se gasta</summary>{cat.length ? <><Barras xs={cat.map(([k, n]) => [CATEGORIAS[k], n])} toca={k => ver(este.filter(x => CATEGORIAS[x.categoria] === k), k)} />
        <h3>Los gastos más grandes</h3><ul className="lista">{(() => { let ac = 0; return C.ranking(este, x => x.nombre, x => x.importe).slice(0, 8).map(([k, n]) => { ac += n; return <li key={k}><span>{k} · {pesos(n)}</span><small>Hasta acá, {Math.round(ac / t * 100)} % del total</small></li> }) })()}</ul>
        <p>{pesos(C.total(este.filter(fijo)))} son gastos fijos y {pesos(C.total(este.filter(x => !fijo(x))))} cambian mes a mes.</p>
        <h3>Los días de más gasto</h3><ul className="lista">{dias.map(([k, n]) => <li key={k}><span>{diaTxt(k)} · {pesos(n)}</span></li>)}</ul></> : null}
        <div className="datos">{mes === hoyMes && semana.length > 0 && <Dato n={pesos(C.total(semana))} t="esta semana" toca={() => ver(semana, 'Esta semana')} />}<Dato n={pesos(C.total(C.delMes(d.m, mes.slice(0, 4))))} t={`en ${mes.slice(0, 4)}`} toca={() => ver(C.delMes(d.m, mes.slice(0, 4)), `Año ${mes.slice(0, 4)}`)} /></div></details>}
      <details><summary>Cómo viene cada categoría</summary>{Object.entries(CATEGORIAS).map(([k, n]) => { const xs = [...Array(6)].map((_, i) => { const m = sumarMes(mes, i - 5); return [mesTxt(m + '-01'), C.total(C.delMes(d.m, m).filter(x => x.categoria === k))] as [string, number] }).filter(x => x[1]); return xs.length > 0 && <section key={k}><h3>{n}</h3><Barras xs={xs} /></section> })}</details>
      <CambiosEnCasa p={p} /></Sec>}
    {(compras.length > 0 || p.precios.length > 0 || veces.length > 0 || comidas.length > 0) && <Sec t="Súper" id="de-compras"><Frases xs={resto('super')} />
      {compras.length > 0 && <div className="datos"><Dato n={compras.length} t={compras.length === 1 ? 'compra en el mes' : 'compras en el mes'} />{conT.length > 0 && <Dato n={pesos(suma(conT.map(x => Number(x.total))) / conT.length)} t="por compra, en promedio" />}</div>}
      {compras.length > conT.length && <p className="ayuda">{compras.length - conT.length} sin importe: el gasto en comida queda incompleto.</p>}
      {compras.length > 0 && <><h3>Quién compró</h3><Barras xs={C.ranking(compras, x => nombre(x.persona), () => 1)} f={n => String(n)} /></>}
      {conT.some(x => x.negocio) && <><h3>Dónde se gastó</h3><Barras xs={C.ranking(conT, x => x.negocio ?? 'Sin anotar', x => Number(x.total))} /></>}
      {precMes.length > 0 && <><h3>Por rubro</h3><Barras xs={C.ranking(precMes, x => x.rubro, x => Number(x.importe))} /><h3>Por producto</h3><Barras xs={C.ranking(precMes, x => x.producto, x => Number(x.importe)).slice(0, 10)} /><p>{pesos(suma(fuera.map(x => Number(x.importe))))} fueron en cosas que no estaban en la lista.</p></>}
      {canastas.length > 0 && <><h3>La canasta de la familia</h3>{canastas.map(c => <p key={c.n}>Los mismos {c.productos} productos: {pesos(c.antes)} hace {c.n === 1 ? 'un mes' : `${c.n} meses`}, {pesos(c.ahora)} ahora ({c.ahora >= c.antes ? '+' : '−'}{pctTxt(C.pct(c.ahora, c.antes))}).</p>)}</>}
      {d.prod.length > 0 && <><h3>Precio de cada producto</h3><ul className="lista">{d.prod.slice(0, 40).map(x => <li key={x.nombre}><span>{x.nombre} · {pesos(C.unitario(x.ultimo))}{x.ultimo.unidad === 'kg' && ' el kilo'}</span><small>{x.cambio != null && `${x.cambio >= 0 ? '+' : '−'}${pctTxt(x.cambio)} desde el ${fechaTxt(x.desde!)}`}{x.conviene && ` Conviene en ${x.conviene.negocio}: ${pctTxt(x.conviene.menos)} menos`}</small></li>)}</ul></>}
      {veces.length > 0 && <><h3>Lo más comprado en 3 meses</h3><Barras xs={veces.slice(0, 10)} f={n => `${n} ${n === 1 ? 'vez' : 'veces'}`} /></>}{viejos && nuevos.length > 0 && <p>Nuevos este mes: {nuevos.slice(0, 10).join(', ').toLowerCase()}.</p>}{dejados.length > 0 && <p>Se dejaron de comprar: {dejados.slice(0, 10).join(', ').toLowerCase()}.</p>}
      {ve && online && <Online x={online} />}
      {(comidas.length > 0 || costos.length > 0) && <details><summary>Comidas</summary>{comidas.length ? <><h3>Más repetidas en 2 meses</h3><Barras xs={comidas.slice(0, 8)} f={n => `${n} ${n === 1 ? 'vez' : 'veces'}`} /></> : null}{costos.length > 0 && <><h3>Cuánto cuesta cada una</h3><ul className="lista">{costos.map(c => <li key={c.n}><span>{c.n} · {pesos(c.costo)}</span>{c.faltan > 0 && <small>Falta el precio de {c.faltan} {c.faltan === 1 ? 'ingrediente' : 'ingredientes'}</small>}</li>)}</ul><p className="ayuda">Cuenta un paquete de cada ingrediente, al último precio de los tickets.</p></>}</details>}</Sec>}
    {(cargas.length > 0 || p.cambios.length > 0 || agua.length > 0) && <Sec t="Agua" id="de-agua"><Frases xs={resto('agua')} /><div className="datos">{ve && <Dato n={pesos(C.total(agua))} t="en camión y bidones este mes" toca={() => ver(agua, 'Agua')} />}<Dato n={p.cambios.filter(x => x.startsWith(mes)).length} t="cambios de bidones" /><Dato n={cargas.filter(x => x.startsWith(mes)).length} t="cargas de la cisterna" /></div>
      {cada ? <p>El camión viene cada {cada} días. {diasEntre(cargas.at(-1)!, e.hoy) < cada ? `El próximo sería cerca del ${fechaTxt(new Date(Date.parse(cargas.at(-1)! + 'T12:00:00Z') + cada * 864e5).toISOString().slice(0, 10))}.` : 'Ya pasó ese tiempo desde la última carga.'}</p> : null}
      {demoras.length > 0 && <p>Desde que se pide hasta que llega pasan {(h => h < 48 ? `${Math.max(1, Math.round(h))} horas` : `${Math.round(h / 24)} días`)(suma(demoras) / demoras.length)}, en promedio.</p>}{p.cambios.length > 2 && <p>Los bidones duran {Math.round(diasEntre(p.cambios[0], p.cambios.at(-1)!) / (p.cambios.length - 1))} días.</p>}{cargas.length > 5 && <><h3>Cargas por mes</h3><Barras xs={C.ranking(cargas, x => mesAnio(x.slice(0, 7)), () => 1)} f={n => String(n)} /></>}</Sec>}
    {ve && (d.m.length > 0 || e.yo.es_admin) && <Sec t="Lo que viene"><Frases xs={resto('viene')} />{d.m.length > 0 && <>{proy.map((x, i) => x.importe > 0 && <div key={x.m}><p><strong>{x.importe ? pesos(x.importe) : '–'}</strong> {i ? `en ${mesTxt(x.m + '-01')}` : 'al cerrar este mes'}</p>{x.faltan.length > 0 && <p className="ayuda">Sin contar {x.faltan.join(', ').toLowerCase()}: falta el importe.</p>}</div>)}<p className="ayuda">Son estimaciones con los últimos importes pagados.</p></>}
      {(e.yo.es_admin || Object.keys(p.presupuestos).length > 0) && <details><summary>Presupuesto</summary>{Object.entries(CATEGORIAS).filter(([k]) => p.presupuestos[k]).map(([k, n]) => { const g = C.total(este.filter(x => x.categoria === k)), l = Number(p.presupuestos[k]); return <div key={k}><p className={g > l ? 'urgente' : ''}>{n}: {pesos(g)} de {pesos(l)}</p><div className="avance"><i style={{ width: `${Math.min(100, g / l * 100)}%` }} /></div></div> })}
        {e.yo.es_admin ? <form onSubmit={ev => { ev.preventDefault(); const f = new FormData(ev.currentTarget); void hacer('guardar_presupuesto', { categoria: f.get('categoria'), importe: leerImporte(String(f.get('importe'))) }) }}><label>Categoría<select name="categoria">{Object.entries(CATEGORIAS).map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></label><label>Tope por mes (vacío para quitarlo)<input name="importe" inputMode="decimal" /></label><button className="boton">Guardar</button></form> : null}</details>}</Sec>}
    {tareas.length > 0 && <Sec t="Quién hizo cada cosa">{tareas.some(x => x.persona) ? <><h3>Quién hizo cosas en {mesTxt(mes + '-01')}</h3><ul className="lista">{e.personas.flatMap(x => { const n = suma(tareas.filter(q => q.persona === x.id).map(q => q.n)); return n ? [<li key={x.id}><span>{x.nombre}</span><small>{n} {n === 1 ? 'tarea' : 'tareas'}</small></li>] : [] })}</ul></> : null}
      {tt > 9 && <p>{Math.round(auto / tt * 100)} % se resolvió solo.</p>}{mama && toques(mes) > 0 && <p>{nombre(mama)} tocó la app {toques(mes)} veces{toques(ant) > 0 && `; el mes anterior, ${toques(ant)}`}.</p>}
      {antes.length > 0 && <p>{antes.filter(x => x >= 0).length} de {antes.length} pagos a tiempo, {Math.max(0, Math.round(suma(antes) / antes.length))} días antes del vencimiento en promedio.</p>}</Sec>}
    {ve && <Boton onClick={() => hoja(<AgregarGasto />)}>Agregar gasto</Boton>}{ve && <Boton onClick={() => ver(d.m, 'Todos los gastos')}>Buscar un gasto</Boton>}
    <Historial completo tema={filtro} key={filtro} /></>}
  </>
}
