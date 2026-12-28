import type { Pago } from './api'
import { AgregarProductos, TarjetaCompras } from './Compras'
import { BotonesAgua, TarjetaBidones, TarjetaCisterna, useAgua } from './Agua'
import { agenda, sumar, tono, type Cosa } from './agenda'
import { Boton, useCasa } from './casa'
import { Historial } from './Historial'
import { PedirImporte, TarjetaPago } from './Pago'
import { cuandoVence, diaTxt, diasEntre, diaDe, mesTxt, momentoTxt, pesos } from './util'

const pendientes = (ps: Pago[]) => ps.filter(p => p.estado === 'pendiente')
const suma = (ps: Pago[]) => ps.reduce((t, p) => t + Number(p.importe ?? 0), 0)
const pagadosEn = (ps: Pago[], mes: string) => ps.filter(p => p.estado === 'pagado' && diaDe(p.pagado_en!).startsWith(mes))

const mayus = (t: string) => t[0].toUpperCase() + t.slice(1)

function AnotarCosa() {
  const { e, hacer, hoja } = useCasa()
  return <form onSubmit={async ev => { ev.preventDefault(); const d = Object.fromEntries(new FormData(ev.currentTarget)); if ((await hacer('agregar_cosa', d)).ok) hoja(null) }}>
    <h2>Anotar en la agenda</h2>
    <label>Qué hay que hacer<input name="texto" required maxLength={80} autoFocus /></label>
    <label>Día<input name="dia" type="date" required min={e.hoy} defaultValue={e.hoy} /></label>
    <label>Hora (solo si importa)<input name="hora" type="time" /></label>
    <label>A quién le toca<select name="para"><option value="">A cualquiera</option>{e.personas.map(p => <option key={p.id} value={p.id}>{p.nombre}</option>)}</select></label>
    <button className="boton principal">Guardar</button><Boton tipo="texto" onClick={() => hoja(null)}>Volver</Boton></form>
}
function VerCosa({ c }: { c: Cosa }) {
  const { e, hacer, hoja } = useCasa(), k = e.cosas?.find(x => x.id === c.clave), cerrar = async (a: string) => { hoja(null); await hacer(a, { id: c.clave }) }
  return <><h2>{c.titulo}</h2>{k && <p className="ayuda">{mayus(diaTxt(k.dia))}{k.hora && `, ${k.hora}`}{c.nota && ` · ${c.nota}`}</p>}
    <Boton tipo="principal" onClick={() => cerrar('cosa_hecha')}>Ya está hecho</Boton>
    {k && (k.creada_por === e.yo.id || e.yo.es_admin) && <Boton onClick={() => cerrar('borrar_cosa')}>Borrar</Boton>}<Boton tipo="texto" onClick={() => hoja(null)}>Volver</Boton></>
}

