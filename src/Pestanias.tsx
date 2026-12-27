import type { Pago } from './api'
import { AgregarProductos, TarjetaCompras } from './Compras'
import { BotonesAgua, TarjetaBidones, TarjetaCisterna, useAgua } from './Agua'
import { Boton, debePagar, useCasa } from './casa'
import { Historial } from './Historial'
import { TarjetaPago } from './Pago'
import { cuandoVence, diaTxt, diasEntre, diaDe, mesTxt, momentoTxt, pesos } from './util'

const pendientes = (ps: Pago[]) => ps.filter(p => p.estado === 'pendiente')
const suma = (ps: Pago[]) => ps.reduce((t, p) => t + Number(p.importe ?? 0), 0)
const pagadosEn = (ps: Pago[], mes: string) => ps.filter(p => p.estado === 'pagado' && diaDe(p.pagado_en!).startsWith(mes))
const mesAnterior = (hoy: string) => new Date(Date.UTC(+hoy.slice(0, 4), +hoy.slice(5, 7) - 2, 1)).toISOString().slice(0, 7)

export function Hoy({ extra }: { extra: React.ReactNode }) {
  const { e, concepto, nombre, ir, hoja } = useCasa(); const { pedido, tanda, vispera } = useAgua()
  const cambioEsteMes = e.tandas.some(t => t.cambiados_en && diaDe(t.cambiados_en).startsWith(e.hoy.slice(0, 7)))
  const mios = pendientes(e.pagos).filter(p => {
    const c = concepto(p.concepto_id), d = diasEntre(e.hoy, p.vence)
    if (c.tipo === 'presencial') return d <= 10 && (p.anotado ? p.anotado === e.yo.id : e.yo.avisa_patentes || e.yo.es_admin)
    if (!debePagar(e, p)) return false
    if (c.tipo === 'debito') return d < 0 || (d <= 7 && !p.saldo_ok_en)
    return d <= 7 || (c.id === 'bidones' && cambioEsteMes && p.periodo.slice(0, 7) === e.hoy.slice(0, 7))
  })
  const ajenos = e.yo.es_admin ? pendientes(e.pagos).filter(p => !mios.includes(p) && !debePagar(e, p) && diasEntre(e.hoy, p.vence) <= 1) : []
  const facturas = e.yo.es_admin ? pendientes(e.pagos).filter(p => concepto(p.concepto_id).tipo === 'factura' && p.importe == null && diasEntre(e.hoy, p.vence) <= 4) : []
  const falla = e.yo.es_admin && e.admin?.latidos?.find(l => !l.ok || (l.proceso === 'cada_hora' && Date.parse(e.ahora) - Date.parse(l.ultimo) > 2.5 * 36e5))
  const verBidones = !!tanda && (tanda.estado === 'afuera' || e.yo.avisa_bidones) || (vispera && e.yo.avisa_bidones)
  const compras = TarjetaCompras()
  const nada = !compras && !pedido && !verBidones && !mios.length && !ajenos.length && !facturas.length && !falla
  return <>
    {extra}
    {falla && <article className="tarjeta"><header><h2>Algo no está funcionando</h2><p className="urgente">{falla.proceso}: {falla.detalle ?? 'no corre desde ' + momentoTxt(falla.ultimo)}</p></header><Boton onClick={() => ir('config')}>Ver el detalle</Boton></article>}
    <TarjetaCisterna />
    {mios.map(p => <TarjetaPago key={p.id} p={p} />)}
    {verBidones && <TarjetaBidones />}
    {compras}
    {facturas.map(p => <article className="tarjeta" key={'f' + p.id}><header><h2>Cargar la factura de {concepto(p.concepto_id).nombre.toLowerCase()}</h2><p>{cuandoVence(p.vence, p.vence_estimado, e.hoy)}</p></header><Boton tipo="principal" onClick={() => ir('config', 'factura')}>Cargar</Boton></article>)}
    {ajenos.length > 0 && <article className="tarjeta"><header><h2>Pagos sin hacer</h2><p>Le tocan a otra persona</p></header>
      <ul className="lista">{ajenos.map(p => <li key={p.id}><span>{concepto(p.concepto_id).nombre} · {nombre(concepto(p.concepto_id).responsable)}</span><small>{cuandoVence(p.vence, p.vence_estimado, e.hoy)}</small></li>)}</ul></article>}
    {nada && <p className="orden">Está todo en orden</p>}
    <div className="siempre"><Boton onClick={() => hoja(<><AgregarProductos alTerminar={() => hoja(null)} /><Boton tipo="texto" onClick={() => hoja(null)}>Volver</Boton></>)}>Falta comprar</Boton></div>
    <BotonesAgua />
  </>
}

