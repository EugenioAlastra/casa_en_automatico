import { useEffect, useState } from 'react'
import { guardar, leer, type Item, type ListaCompra, type Sugerencia } from './api'
import { Boton, useCasa } from './casa'
import { Historial } from './Historial'
import { CompraOnline } from './Super'
import { LeerTicket, preciosDe, Revisar, TicketDe, type Leido } from './Ticket'
import { cuanto, esBasico, leerProductos, rubroDe, TODOS_LOS_RUBROS, type Nuevo } from './productos'
import { opciones, repetidos, suma, sumarCantidad, type Suma } from './sumar'
import { diaDe, diasEntre, diaTxt, leerImporte, mesTxt, momentoTxt, pesos } from './util'

type Reconocedor = { lang: string; onresult: (e: { results: { 0: { transcript: string } }[] }) => void; onerror: () => void; onend: () => void; start: () => void }
const Voz = (window as unknown as { SpeechRecognition?: new () => Reconocedor; webkitSpeechRecognition?: new () => Reconocedor })
const Reconocer = Voz.SpeechRecognition ?? Voz.webkitSpeechRecognition

type Fila = { nombre: string; cantidad: string; unidad: string }
const VACIA: Fila = { nombre: '', cantidad: '', unidad: '' }
const UNIDADES = ['unidades', 'kg', 'gramos', 'litros', 'paquetes', 'latas', 'cajas', 'bolsas', 'botellas', 'docenas', 'maples', 'sachets', 'atados', 'cabezas', 'fetas']
const Titulos = () => <div className="renglon titulos" aria-hidden="true"><span>Producto</span><span>Cantidad</span><span>Unidad</span></div>

const mayus = (t: string) => t[0].toUpperCase() + t.slice(1)
/** "Carnicería · sábado 9 de enero" */
const titulo = (l?: ListaCompra) => l ? mayus([l.nombre, l.fecha && `${diaTxt(l.fecha)} de ${mesTxt(l.fecha)}`].filter(Boolean).join(' · ')) : 'Lista general'
type Destino = { lista: string; lista_nombre?: string; lista_fecha?: string }
/** Una lista que ya existe o una nueva, con nombre, día o las dos cosas. */
function ElegirLista({ v, cambiar, menos, etiqueta = 'En qué lista' }: { v: Destino; cambiar: (d: Destino) => void; menos?: string; etiqueta?: string }) {
  const { e } = useCasa()
  return <><label>{etiqueta}<select value={v.lista} onChange={ev => cambiar({ lista: ev.target.value })}>{menos !== '' && <option value="">Lista general</option>}
      {e.compras.listas?.filter(l => l.id !== menos).map(l => <option key={l.id} value={l.id}>{titulo(l)}</option>)}<option value="nueva">+ Lista nueva</option></select></label>
    {v.lista === 'nueva' && <><label>Nombre (opcional)<input maxLength={40} value={v.lista_nombre ?? ''} onChange={ev => cambiar({ ...v, lista_nombre: ev.target.value })} placeholder="Carnicería" autoComplete="off" /></label>
      <label>Día<input type="date" min={e.hoy} value={v.lista_fecha ?? ''} onChange={ev => cambiar({ ...v, lista_fecha: ev.target.value })} /></label></>}</>
}

