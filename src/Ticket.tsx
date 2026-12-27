import { useState } from 'react'
import { supa } from './api'
import { Boton, useCasa } from './casa'
import type { Panel } from './calculos'
import { rubroDe } from './productos'
import { leerQr, leerTicket, proponerNombre } from './ticket'
import { fechaTxt, leerImporte } from './util'

type Fila = { texto: string; nombre: string; importe: string; cantidad: number; unidad: string | null; va: boolean }
export type Leido = { total: string; negocio: string; filas: Fila[]; fecha: string | null; qr: boolean }

/** Todo pasa en el celular: la foto no se sube a ningún lado. */
async function leerFoto(f: File, avance: (t: string) => void) {
  const img = await createImageBitmap(f, { imageOrientation: 'from-image' }), k = Math.min(1, 2200 / Math.max(img.width, img.height)), c = document.createElement('canvas')
  c.width = Math.round(img.width * k); c.height = Math.round(img.height * k)
  const x = c.getContext('2d', { willReadFrequently: true })!; x.filter = 'grayscale(1) contrast(1.3)'; x.drawImage(img, 0, 0, c.width, c.height)
  const d = x.getImageData(0, 0, c.width, c.height), { default: jsQR } = await import('jsqr'), qr = leerQr(jsQR(d.data, d.width, d.height)?.data ?? '')
  const { createWorker, OEM } = await import('tesseract.js')
  const w = await createWorker('spa', OEM.LSTM_ONLY, { workerPath: '/ocr/worker.min.js', corePath: '/ocr', langPath: '/ocr', workerBlobURL: false, logger: m => { if (m.status === 'recognizing text') avance(`Leyendo… ${Math.round(m.progress * 100)} %`) } })
  try { return { qr, ...leerTicket((await w.recognize(c)).data.text) } } finally { await w.terminate() }
}

export function LeerTicket({ comprados, alLeer }: { comprados: string[]; alLeer: (l: Leido) => void }) {
  const { avisar } = useCasa(); const [t, setT] = useState('')
  const leer = async (f?: File) => {
    if (!f) return
    setT('Preparando…')
    try {
      const [r, { data }] = await Promise.all([leerFoto(f, setT), supa.rpc('datos_panel')]), alias = (data as Panel | null)?.alias ?? {}
      const total = r.qr?.total ?? r.total
      if (total == null && !r.renglones.length) { avisar('No se pudo leer. Probá con más luz, o escribí solo el total'); return }
      alLeer({ total: total ? String(total).replace('.', ',') : '', negocio: r.negocio ?? '', fecha: r.qr?.fecha ?? r.fecha, qr: !!r.qr, filas: r.renglones.map(x => ({ ...x, nombre: proponerNombre(x.texto, alias, comprados), importe: String(x.importe).replace('.', ','), va: true })) })
    } catch (x) { console.error(x); avisar('No se pudo leer la foto. Escribí solo el total') } finally { setT('') }
  }
  return <label className={`boton ${t ? 'espera' : ''}`}>{t || 'Sacar foto al ticket'}<input className="oculto" type="file" accept="image/*" capture="environment" disabled={!!t} onChange={ev => { void leer(ev.target.files?.[0]); ev.target.value = '' }} /></label>
}
export const preciosDe = (l: Leido | null) => l?.filas.flatMap(f => { const n = leerImporte(f.importe); return f.va && n && f.nombre.trim() ? [{ nombre: f.nombre, rubro: rubroDe(f.nombre), texto: f.texto, importe: n, cantidad: f.cantidad, unidad: f.unidad }] : [] }) ?? []

export function Revisar({ l, cambiar }: { l: Leido; cambiar: (l: Leido) => void }) {
  const { e } = useCasa(); const poner = (i: number, x: Partial<Fila>) => cambiar({ ...l, filas: l.filas.map((f, j) => j === i ? { ...f, ...x } : f) })
  return <><p className="ayuda">{l.qr ? 'El total salió del código del ticket. ' : 'Revisá el total. '}{l.fecha && l.fecha !== e.hoy && `El ticket dice ${fechaTxt(l.fecha)}. `}{l.filas.length ? 'Destildá lo que esté mal leído.' : 'No se pudieron leer los productos: se guarda solo el total.'}</p>
    {l.filas.length > 0 && <ul className="lista renglones">{l.filas.map((f, i) => <li key={i}><label className="si"><input type="checkbox" checked={f.va} aria-label={`Guardar ${f.texto}`} onChange={ev => poner(i, { va: ev.target.checked })} /></label>
      <span><input aria-label={`Producto: ${f.texto}`} value={f.nombre} onChange={ev => poner(i, { nombre: ev.target.value })} /><small>{f.texto}{f.cantidad !== 1 && ` · ${String(f.cantidad).replace('.', ',')} ${f.unidad ?? 'unidades'}`}</small></span>
      <input aria-label={`Importe: ${f.texto}`} inputMode="decimal" value={f.importe} onChange={ev => poner(i, { importe: ev.target.value })} /></li>)}</ul>}</>
}
/** Agrega el ticket a una compra que ya estaba registrada. */
export function TicketDe({ compra, total, negocio }: { compra: string; total: number | null; negocio: string | null }) {
  const { hacer, hoja, avisar, e } = useCasa(); const [l, setL] = useState<Leido>({ total: total ? String(total) : '', negocio: negocio ?? '', filas: [], fecha: null, qr: false }); const [leido, setLeido] = useState(false)
  return <><h2>Ticket de la compra</h2><LeerTicket comprados={[]} alLeer={x => { setLeido(true); setL({ ...x, negocio: x.negocio || l.negocio, total: x.total || l.total }) }} />
    {leido && <Revisar l={l} cambiar={setL} />}
    <label>Total en pesos<input inputMode="decimal" value={l.total} onChange={ev => setL({ ...l, total: ev.target.value })} /></label>
    <label>Negocio<input list="negocios2" value={l.negocio} onChange={ev => setL({ ...l, negocio: ev.target.value })} /></label><datalist id="negocios2">{e.compras.negocios.map(n => <option key={n} value={n} />)}</datalist>
    <Boton tipo="principal" onClick={() => { const n = leerImporte(l.total); if (l.total && !n) { avisar('No entendí el total. Escribilo así: 32500'); return } hoja(null); return hacer('guardar_ticket', { compra, total: n, negocio: l.negocio, precios: preciosDe(l) }) }}>Guardar</Boton>
    <Boton tipo="texto" onClick={() => hoja(null)}>Volver</Boton></>
}