export function Agua() {
  const { e, ir } = useCasa(); const { pedido, tanda, vispera } = useAgua()
  const mes = e.hoy.slice(0, 7), cambios = e.tandas.filter(t => t.cambiados_en && diaDe(t.cambiados_en).startsWith(mes)).length
  const cargas = e.pedidos.filter(p => p.cargada_en).map(p => diaDe(p.cargada_en!)).sort()
  const cada = cargas.length > 2 ? Math.round(diasEntre(cargas[0], cargas.at(-1)!) / (cargas.length - 1)) : null
  return <>
    <h2 className="seccion">Cisterna</h2>{pedido ? <TarjetaCisterna /> : <p className="ayuda">No hay ningún pedido en curso.</p>}
    <h2 className="seccion">Bidones</h2>{tanda || vispera ? <TarjetaBidones /> : <p className="ayuda">El repartidor pasa el {diaTxt(e.proximo_reparto)}.</p>}
    <BotonesAgua />
    <h2 className="seccion">Resumen</h2>
    <div className="datos"><div><strong>{cambios}</strong><span>{cambios === 1 ? 'cambio' : 'cambios'} de bidones este mes</span></div>
      <div><strong>{cargas.length ? diasEntre(cargas.at(-1)!, e.hoy) : '–'}</strong><span>{cargas.length ? 'días desde la última carga de la cisterna' : 'Todavía no se registró una carga de la cisterna'}</span></div></div>
    <p className="ayuda">{cada ? `El camión se pide cada ${cada} días, más o menos.` : 'Con tres cargas registradas vas a ver cada cuánto se pide el camión.'}</p>
    <Boton onClick={() => ir('estadisticas', 'agua')}>Ver más</Boton>
    <Historial tema="agua" />
  </>
}

export function Pagos() {
  const { e, concepto, nombre, ir } = useCasa()
  const pen = pendientes(e.pagos), hechos = pagadosEn(e.pagos, e.hoy.slice(0, 7)).sort((a, b) => b.pagado_en!.localeCompare(a.pagado_en!)), ve = e.yo.ve_importes
  const sinImporte = pen.filter(p => p.importe == null && diasEntre(e.hoy, p.vence) <= 31).length
  const cerca = pen.filter(p => diasEntre(e.hoy, p.vence) <= 7), lejos = pen.filter(p => !cerca.includes(p))
  const fila = (p: Pago) => <li key={p.id}><span>{concepto(p.concepto_id).nombre}{ve && ` · ${pesos(p.importe)}`}</span>
    <small>{p.estado === 'pagado' ? `${nombre(p.pagado_por)}, ${momentoTxt(p.pagado_en!)}` : cuandoVence(p.vence, p.vence_estimado, e.hoy)}</small></li>
  return <>
    <h2 className="seccion">Pendientes</h2>
    {!cerca.length && <p className="ayuda">No hay pagos para esta semana.</p>}
    {ve ? cerca.map(p => <TarjetaPago key={p.id} p={p} />) : cerca.length > 0 && <ul className="lista">{cerca.map(fila)}</ul>}
    {lejos.length > 0 && <><h2 className="seccion">Más adelante</h2><ul className="lista">{lejos.map(fila)}</ul></>}
    <h2 className="seccion">Pagado en {mesTxt(e.hoy)}</h2>
    {hechos.length ? <ul className="lista">{hechos.map(fila)}</ul> : <p className="ayuda">Todavía nada.</p>}
    {ve && <><h2 className="seccion">Resumen</h2><div className="datos"><div><strong>{pesos(suma(hechos))}</strong><span>pagado este mes</span></div>
      <div><strong>{pesos(suma(pen.filter(p => p.vence.slice(0, 7) <= e.hoy.slice(0, 7))))}</strong><span>falta pagar este mes{sinImporte ? `, más ${sinImporte} sin importe` : ''}</span></div></div>
      <Boton onClick={() => ir('estadisticas', 'pagos')}>Ver más</Boton></>}
    <Historial tema="pagos" />
  </>
}

const CATEGORIAS: Record<string, string> = { servicios: 'Servicios', agua: 'Agua', autos: 'Autos', expensas: 'Expensas', patentes: 'Patentes', comida: 'Comida y compras' }
export function Estadisticas({ filtro }: { filtro: string }) {
  const { e, concepto } = useCasa()
  const mes = pagadosEn(e.pagos, e.hoy.slice(0, 7)), antes = pagadosEn(e.pagos, mesAnterior(e.hoy))
  const comida = (m: string) => e.compras.compras.filter(c => diaDe(c.en).startsWith(m)).reduce((t, c) => t + Number(c.total ?? 0), 0)
  const total = suma(mes) + comida(e.hoy.slice(0, 7)), totalAntes = suma(antes) + comida(mesAnterior(e.hoy))
  const cat = Object.keys(CATEGORIAS).map(k => [k, k === 'comida' ? comida(e.hoy.slice(0, 7)) : suma(mes.filter(p => concepto(p.concepto_id).categoria === k))] as const).filter(x => x[1] > 0).sort((a, b) => b[1] - a[1])
  const v = totalAntes ? Math.round((total / totalAntes - 1) * 100) : null
  return <>
    {e.yo.ve_importes && <><h2 className="seccion">Gasto de {mesTxt(e.hoy)}</h2>
      <div className="datos"><div><strong>{pesos(total)}</strong><span>{v == null || !Number.isFinite(v) ? 'La comparación aparece cuando haya un mes anterior cargado' : `${Math.abs(v)} % ${v < 0 ? 'menos' : 'más'} que en todo ${mesTxt(mesAnterior(e.hoy) + '-01')}`}</span></div></div>
      <ul className="barras">{cat.map(([k, n]) => <li key={k}><span>{CATEGORIAS[k]}</span><span>{pesos(n)}</span><i style={{ width: `${n / cat[0][1] * 100}%` }} /></li>)}</ul>
      {!cat.length && <p className="ayuda">Todavía no hay gastos este mes.</p>}
      <p className="ayuda">El panel completo llega en la etapa 4. Los datos ya se están guardando.</p></>}
    <Historial completo tema={filtro} key={filtro} />
  </>
}