export function AgregarProductos({ alTerminar, lista = '' }: { alTerminar?: () => void; lista?: string }) {
  const { e, hacer, avisar } = useCasa(); const c = e.compras
  const [filas, setFilas] = useState<Fila[]>([VACIA]); const [destino, setDestino] = useState<Destino>({ lista }); const [oye, setOye] = useState(false)
  // Siempre queda un renglón vacío abajo para seguir anotando.
  const poner = (fs: Fila[]) => setFilas(fs[fs.length - 1]?.nombre.trim() ? [...fs, VACIA] : fs.length ? fs : [VACIA])
  // Se vacía al enviar, no al recibir la respuesta: así no se borra lo que ya se esté escribiendo. Si falla, vuelve.
  const mandar = async (items: Nuevo[]) => {
    const antes = filas.filter(f => f.nombre.trim()), d = destino; setFilas([VACIA]); setDestino({ lista })
    if ((await hacer('agregar_compra', { items, ...d })).ok) alTerminar?.()
    else { setFilas(ya => [...antes, ...ya.filter(f => f.nombre.trim()), VACIA]); setDestino(d) }
  }
  const nuevo = (f: Fila): Nuevo => ({ nombre: f.nombre.trim(), cantidad: f.cantidad.trim(), unidad: f.unidad.trim(), rubro: rubroDe(f.nombre), basico: esBasico(f.nombre) })
  const agregar = () => {
    const llenas = filas.filter(f => f.nombre.trim() || f.cantidad.trim() || f.unidad.trim())
    if (!llenas.length) { avisar('Escribí qué falta comprar'); return }
    if (llenas.some(f => !f.nombre.trim())) { avisar('A un renglón le falta el producto'); return }
    void mandar(llenas.map(nuevo))
  }
  const dictar = () => {
    const r = new Reconocer!(); r.lang = 'es-AR'; setOye(true)
    r.onresult = ev => { // Lo dictado llena los renglones, para revisarlo antes de agregar.
      const oido = leerProductos(ev.results[0][0].transcript, [...c.frecuentes, ...c.items.map(i => i.nombre), ...c.comidas.flatMap(x => x.ingredientes.map(i => i.nombre))])
      poner([...filas.filter(f => f.nombre.trim()), ...oido.map(x => ({ nombre: x.nombre, cantidad: x.cantidad ?? '', unidad: x.unidad ?? '' }))]) }
    r.onerror = () => avisar('No te escuché bien. Probá de nuevo o escribilo'); r.onend = () => setOye(false); r.start()
  }
  return <form className="agregar" onSubmit={ev => { ev.preventDefault(); agregar() }}><h2>¿Qué falta?</h2>
    <div className="renglones"><Titulos />{filas.map((f, i) => { const campo = (k: keyof Fila, t: string, largo: number, mas = {}) => <input aria-label={`${t} ${i + 1}`} value={f[k]} maxLength={largo} autoComplete="off" onChange={ev => poner(filas.map((x, j) => j === i ? { ...x, [k]: ev.target.value } : x))} {...mas} />
      return <div className="renglon" key={i}>{campo('nombre', 'Producto', 60)}{campo('cantidad', 'Cantidad', 90, { autoCorrect: 'off' })}{campo('unidad', 'Unidad', 40, { list: 'unidades', autoCapitalize: 'none' })}</div> })}</div>
    <ElegirLista v={destino} cambiar={setDestino} />
    <datalist id="unidades">{UNIDADES.map(u => <option key={u} value={u} />)}</datalist>
    <div className="fila"><button className="boton principal">Agregar</button>{Reconocer && <Boton onClick={dictar} disabled={oye}>{oye ? 'Te escucho…' : 'Dictar'}</Boton>}</div>
    {c.frecuentes.length > 0 && !filas[0].nombre && <div className="fichas">{c.frecuentes.map(n => <button type="button" key={n} onClick={() => mandar([nuevo({ ...VACIA, nombre: n })])}>{n}</button>)}</div>}
  </form>
}

/** Lo que se compró sin internet todavía figura en la lista: no se muestra de nuevo. */
const yaComprados = () => leer<{ accion: string; datos: { comprados?: string[] } }[]>('cola', []).filter(x => x.accion === 'compra_hecha').flatMap(x => x.datos.comprados ?? [])
/** Los productos de una lista. Sin nombre de lista, los de la general. */
const deLista = (items: Item[], lista: string) => items.filter(i => (i.lista_id ?? '') === lista && !yaComprados().includes(i.id))

