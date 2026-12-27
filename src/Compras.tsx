import { useState } from 'react'
import { leer, type Item, type Sugerencia } from './api'
import { Boton, useCasa } from './casa'
import { Historial } from './Historial'
import { CompraOnline } from './Super'
import { LeerTicket, preciosDe, Revisar, TicketDe, type Leido } from './Ticket'
import { leerProductos, TODOS_LOS_RUBROS, type Nuevo } from './productos'
import { diaDe, diasEntre, diaTxt, leerImporte, momentoTxt, pesos } from './util'

type Reconocedor = { lang: string; onresult: (e: { results: { 0: { transcript: string } }[] }) => void; onerror: () => void; onend: () => void; start: () => void }
const Voz = (window as unknown as { SpeechRecognition?: new () => Reconocedor; webkitSpeechRecognition?: new () => Reconocedor })
const Reconocer = Voz.SpeechRecognition ?? Voz.webkitSpeechRecognition

export function AgregarProductos({ alTerminar }: { alTerminar?: () => void }) {
  const { e, hacer, avisar } = useCasa(); const c = e.compras
  const [t, setT] = useState(''); const [oye, setOye] = useState(false)
  const agregar = async (texto: string) => {
    const items = leerProductos(texto, [...c.frecuentes, ...c.items.map(i => i.nombre), ...c.comidas.flatMap(x => x.ingredientes.map(i => i.nombre))])
    if (!items.length) { avisar('Escribí qué falta comprar'); return }
    const r = await hacer('agregar_compra', { items }); if (r.ok) { setT(''); alTerminar?.() }
  }
  const dictar = () => {
    const r = new Reconocer!(); r.lang = 'es-AR'; setOye(true)
    r.onresult = ev => { void agregar(ev.results[0][0].transcript) }
    r.onerror = () => avisar('No te escuché bien. Probá de nuevo o escribilo'); r.onend = () => setOye(false); r.start()
  }
  return <form className="agregar" onSubmit={ev => { ev.preventDefault(); void agregar(t) }}>
    <label>¿Qué falta?<input value={t} onChange={ev => setT(ev.target.value)} placeholder="Leche, pan, 2 yerbas" autoComplete="off" enterKeyHint="done" /></label>
    <div className="fila"><button className="boton principal">Agregar</button>{Reconocer && <Boton onClick={dictar} disabled={oye}>{oye ? 'Te escucho…' : 'Dictar'}</Boton>}</div>
    {c.frecuentes.length > 0 && !t && <div className="fichas">{c.frecuentes.map(n => <button type="button" key={n} onClick={() => agregar(n)}>{n}</button>)}</div>}
  </form>
}

function CompraHecha() {
  const { e, hacer, hoja, avisar } = useCasa(); const c = e.compras
  const [no, setNo] = useState<string[]>([]); const [total, setTotal] = useState(''); const [negocio, setNegocio] = useState(''); const [l, setL] = useState<Leido | null>(null)
  const listo = () => {
    const n = total ? leerImporte(total) : null
    if (total && !n) { avisar('No entendí el total. Escribilo así: 32500'); return }
    hoja(null); return hacer('compra_hecha', { faltaron: no, total: n, negocio, precios: l ? preciosDe(l) : undefined })
  }
  return <><h2>¿Compraron todo?</h2>
    <Boton tipo="principal" onClick={listo}>{no.length ? 'Listo, menos lo marcado' : 'Sí, listo'}</Boton>
    {c.items.length > 0 && <details><summary>Algo no había</summary>{c.items.map(i => <label className="si" key={i.id}><input type="checkbox" checked={no.includes(i.id)} onChange={() => setNo(no.includes(i.id) ? no.filter(x => x !== i.id) : [...no, i.id])} /> {i.nombre}</label>)}</details>}
    <details><summary>Anotar cuánto fue (opcional)</summary><LeerTicket comprados={c.items.map(i => i.nombre)} alLeer={x => { setL(x); if (x.total) setTotal(x.total); if (x.negocio) setNegocio(x.negocio) }} />{l && <Revisar l={l} cambiar={setL} />}<label>Total en pesos<input inputMode="decimal" value={total} onChange={ev => setTotal(ev.target.value)} /></label>
      <label>Negocio<input value={negocio} list="negocios" onChange={ev => setNegocio(ev.target.value)} /></label><datalist id="negocios">{c.negocios.map(n => <option key={n} value={n} />)}</datalist></details>
    <Boton tipo="texto" onClick={() => hoja(null)}>Volver</Boton></>
}