/** La semana, día por día: hoy con los botones para hacer cada cosa, y los días que siguen para saber qué viene. */
export function Hoy({ extra }: { extra: React.ReactNode }) {
  const { e, concepto, nombre, ir, hoja } = useCasa(); const { pedido } = useAgua()
  const { cosas, despues, luego } = agenda(e), compras = TarjetaCompras()
  const facturas = e.yo.es_admin ? pendientes(e.pagos).filter(p => concepto(p.concepto_id).tipo === 'factura' && p.importe == null && diasEntre(e.hoy, p.vence) <= 0) : []
  const falla = e.yo.es_admin && e.admin?.latidos?.find(l => !l.ok || (l.proceso === 'cada_hora' && Date.parse(e.ahora) - Date.parse(l.ultimo) > 2.5 * 36e5))
  const fila = (c: Cosa) => {
    const color = tono(e.hoy, c.limite ?? c.dia)
    const tarjeta = c.pago ? <TarjetaPago p={c.pago} /> : c.bidones ? <TarjetaBidones /> : c.clave === 'compras' ? compras : null
    if (tarjeta) return <div key={c.clave} className={color}>{c.hora && <p className="hora">{c.hora}</p>}{tarjeta}</div>
    const texto = <>{c.hora && <b className="hora">{c.hora}</b>}<span>{c.titulo}<small>{c.urgente && <span className="urgente">{c.urgente}</span>}{c.urgente && c.nota && ' · '}{c.nota}</small></span></>
    if (c.propia) return <button key={c.clave} className={`cosa ${color}`} onClick={() => hoja(<VerCosa c={c} />)}>{texto}</button>
    return c.ir ? <button key={c.clave} className={`cosa ${color}`} onClick={() => ir(c.ir!)}>{texto}</button> : <div key={c.clave} className={`cosa ${color}`}>{texto}</div>
  }
  const dia = (n: number) => { const f = sumar(e.hoy, n), xs = cosas.filter(c => c.dia === f), vacio = n ? !xs.length : !xs.length && !pedido && !facturas.length && !falla
    return <section className={`dia${n && vacio ? ' libre' : ''}`} key={f}><h2>{n === 0 ? `Hoy, ${diaTxt(f)}` : n === 1 ? `Mañana, ${diaTxt(f)}` : mayus(diaTxt(f))}</h2>
      {n === 0 && <>{pedido && <div className={pedido.estado === 'baja' ? 'rojo' : 'amarillo'}><TarjetaCisterna /></div>}{facturas.map(p => <article className="tarjeta rojo" key={'f' + p.id}><header><h2>Cargar la factura de {concepto(p.concepto_id).nombre.toLowerCase()}</h2><p>{cuandoVence(p.vence, p.vence_estimado, e.hoy)}</p></header><Boton tipo="principal" onClick={() => ir('config', 'factura')}>Cargar</Boton></article>)}</>}
      {xs.map(fila)}
      {vacio && (n ? <p className="ayuda">Nada para hacer</p> : <p className="orden">Está todo en orden</p>)}</section> }
  return <>
    {extra}
    {falla && <article className="tarjeta"><header><h2>Algo no está funcionando</h2><p className="urgente">{falla.proceso}: {falla.detalle ?? 'no corre desde ' + momentoTxt(falla.ultimo)}</p></header><Boton onClick={() => ir('config')}>Ver el detalle</Boton></article>}
    {dia(0)}
    <div className="siempre"><Boton onClick={() => hoja(<><AgregarProductos alTerminar={() => hoja(null)} /><Boton tipo="texto" onClick={() => hoja(null)}>Volver</Boton></>)}>Falta comprar</Boton></div>
    <div className="siempre"><Boton onClick={() => hoja(<AnotarCosa />)}>Anotar algo en la agenda</Boton></div>
    <BotonesAgua />
    {[1, 2, 3, 4, 5, 6].map(dia)}
    {(despues.length > 0 || (e.yo.es_admin && luego.length > 0)) && <section className="dia"><h2>Más adelante</h2>{despues.map(c => fila({ ...c, nota: [mayus(diaTxt(c.dia)) + ' de ' + mesTxt(c.dia), c.nota].filter(Boolean).join(' · '), bidones: false }))}{e.yo.es_admin && luego.map(p => { const c = concepto(p.concepto_id), espera = c.tipo === 'factura' && p.vence_estimado && !p.importe_confirmado
      return <button key={p.id} className={`cosa ${tono(e.hoy, p.vence)}`} onClick={() => ir('pagos')}><span>{c.nombre}{p.importe != null && ` · ${pesos(p.importe)}${p.importe_confirmado ? '' : ' (a confirmar)'}`}<small>{espera ? 'Falta que llegue la factura' : cuandoVence(p.vence, p.vence_estimado, e.hoy)}{c.id !== 'patentes' && ` · ${c.responsable === e.yo.id ? 'Te toca a vos' : `Le toca a ${nombre(c.responsable)}`}`}</small></span></button> })}</section>}
    {e.yo.es_admin && <Historial />}
  </>
}

export function Agua() {
  const { e, ir } = useCasa(); const { pedido, tanda } = useAgua()
  const mes = e.hoy.slice(0, 7), cambios = e.tandas.filter(t => t.cambiados_en && diaDe(t.cambiados_en).startsWith(mes)).length
  const cargas = e.pedidos.filter(p => p.cargada_en).map(p => diaDe(p.cargada_en!)).sort()
  const cada = cargas.length > 2 ? Math.round(diasEntre(cargas[0], cargas.at(-1)!) / (cargas.length - 1)) : null
  return <>
    <h2 className="seccion">Cisterna</h2>{pedido ? <TarjetaCisterna /> : <p className="ayuda">No hay ningún pedido en curso.</p>}
    <h2 className="seccion">Bidones</h2>{tanda ? <TarjetaBidones /> : <p className="ayuda">El repartidor pasa el {diaTxt(e.proximo_reparto)}.</p>}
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