function CompraHecha({ lista = '', comprados, alTerminar }: { lista?: string; comprados?: Item[]; alTerminar?: () => void }) {
  const { e, hacer, hoja, avisar } = useCasa(); const c = { ...e.compras, items: deLista(e.compras.items, lista) }
  const [no, setNo] = useState<string[]>([]); const [total, setTotal] = useState(''); const [negocio, setNegocio] = useState(''); const [l, setL] = useState<Leido | null>(null)
  const faltan = comprados ? c.items.length - comprados.length : 0
  const listo = async () => {
    const n = total ? leerImporte(total) : null
    if (total && !n) { avisar('No entendí el total. Escribilo así: 32500'); return }
    hoja(null); const r = await hacer('compra_hecha', { lista, ...(comprados ? { comprados: comprados.map(i => i.id) } : { faltaron: no }), total: n, negocio, precios: l ? preciosDe(l) : undefined }); if (r.ok) alTerminar?.()
  }
  return <><h2>{comprados ? 'Finalizar compra' : '¿Compraron todo?'}</h2>{lista && <p className="ayuda">{titulo(c.listas?.find(l => l.id === lista))}</p>}
    {comprados && <p>{comprados.length === 1 ? 'Compraste 1 producto' : `Compraste ${comprados.length} productos`}. {faltan ? `${faltan === 1 ? 'Queda 1' : `Quedan ${faltan}`} en la lista para otro momento.` : 'No falta nada.'}</p>}
    <Boton tipo="principal" onClick={listo}>{comprados ? 'Finalizar' : no.length ? 'Listo, menos lo marcado' : 'Sí, listo'}</Boton>
    {!comprados && c.items.length > 0 && <details><summary>Algo no había</summary>{c.items.map(i => <label className="si" key={i.id}><input type="checkbox" checked={no.includes(i.id)} onChange={() => setNo(no.includes(i.id) ? no.filter(x => x !== i.id) : [...no, i.id])} /> {[i.nombre, cuanto(i)].filter(Boolean).join(' · ')}</label>)}</details>}
    <details><summary>Anotar cuánto fue (opcional)</summary><LeerTicket comprados={(comprados ?? c.items).map(i => i.nombre)} alLeer={x => { setL(x); if (x.total) setTotal(x.total); if (x.negocio) setNegocio(x.negocio) }} />{l && <Revisar l={l} cambiar={setL} />}<label>Total en pesos<input inputMode="decimal" value={total} onChange={ev => setTotal(ev.target.value)} /></label>
      <label>Negocio<input value={negocio} list="negocios" onChange={ev => setNegocio(ev.target.value)} /></label><datalist id="negocios">{c.negocios.map(n => <option key={n} value={n} />)}</datalist></details>
    <Boton tipo="texto" onClick={() => hoja(null)}>Volver</Boton></>
}