function DetalleItem({ i }: { i: Item }) {
  const { hacer, hoja, nombre } = useCasa()
  return <><h2>{i.nombre}</h2><p className="ayuda">{i.motivo ?? `Lo agregó ${nombre(i.por)}`}</p>
    <Boton tipo="principal" onClick={() => { hoja(null); return hacer('sacar_compra', { item: i.id }) }}>Sacar de la lista</Boton>
    <label>Está en<select value={i.rubro} onChange={ev => { hoja(null); void hacer('cambiar_rubro', { producto: i.producto, rubro: ev.target.value }) }}>{TODOS_LOS_RUBROS.map(r => <option key={r}>{r}</option>)}</select></label>
    <Boton tipo="texto" onClick={() => hoja(null)}>Volver</Boton></>
}

function Comida({ id }: { id?: string }) {
  const { e, hacer, hoja } = useCasa(); const c = e.compras.comidas.find(x => x.id === id)
  const [n, setN] = useState(c?.nombre ?? ''); const [ing, setIng] = useState(c?.ingredientes.map(i => [i.cantidad, i.nombre].filter(Boolean).join(' ')).join('\n') ?? '')
  return <form onSubmit={ev => { ev.preventDefault(); hoja(null); void hacer('guardar_comida', { id, nombre: n, ingredientes: leerProductos(ing) }) }}><h2>{c ? c.nombre : 'Comida nueva'}</h2>
    <label>Nombre<input required maxLength={60} value={n} onChange={ev => setN(ev.target.value)} placeholder="Tarta de acelga" /></label>
    <label>Qué lleva (separado por comas)<textarea rows={4} value={ing} onChange={ev => setIng(ev.target.value)} placeholder="Acelga, 2 tapas de tarta, 3 huevos" /></label>
    <button className="boton principal">Guardar</button>
    {c && <Boton onClick={() => { hoja(null); return hacer('quitar_comida', { id }) }}>Quitar esta comida</Boton>}
    <Boton tipo="texto" onClick={() => hoja(null)}>Volver</Boton></form>
}

function Menu() {
  const { e, hacer, hoja } = useCasa(); const c = e.compras
  const dias = [...Array(7)].map((_, i) => new Date(Date.parse(e.hoy + 'T12:00:00Z') + i * 864e5).toISOString().slice(0, 10))
  const nombreDe = (id?: string) => c.comidas.find(x => x.id === id)?.nombre
  const elegir = (f: string) => hoja(<><h2>{diaTxt(f)}</h2>{c.comidas.map(x => <Boton key={x.id} tipo={x.id === c.menu[f] ? 'principal' : ''} onClick={() => { hoja(null); return hacer('elegir_menu', { fecha: f, comida: x.id }) }}>{x.nombre}</Boton>)}
    {c.menu[f] && <Boton onClick={() => { hoja(null); return hacer('elegir_menu', { fecha: f, comida: null }) }}>Sin comida ese día</Boton>}<Boton tipo="texto" onClick={() => hoja(null)}>Volver</Boton></>)
  return <details className="tarjeta"><summary>Menú de la semana{c.menu[e.hoy] ? ` · Hoy: ${nombreDe(c.menu[e.hoy])}` : ''}</summary>
    {c.comidas.length < 3 ? <p className="ayuda">Cargá al menos 3 comidas que hagan en casa y el menú se arma solo.</p>
      : <><ul className="lista menu">{dias.map(f => <li key={f}><span><small>{diaTxt(f)}</small>{nombreDe(c.menu[f]) ?? '–'}</span><Boton tipo="chico" nombre={`Cambiar ${diaTxt(f)}`} onClick={() => elegir(f)}>Cambiar</Boton></li>)}</ul>
        {dias.some(f => !c.menu[f]) && <Boton onClick={() => hacer('proponer_menu')}>Completar la semana</Boton>}</>}
    <h3>Nuestras comidas</h3><div className="fichas">{c.comidas.map(x => <button key={x.id} onClick={() => hoja(<Comida id={x.id} />)}>{x.nombre}</button>)}</div>
    <Boton onClick={() => hoja(<Comida />)}>Agregar una comida</Boton></details>
}

