import type { Pago } from './api'
import { AgregarProductos, TarjetaCompras } from './Compras'
import { BotonesAgua, TarjetaBidones, TarjetaCisterna, useAgua } from './Agua'
import { Boton, debePagar, useCasa } from './casa'
import { Historial } from './Historial'
import { PedirImporte, TarjetaPago } from './Pago'
import { cuandoVence, diaTxt, diasEntre, diaDe, mesTxt, momentoTxt, pesos } from './util'

const pendientes = (ps: Pago[]) => ps.filter(p => p.estado === 'pendiente')
const suma = (ps: Pago[]) => ps.reduce((t, p) => t + Number(p.importe ?? 0), 0)
const pagadosEn = (ps: Pago[], mes: string) => ps.filter(p => p.estado === 'pagado' && diaDe(p.pagado_en!).startsWith(mes))

export function Hoy({ extra }: { extra: React.ReactNode }) {
  const { e, concepto, nombre, ir, hoja } = useCasa(); const { pedido, tanda, vispera } = useAgua()
  const esperaFactura = (p: Pago) => concepto(p.concepto_id).tipo === 'factura' && p.vence_estimado && !p.importe_confirmado // todavía no hay nada para pagar
  const mios = pendientes(e.pagos).filter(p => {
    const c = concepto(p.concepto_id)
    if (c.id === 'patentes') return diasEntre(e.hoy, p.vence) <= 10 && (p.anotado ? p.anotado === e.yo.id : e.yo.avisa_patentes || e.yo.es_admin)
    if (!debePagar(e, p) || esperaFactura(p)) return false
    if (c.tipo === 'debito' && p.saldo_ok_en) return p.vence < e.hoy
    return !p.avisa_desde || p.avisa_desde <= e.hoy
  })
  // Todos ven qué está pendiente, así pueden recordárselo a quien le toca. Lo que viene y los movimientos, solo quien administra.
  const yaToca = (p: Pago) => !esperaFactura(p) && !(concepto(p.concepto_id).tipo === 'debito' && p.saldo_ok_en && p.vence >= e.hoy) && (p.avisa_desde ? p.avisa_desde <= e.hoy : diasEntre(e.hoy, p.vence) <= 10)
  const casa = pendientes(e.pagos).filter(p => !mios.includes(p))
  const ajenos = casa.filter(yaToca), luego = casa.filter(p => !ajenos.includes(p) && diasEntre(e.hoy, p.vence) <= 31)
  const filaCasa = (p: Pago) => { const c = concepto(p.concepto_id), quien = p.anotado ?? (c.id === 'patentes' ? null : c.responsable)
    return <li key={p.id}><span>{c.nombre}{p.importe != null && ` · ${pesos(p.importe)}${p.importe_confirmado ? '' : ' (a confirmar)'}`}</span>
      <small><span className={diasEntre(e.hoy, p.vence) <= 0 && !p.vence_estimado ? 'urgente' : ''}>{esperaFactura(p) ? 'Falta que llegue la factura' : cuandoVence(p.vence, p.vence_estimado, e.hoy)}</span>{quien && ` · ${quien === e.yo.id ? 'Te toca a vos' : `Le toca a ${nombre(quien)}`}`}</small></li> }
  const facturas = e.yo.es_admin ? pendientes(e.pagos).filter(p => concepto(p.concepto_id).tipo === 'factura' && p.importe == null && diasEntre(e.hoy, p.vence) <= 0) : []
  const falla = e.yo.es_admin && e.admin?.latidos?.find(l => !l.ok || (l.proceso === 'cada_hora' && Date.parse(e.ahora) - Date.parse(l.ultimo) > 2.5 * 36e5))
  const veBidones = e.yo.avisa_bidones || e.yo.es_admin
  const verBidones = !!tanda || (vispera && veBidones)
  const compras = TarjetaCompras(), lista = e.compras.items.length, otraCompra = !compras && lista > 0 && !e.compras.hecha
  const nada = !compras && !pedido && !verBidones && !mios.length && !ajenos.length && !facturas.length && !otraCompra && !falla
  return <>
    {extra}
    {falla && <article className="tarjeta"><header><h2>Algo no está funcionando</h2><p className="urgente">{falla.proceso}: {falla.detalle ?? 'no corre desde ' + momentoTxt(falla.ultimo)}</p></header><Boton onClick={() => ir('config')}>Ver el detalle</Boton></article>}
    <TarjetaCisterna />
    {mios.map(p => <TarjetaPago key={p.id} p={p} />)}
    {verBidones && <TarjetaBidones />}
    {compras}
    {facturas.map(p => <article className="tarjeta" key={'f' + p.id}><header><h2>Cargar la factura de {concepto(p.concepto_id).nombre.toLowerCase()}</h2><p>{cuandoVence(p.vence, p.vence_estimado, e.hoy)}</p></header><Boton tipo="principal" onClick={() => ir('config', 'factura')}>Cargar</Boton></article>)}
    {ajenos.length > 0 && <article className="tarjeta"><header><h2>Pendiente en la casa</h2></header><ul className="lista">{ajenos.map(filaCasa)}</ul><Boton onClick={() => ir('pagos')}>Ver los pagos</Boton></article>}
    {otraCompra && <article className="tarjeta"><header><h2>Compras</h2><p>{lista} {lista === 1 ? 'producto' : 'productos'} en la lista · {e.compras.turno ? `Compra ${nombre(e.compras.turno)}` : 'Nadie se anotó todavía'}</p></header><Boton onClick={() => ir('compras')}>Ver la lista</Boton></article>}
    {nada && <p className="orden">Está todo en orden</p>}
    <div className="siempre"><Boton onClick={() => hoja(<><AgregarProductos alTerminar={() => hoja(null)} /><Boton tipo="texto" onClick={() => hoja(null)}>Volver</Boton></>)}>Falta comprar</Boton></div>
    <BotonesAgua />
    {e.yo.es_admin && <>{luego.length > 0 && <article className="tarjeta"><header><h2>Lo que viene</h2><p>Todavía no hay que hacer nada</p></header><ul className="lista">{luego.map(filaCasa)}</ul></article>}<Historial /></>}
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
  const { e, concepto, nombre, ir, hoja, hacer } = useCasa()
  const pen = pendientes(e.pagos), hechos = pagadosEn(e.pagos, e.hoy.slice(0, 7)).sort((a, b) => b.pagado_en!.localeCompare(a.pagado_en!)), ve = e.yo.ve_importes
  const sinImporte = pen.filter(p => p.importe == null && diasEntre(e.hoy, p.vence) <= 31).length
  const cerca = pen.filter(p => diasEntre(e.hoy, p.vence) <= 7), lejos = pen.filter(p => !cerca.includes(p))
  const fila = (p: Pago) => <li key={p.id}><span>{concepto(p.concepto_id).nombre}{ve && ` · ${pesos(p.importe)}`}</span>
    <small>{p.estado === 'pagado' ? `${p.pagado_por ? nombre(p.pagado_por) : 'Confirmado por correo'}, ${momentoTxt(p.pagado_en!)}` : cuandoVence(p.vence, p.vence_estimado, e.hoy)}</small>
    {ve && p.estado === 'pagado' && p.importe == null && <Boton tipo="texto" onClick={() => hoja(<PedirImporte titulo={`¿Cuánto fue ${concepto(p.concepto_id).nombre}?`} boton="Guardar" listo={n => hacer('poner_importe', { pago: p.id, importe: n })} />)}>Poner el importe</Boton>}</li>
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