type Mudanza = { items: Item[]; destino: Destino; nombre?: string }
/** Pasa productos a una lista. Los repetidos se suman; si no se pueden sumar, le pregunta a quien está cambiando. */
function useMudar() {
  const { e, hacer, hoja } = useCasa()
  return async (m: Mudanza) => {
    const rep = m.destino.lista === 'nueva' ? [] : repetidos(m.items, deLista(e.compras.items, m.destino.lista)), sumas: Suma[] = [], dudas: typeof rep = []
    for (const { a, b } of rep) { const s = sumarCantidad(a, b); if (s) sumas.push(suma(a, b, s)); else dudas.push({ a, b }) }
    const enviar = async (mas: Suma[]) => { if ((await hacer('mover_compra', { items: m.items.map(i => i.id), sumas: [...sumas, ...mas], ...m.destino, ...(m.nombre == null ? {} : { nombre_lista: m.nombre }) })).ok) hoja(null) }
    if (dudas.length) hoja(<Dudas dudas={dudas} listo={enviar} />); else await enviar([])
  }
}
function Dudas({ dudas, listo }: { dudas: { a: Item; b: Item }[]; listo: (s: Suma[]) => Promise<void> }) {
  const { hoja, avisar } = useCasa(); const [el, setEl] = useState<Record<string, number>>({}); const [otra, setOtra] = useState<Record<string, { cantidad: string; unidad: string }>>({})
  return <form onSubmit={async ev => { ev.preventDefault()
    if (dudas.some(({ a }) => el[a.id] == null || (el[a.id] < 0 && !otra[a.id]?.cantidad.trim()))) { avisar('Falta elegir la cantidad de algún producto'); return }
    await listo(dudas.map(({ a, b }) => suma(a, b, el[a.id] < 0 ? otra[a.id] : opciones(a, b)[el[a.id]]))) }}>
    <h2>¿Cuánto llevamos?</h2><p className="ayuda">Están en las dos listas y no se pueden sumar solos.</p>
    {dudas.map(({ a, b }) => <fieldset key={a.id}><legend>{b.nombre}</legend><p className="ayuda">{cuanto(a) || 'Sin cantidad'} en una lista y {cuanto(b) || 'sin cantidad'} en la otra</p>
      {opciones(a, b).map((o, n) => <label className="si" key={n}><input type="radio" name={a.id} checked={el[a.id] === n} onChange={() => setEl({ ...el, [a.id]: n })} /> {o.texto}</label>)}
      <label className="si"><input type="radio" name={a.id} checked={el[a.id] === -1} onChange={() => setEl({ ...el, [a.id]: -1 })} /> Otra cantidad</label>
      {el[a.id] === -1 && <div className="fila">{(['cantidad', 'unidad'] as const).map(k => <label key={k}>{mayus(k)}<input maxLength={40} autoComplete="off" value={otra[a.id]?.[k] ?? ''} onChange={ev => setOtra({ ...otra, [a.id]: { ...(otra[a.id] ?? { cantidad: '', unidad: '' }), [k]: ev.target.value } })} /></label>)}</div>}</fieldset>)}
    <button className="boton principal">Guardar</button><Boton tipo="texto" onClick={() => hoja(null)}>Volver</Boton></form>
}
/** Ya hay otra lista ese día: juntarlas en una o dejar las dos. */
function MismoDia({ otras, items, nombre, separadas }: { otras: ListaCompra[]; items: Item[]; nombre: string; separadas: () => Promise<unknown> }) {
  const { e, hoja } = useCasa(), mudar = useMudar()
  const juntas = (l: ListaCompra) => { const t = [l.nombre, nombre.trim()].filter(Boolean).filter((x, i, xs) => xs.findIndex(y => y!.toLowerCase() === x!.toLowerCase()) === i).join(' y '); return t.length > 40 ? l.nombre ?? '' : t }
  return <><h2>Ese día ya hay otra lista</h2>{otras.map(l => { const n = repetidos(items, deLista(e.compras.items, l.id)).length
    return <div className="pregunta" key={l.id}><p>{titulo(l)}{n > 0 && ` · ${n} ${n === 1 ? 'producto repetido' : 'productos repetidos'}`}</p>
      <Boton tipo="principal" onClick={() => mudar({ items, destino: { lista: l.id }, nombre: juntas(l) })}>{otras.length > 1 ? `Juntar con ${l.nombre ?? 'esta'}` : 'Juntarlas en una sola'}</Boton></div> })}
    <p className="ayuda">Si las juntás, lo repetido aparece una sola vez, con las cantidades sumadas.</p>
    <Boton onClick={separadas}>Dejarlas separadas</Boton><Boton tipo="texto" onClick={() => hoja(null)}>Volver</Boton></>
}