export function Compras() {
  const { e, hacer, hoja, nombre, ir } = useCasa(); const c = e.compras
  const enCola = leer<{ accion: string; datos: { items?: Nuevo[] } }[]>('cola', []).filter(x => x.accion === 'agregar_compra').flatMap(x => x.datos.items ?? [])
  const rubros = [...new Set([...TODOS_LOS_RUBROS, ...c.items.map(i => i.rubro)])].filter(r => c.items.some(i => i.rubro === r))
  const sumar = (s: Sugerencia[]) => hacer('agregar_compra', { items: s.map(x => ({ producto: x.producto, cantidad: x.cantidad, origen: x.origen, motivo: x.motivo })) })
  const mes = c.compras.filter(x => diaDe(x.en).startsWith(e.hoy.slice(0, 7))), gasto = mes.reduce((t, x) => t + Number(x.total ?? 0), 0)
  return <>
    <article className="tarjeta"><AgregarProductos /></article>
    {c.sugerencias.length > 0 && <article className="tarjeta" id="sugerencias"><header><h2>Quizás haga falta</h2></header>
      <ul className="lista">{c.sugerencias.map(s => <li key={s.producto} className="sugerido"><span>{s.nombre}{s.cantidad && ` · ${s.cantidad}`}<small>{s.motivo}</small></span>
        <Boton tipo="chico" nombre={`Agregar ${s.nombre}`} onClick={() => sumar([s])}>Agregar</Boton><Boton tipo="chico" nombre={`Ya hay ${s.nombre}`} onClick={() => hacer('callar_sugerencia', { producto: s.producto })}>Ya hay</Boton></li>)}</ul>
      {c.sugerencias.length > 1 && <Boton onClick={() => sumar(c.sugerencias)}>Agregar todo</Boton>}</article>}
    <article className="tarjeta" id="lista"><header><h2>Lista{c.items.length > 0 && ` · ${c.items.length}`}</h2><p>{c.turno ? `Compra ${c.turno === e.yo.id ? 'vos' : nombre(c.turno)}`.replace('Compra vos', 'Comprás vos') : 'Todavía no se anotó nadie'}</p></header>
      {!c.items.length && !enCola.length && <p>La lista está vacía.</p>}
      {enCola.length > 0 && <ul className="lista">{enCola.map((x, i) => <li key={i}><span>{x.nombre}</span><small>Se envía cuando vuelva internet</small></li>)}</ul>}
      {rubros.map(r => <section key={r}><h3>{r}</h3><ul className="lista">{c.items.filter(i => i.rubro === r).map(i => <li key={i.id}><button className="item" onClick={() => hoja(<DetalleItem i={i} />)}>
        <span>{i.nombre}{i.cantidad && ` · ${i.cantidad}`}</span><small>{i.no_habia ? 'No había la última vez' : i.motivo ?? `Lo agregó ${nombre(i.por)}`}</small></button></li>)}</ul></section>)}
      {c.items.length > 0 && <Boton tipo="principal" onClick={() => hoja(<CompraHecha />)}>Compra hecha</Boton>}
      {c.items.length > 0 && !c.turno && <Boton onClick={() => hacer('compro_yo')}>Compro yo</Boton>}
      {c.items.length > 0 && <Boton onClick={() => hoja(<CompraOnline items={c.items} />)}>Comprar por internet</Boton>}</article>
    <Menu />
    <h2 className="seccion">Resumen</h2>
    <div className="datos"><div><strong>{mes.length}</strong><span>{mes.length === 1 ? 'compra' : 'compras'} este mes</span></div>
      <div><strong>{gasto ? pesos(gasto) : '–'}</strong><span>{gasto ? 'anotado este mes' : 'Sin importes anotados este mes'}</span></div></div>
    {c.compras[0] && <p className="ayuda">La última la hizo {nombre(c.compras[0].persona_id)}, {momentoTxt(c.compras[0].en)}.</p>}
    {c.compras[0] && !c.compras[0].con_precios && diasEntre(diaDe(c.compras[0].en), e.hoy) < 15 && <Boton onClick={() => hoja(<TicketDe compra={c.compras[0].id} total={c.compras[0].total} negocio={c.compras[0].negocio} />)}>Agregar el ticket de esa compra</Boton>}
    {c.aprendiendo && <p className="ayuda">La lista está aprendiendo. Cuando algo se compre tres veces, empieza a sugerirlo sola.</p>}
    <Boton onClick={() => ir('estadisticas', 'compras')}>Ver más</Boton>
    <Historial tema="compras" />
  </>
}

/** Lo que aparece en "Hoy": solo si le toca, o si es fin de semana y nadie se anotó. */
export function TarjetaCompras() {
  const { e, hacer, hoja, ir } = useCasa(); const c = e.compras
  const d = diasEntre(c.semana, e.hoy) // 0 = jueves, 1 = viernes, 2 = sábado…
  if (!c.items.length || c.hecha) return null
  if (c.turno === e.yo.id) return <article className="tarjeta" id={`compras:${c.semana}`}><header><h2>Te toca comprar</h2><p>{c.items.length} {c.items.length === 1 ? 'producto' : 'productos'} en la lista</p></header>
    <Boton tipo="principal" onClick={() => ir('compras')}>Ver la lista</Boton><Boton onClick={() => hoja(<CompraHecha />)}>Compra hecha</Boton></article>
  if (c.turno || !e.yo.avisa_compras) return null
  return <article className="tarjeta" id={`compras:${c.semana}`}><header><h2>{d <= 3 ? '¿Quién compra este fin de semana?' : 'Falta hacer la compra'}</h2><p>{c.items.length} {c.items.length === 1 ? 'producto' : 'productos'} en la lista</p></header>
    <Boton tipo="principal" onClick={() => hacer('compro_yo')}>Compro yo</Boton><Boton onClick={() => ir('compras')}>Ver la lista</Boton></article>
}