/** Pasa productos, o la lista entera, a otra lista: una que ya existe o una nueva. */
function Pasar({ lista }: { lista: string }) {
  const { e, hoja, avisar } = useCasa(), mudar = useMudar(); const xs = deLista(e.compras.items, lista)
  const [si, setSi] = useState<string[]>([]); const [destino, setDestino] = useState<Destino>({ lista: 'nueva' })
  return <form onSubmit={async ev => { ev.preventDefault(); if (!si.length) { avisar('Marcá qué productos'); return }
    const items = xs.filter(i => si.includes(i.id)), otras = destino.lista === 'nueva' && destino.lista_fecha ? e.compras.listas?.filter(l => l.id !== lista && l.fecha === destino.lista_fecha) ?? [] : []
    if (otras.length) hoja(<MismoDia otras={otras} items={items} nombre={destino.lista_nombre ?? ''} separadas={() => mudar({ items, destino })} />); else await mudar({ items, destino }) }}><h2>Pasar a otra lista</h2>
    <ElegirLista v={destino} cambiar={setDestino} menos={lista} etiqueta="A qué lista" />
    <label className="si"><input type="checkbox" checked={si.length === xs.length} onChange={() => setSi(si.length === xs.length ? [] : xs.map(i => i.id))} /> <strong>Toda la lista</strong></label>
    {xs.map(i => <label className="si" key={i.id}><input type="checkbox" checked={si.includes(i.id)} onChange={() => setSi(si.includes(i.id) ? si.filter(x => x !== i.id) : [...si, i.id])} /> {[i.nombre, cuanto(i)].filter(Boolean).join(' · ')}</label>)}
    <button className="boton principal">Pasar</button><Boton tipo="texto" onClick={() => hoja(null)}>Volver</Boton></form>
}
function EditarLista({ l }: { l: ListaCompra }) {
  const { e, hacer, hoja } = useCasa()
  return <form onSubmit={async ev => { ev.preventDefault()
    const d = Object.fromEntries(new FormData(ev.currentTarget)) as { nombre: string; fecha: string }, guardar = async () => { if ((await hacer('editar_lista', { ...d, lista: l.id })).ok) hoja(null) }
    const otras = d.fecha && d.fecha !== l.fecha ? e.compras.listas?.filter(x => x.id !== l.id && x.fecha === d.fecha) ?? [] : []
    if (otras.length) hoja(<MismoDia otras={otras} items={deLista(e.compras.items, l.id)} nombre={d.nombre} separadas={guardar} />); else await guardar() }}><h2>Cambiar la lista</h2>
    <label>Nombre (opcional)<input name="nombre" maxLength={40} defaultValue={l.nombre ?? ''} autoComplete="off" /></label>
    <label>Día<input name="fecha" type="date" min={l.fecha && l.fecha < e.hoy ? l.fecha : e.hoy} defaultValue={l.fecha ?? ''} /></label>
    <button className="boton principal">Guardar</button><Boton tipo="texto" onClick={() => hoja(null)}>Volver</Boton></form>
}

function DetalleItem({ i }: { i: Item }) {
  const { e, hacer, hoja, nombre } = useCasa(), mudar = useMudar(); const [destino, setDestino] = useState<Destino>({ lista: i.lista_id ?? '' })
  return <><h2>{i.nombre}</h2><p className="ayuda">{i.motivo ?? `Lo agregó ${nombre(i.por)}`}</p>
    <form onSubmit={async ev => { ev.preventDefault(); const d = Object.fromEntries(new FormData(ev.currentTarget)) as Fila
      // Si en la otra lista ya está el mismo producto, primero se guarda lo escrito y después se suman.
      const choca = destino.lista !== (i.lista_id ?? '') && destino.lista !== 'nueva' && d.nombre.trim() === i.nombre && repetidos([i], deLista(e.compras.items, destino.lista)).length > 0, c = d.cantidad.trim(), u = d.unidad.trim()
      if (choca) { if ((c !== (i.cantidad ?? '') || u !== (i.unidad ?? '')) && !(await hacer('editar_compra', { nombre: d.nombre, cantidad: c, unidad: u, item: i.id, rubro: rubroDe(d.nombre), basico: esBasico(d.nombre) })).ok) return
        await mudar({ items: [{ ...i, cantidad: c || null, unidad: u || null }], destino }); return }
      if ((await hacer('editar_compra', { nombre: d.nombre, cantidad: d.cantidad, unidad: d.unidad, ...destino, item: i.id, rubro: rubroDe(d.nombre), basico: esBasico(d.nombre) })).ok) hoja(null) }}>
      <label>Producto<input name="nombre" required maxLength={60} defaultValue={i.nombre} /></label>
      <div className="fila"><label>Cantidad<input name="cantidad" maxLength={90} defaultValue={i.cantidad ?? ''} autoComplete="off" /></label><label>Unidad<input name="unidad" maxLength={40} defaultValue={i.unidad ?? ''} list="unidades" autoComplete="off" autoCapitalize="none" /></label></div>
      <ElegirLista v={destino} cambiar={setDestino} />
      <button className="boton principal">Guardar</button></form>
    <Boton onClick={() => { hoja(null); return hacer('sacar_compra', { item: i.id }) }}>Sacar de la lista</Boton>
    <label>Está en<select value={i.rubro} onChange={ev => { hoja(null); void hacer('cambiar_rubro', { producto: i.producto, rubro: ev.target.value }) }}>{TODOS_LOS_RUBROS.map(r => <option key={r}>{r}</option>)}</select></label>
    <Boton tipo="texto" onClick={() => hoja(null)}>Volver</Boton></>
}

function Comida({ id }: { id?: string }) {
  const { e, hacer, hoja } = useCasa(); const c = e.compras.comidas.find(x => x.id === id)
  const [n, setN] = useState(c?.nombre ?? ''); const [ing, setIng] = useState(c?.ingredientes.map(i => [i.cantidad, i.nombre].filter(Boolean).join(' ')).join('\n') ?? '')
  return <form onSubmit={ev => { ev.preventDefault(); hoja(null); void hacer('guardar_comida', { id, nombre: n, ingredientes: leerProductos(ing).map(x => ({ ...x, cantidad: cuanto(x) })) }) }}><h2>{c ? c.nombre : 'Comida nueva'}</h2>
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

/** Los tildes guardados sin internet, que todavía no se enviaron. */
const porEnviar = () => Object.fromEntries(leer<{ accion: string; datos: { items: string[]; si: boolean } }[]>('cola', []).filter(x => x.accion === 'tildar').flatMap(x => x.datos.items.map(i => [i, x.datos.si] as const)))
const enCarrito = (items: Item[]) => { const q = porEnviar(); return items.filter(i => q[i.id] ?? !!i.carrito_por) }
let envio: Promise<unknown> = Promise.resolve() // de a uno y en orden, para que tildar y destildar rápido no se cruce
const empezar = (lista: string) => guardar('comprando', lista)
function Comprando({ lista, salir }: { lista: string; salir: () => void }) {
  const { e, hacer, hoja, avisar, nombre } = useCasa(); const items = deLista(e.compras.items, lista), clave = `carrito:${lista}`
  // El tilde se ve al tocarlo; cuando el servidor lo confirma, vale lo que ven todos.
  const [mios, setMios] = useState<Record<string, { si: boolean; n: number }>>({}); const puestos = enCarrito(items).map(i => i.id), ids = items.filter(i => mios[i.id]?.si ?? puestos.includes(i.id)).map(i => i.id)
  const en = items.filter(i => ids.includes(i.id)), faltan = items.filter(i => !ids.includes(i.id))
  const tildar = (id: string) => {
    const si = !ids.includes(id), n = Date.now() + Math.random(); setMios(m => ({ ...m, [id]: { si, n } }))
    envio = envio.then(() => hacer('tildar', { items: [id], si })).finally(() => setMios(m => m[id]?.n === n ? Object.fromEntries(Object.entries(m).filter(([k]) => k !== id)) : m))
  }
  useEffect(() => { const viejos = leer<string[]>(clave, []); if (viejos.length) { guardar(clave, []); void hacer('tildar', { items: viejos, si: true }) } }, []) // eslint-disable-line -- tildes de la versión anterior
  const fila = (i: Item) => <li key={i.id}><label className="tilde"><input type="checkbox" checked={ids.includes(i.id)} onChange={() => tildar(i.id)} /><span className="renglon"><span>{i.nombre}{i.carrito_por && i.carrito_por !== e.yo.id && ids.includes(i.id) && <small>{nombre(i.carrito_por)}</small>}</span><span>{cuanto(i)}</span></span></label></li>
  const rubros = [...new Set([...TODOS_LOS_RUBROS, ...faltan.map(i => i.rubro)])].filter(r => faltan.some(i => i.rubro === r))
  return <><article className="tarjeta compra"><header><h2>{titulo(e.compras.listas?.find(l => l.id === lista))}</h2><p>{faltan.length ? `${faltan.length === 1 ? 'Falta 1' : `Faltan ${faltan.length}`} de ${items.length}` : items.length ? 'Ya está todo en el carrito' : 'La lista está vacía'}</p></header>
      {rubros.map(r => <section key={r}><h3>{r}</h3><ul className="lista">{faltan.filter(i => i.rubro === r).map(fila)}</ul></section>)}</article>
    {en.length > 0 && <article className="tarjeta compra carrito"><h2>En el carrito · {en.length}</h2><ul className="lista">{en.map(fila)}</ul></article>}
    {items.length > 0 && <Boton tipo="principal" onClick={() => en.length ? hoja(<CompraHecha lista={lista} comprados={en} alTerminar={salir} />) : avisar('Tildá primero lo que ya pusiste en el carrito')}>Finalizar compra</Boton>}
    <Boton tipo="texto" onClick={salir}>Volver a la lista</Boton></>
}

function Lista({ lista, sola, comprar }: { lista: string; sola: boolean; comprar: () => void }) {
  const { e, hacer, hoja, nombre } = useCasa(); const c = e.compras, items = deLista(c.items, lista), l = c.listas?.find(x => x.id === lista), puestos = enCarrito(items)
  const rubros = [...new Set([...TODOS_LOS_RUBROS, ...items.map(i => i.rubro)])].filter(r => items.some(i => i.rubro === r))
  if (!items.length) return <article className="tarjeta compra"><h2>Lista</h2><p>La lista está vacía.</p></article>
  return <article className="tarjeta compra" id={lista ? `lista:${lista}` : 'lista'}><header><h2>{sola && !l ? 'Lista' : titulo(l)} · {items.length}</h2>
      {l ? l.fecha && l.fecha < e.hoy && <p className="urgente">Ya pasó el día</p> : <p>{c.turno ? c.turno === e.yo.id ? 'Comprás vos' : `Compra ${nombre(c.turno)}` : 'Todavía no se anotó nadie'}</p>}
      {puestos.length > 0 && <p><strong>Comprando ahora · {puestos.length} de {items.length} en el carrito</strong></p>}</header>
    <Titulos />
    {rubros.map(r => <section key={r}><h3>{r}</h3><ul className="lista">{items.filter(i => i.rubro === r).map(i => <li key={i.id}><button className="item" onClick={() => hoja(<DetalleItem i={i} />)}>
      <span className={`renglon ${puestos.includes(i) ? 'puesto' : ''}`}><span>{i.nombre}</span><span>{i.cantidad}</span><span>{i.unidad}</span></span><small>{puestos.includes(i) ? `✓ En el carrito${i.carrito_por ? ` de ${nombre(i.carrito_por)}` : ''}` : i.no_habia ? 'No había la última vez' : i.motivo ?? `Lo agregó ${nombre(i.por)}`} · <u>Editar</u></small></button></li>)}</ul></section>)}
    <Boton tipo="principal" onClick={comprar}>Hacer compras</Boton>
    <Boton onClick={() => hoja(<CompraHecha lista={lista} />)}>Compra hecha</Boton>
    {l && <Boton onClick={() => hoja(<EditarLista l={l} />)}>Cambiar nombre o día</Boton>}
    <Boton onClick={() => hoja(<Pasar lista={lista} />)}>{l ? 'Pasar a otra lista' : 'Ponerle fecha o separar'}</Boton>
    {l && <Boton onClick={() => hoja(<><AgregarProductos lista={lista} alTerminar={() => hoja(null)} /><Boton tipo="texto" onClick={() => hoja(null)}>Volver</Boton></>)}>Agregar a esta lista</Boton>}
    {!lista && !c.turno && <Boton onClick={() => hacer('compro_yo')}>Compro yo</Boton>}
    <Boton onClick={() => hoja(<CompraOnline items={items} />)}>Comprar por internet</Boton></article>
}

export function Compras() {
  const { e, hacer, hoja, nombre, ir } = useCasa(); const c = e.compras; const [en, setEn] = useState<string | null>(() => leer('comprando', null))
  const enCola = leer<{ accion: string; datos: { items?: Nuevo[] } }[]>('cola', []).filter(x => x.accion === 'agregar_compra').flatMap(x => x.datos.items ?? [])
  const listas = [...(c.listas ?? []).map(l => l.id), ...deLista(c.items, '').length ? [''] : []]
  const sumar = (s: Sugerencia[]) => hacer('agregar_compra', { items: s.map(x => ({ producto: x.producto, cantidad: x.cantidad, unidad: x.unidad, origen: x.origen, motivo: x.motivo })) })
  const mes = c.compras.filter(x => diaDe(x.en).startsWith(e.hoy.slice(0, 7))), gasto = mes.reduce((t, x) => t + Number(x.total ?? 0), 0)
  if (en != null) return <Comprando lista={en} salir={() => { guardar('comprando', null); setEn(null); scrollTo(0, 0) }} />
  return <>
    <article className="tarjeta"><AgregarProductos /></article>
    {c.sugerencias.length > 0 && <article className="tarjeta" id="sugerencias"><header><h2>Quizás haga falta</h2></header>
      <ul className="lista">{c.sugerencias.map(s => <li key={s.producto} className="sugerido"><span>{s.nombre}{cuanto(s) && ` · ${cuanto(s)}`}<small>{s.motivo}</small></span>
        <Boton tipo="chico" nombre={`Agregar ${s.nombre}`} onClick={() => sumar([s])}>Agregar</Boton><Boton tipo="chico" nombre={`Ya hay ${s.nombre}`} onClick={() => hacer('callar_sugerencia', { producto: s.producto })}>Ya hay</Boton></li>)}</ul>
      {c.sugerencias.length > 1 && <Boton onClick={() => sumar(c.sugerencias)}>Agregar todo</Boton>}</article>}
    {enCola.length > 0 && <article className="tarjeta compra"><h2>Sin enviar</h2><ul className="lista">{enCola.map((x, i) => <li key={i}><span className="renglon"><span>{x.nombre}</span><span>{x.cantidad}</span><span>{x.unidad}</span></span><small>Se envía cuando vuelva internet</small></li>)}</ul></article>}
    {(listas.length ? listas : ['']).map(l => <Lista key={l} lista={l} sola={listas.length < 2} comprar={() => { empezar(l); setEn(l); scrollTo(0, 0) }} />)}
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
  const { e, hacer, ir } = useCasa(); const c = e.compras
  const d = diasEntre(c.semana, e.hoy) // 0 = jueves, 1 = viernes, 2 = sábado…
  const n = deLista(c.items, '').length // las listas con fecha van en su día de la agenda
  if (!n || c.hecha) return null
  if (c.turno === e.yo.id) return <article className="tarjeta" id={`compras:${c.semana}`}><header><h2>Te toca comprar</h2><p>{n} {n === 1 ? 'producto' : 'productos'} en la lista</p></header>
    <Boton tipo="principal" onClick={() => { empezar(''); ir('compras') }}>Hacer compras</Boton><Boton onClick={() => ir('compras')}>Ver la lista</Boton></article>
  if (c.turno || !e.yo.avisa_compras) return null
  return <article className="tarjeta" id={`compras:${c.semana}`}><header><h2>{d <= 3 ? '¿Quién compra este fin de semana?' : 'Falta hacer la compra'}</h2><p>{n} {n === 1 ? 'producto' : 'productos'} en la lista</p></header>
    <Boton tipo="principal" onClick={() => hacer('compro_yo')}>Compro yo</Boton><Boton onClick={() => ir('compras')}>Ver la lista</Boton></article>
}
