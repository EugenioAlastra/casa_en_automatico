import { useState } from 'react'
import { guardar, leer, toque, type Concepto, type Pago } from './api'
import { Boton, useCasa } from './casa'
import { cuandoVence, diasEntre, frasePago, leerImporte, mesTxt, pesos } from './util'

export function PedirImporte({ titulo, inicial, boton, omitir, listo }: { titulo: string; inicial?: number | null; boton: string; omitir?: string; listo: (n: number | null) => unknown }) {
  const { hoja } = useCasa()
  const [t, setT] = useState(inicial != null ? String(Math.round(inicial)) : '')
  const n = leerImporte(t)
  return <form onSubmit={ev => { ev.preventDefault(); if (n) { hoja(null); void listo(n) } }}>
    <h2>{titulo}</h2>
    <label>Importe en pesos<input inputMode="decimal" autoFocus value={t} onChange={ev => setT(ev.target.value)} /></label>
    <p className="grande" aria-live="polite">{n ? pesos(n) : t ? 'Escribí solo números' : ' '}</p>
    <button className="boton principal" disabled={!n}>{boton}</button>
    {omitir && <Boton onClick={() => { hoja(null); return listo(null) }}>{omitir}</Boton>}
    <Boton tipo="texto" onClick={() => hoja(null)}>Volver</Boton>
  </form>
}

export function TarjetaPago({ p }: { p: Pago }) {
  const casa = useCasa(); const { e, hacer, avisar, hoja } = casa
  const c: Concepto = casa.concepto(p.concepto_id)
  const [salio, setSalio] = useState(() => leer<Record<string, string>>('salio', {})[p.id] === e.hoy)
  const marcarSalida = (v: boolean) => { const s = leer<Record<string, string>>('salio', {}); if (v) s[p.id] = e.hoy; else delete s[p.id]; guardar('salio', s); setSalio(v) }
  const faltan = diasEntre(e.hoy, p.vence)
  const urgente = faltan <= 0 && !p.vence_estimado && c.id !== 'camion'
  const sube = p.importe && p.importe_anterior ? Math.round((p.importe / p.importe_anterior - 1) * 100) : 0

  const copiar = async (texto: string, que: string) => {
    try { await navigator.clipboard.writeText(texto); avisar(`${que} copiado`); return true }
    catch { hoja(<><h2>Copialo a mano</h2><p className="copiable">{texto}</p><Boton onClick={() => hoja(null)}>Volver</Boton></>); return false }
  }
  const boleta = c.tipo === 'transferencia' && c.importe_fijo === false // el importe viene en la boleta
  const varia = (c.tipo === 'aprobacion' || c.tipo === 'debito' || boleta) && !p.importe_confirmado // la cuota cambia todos los meses
  const ultima = varia && p.importe != null && <p>La última fue de {pesos(p.importe)}. Esta puede ser distinta.</p>
  const pagado = (accion = 'pagado') => {
    const fin = async (n: number | null) => { const r = await hacer(accion, n ? { pago: p.id, importe: n } : { pago: p.id }); if (r.ok) marcarSalida(false) }
    if (p.importe == null || varia) hoja(<PedirImporte titulo={varia ? '¿De cuánto fue este mes?' : '¿Cuánto fue?'} boton="Guardar" omitir="No me acuerdo" listo={fin} />)
    else return fin(null)
  }
  // Un mismo correo puede traer dos facturas: se pueden pagar juntas.
  const otra = c.tipo === 'factura' && !p.vence_estimado ? e.pagos.find(q => q.concepto_id === c.id && q.estado === 'pendiente' && !q.vence_estimado && q.vence > p.vence) : undefined
  const lasDos = async () => {
    const pasos = [p, otra!], sigue = async (i: number): Promise<void> => { const q = pasos[i]; if (!q) { marcarSalida(false); return }
      const fin = async (n: number | null) => { if ((await hacer('pagado', n ? { pago: q.id, importe: n } : { pago: q.id })).ok) await sigue(i + 1) }
      if (q.importe == null) hoja(<PedirImporte key={q.id} titulo={`¿Cuánto fue la de ${mesTxt(q.vence)}?`} boton="Guardar" omitir="No me acuerdo" listo={fin} />); else await fin(null) }
    await sigue(0)
  }
  const cambiar = () => hoja(<PedirImporte titulo={`Importe nuevo: ${c.nombre}`} inicial={p.importe} boton="Guardar" listo={n => boleta ? hacer('poner_importe', { pago: p.id, importe: n }) : hacer('cambiar_importe', { concepto: c.id, importe: n })} />)
  const pagar = async () => {
    toque('pagar'); void hacer('abrio_pago', { pago: p.id })
    if (p.enlace) { marcarSalida(true); window.open(p.enlace, '_blank', 'noopener'); return }
    if (c.pagina) { if (!c.cliente || await copiar(c.cliente, 'Número')) { marcarSalida(true); window.open(c.pagina, '_blank', 'noopener') } return }
    const transferir = async (n: number) => { if (await copiar(frasePago(n, c.alias!), 'Texto')) { marcarSalida(true); window.open(e.url_mercado_pago, '_blank', 'noopener') } }
    if (varia) return hoja(<PedirImporte titulo="¿Cuánto dice la boleta?" boton="Seguir a Mercado Pago" listo={n => { void hacer('poner_importe', { pago: p.id, importe: n }); return transferir(n!) }} />)
    await transferir(p.importe!)
  }

  const titulo = <header><h2>{c.nombre}</h2><p className={urgente ? 'urgente' : ''}>{c.id === 'camion' ? 'Ya cargaron la cisterna' : cuandoVence(p.vence, p.vence_estimado, e.hoy)}</p></header>
  const importe = <p className={p.importe == null ? 'importe falta' : 'importe'}>{pesos(p.importe)}{p.importe != null && !p.importe_confirmado && <small> a confirmar</small>}</p>
  const subio = sube > e.tope_aumento && <p className="urgente">Subió {sube} % desde la última vez.</p>
  const cobro = c.cobro_cambio && <p className="alerta"><strong>Atención:</strong> {c.cobro_cambio} Revisá bien antes de pagar.</p>
  const id = `pago:${p.id}`

  if (c.tipo === 'debito') {
    const paso = faltan < 0
    return <article className="tarjeta" id={id}>
      <header><h2>{c.nombre}</h2><p>{paso ? `Se debitaba el ${cuandoVence(p.vence, false, e.hoy).replace(/^Venció el /, '')}` : `Se debita sola. ${cuandoVence(p.vence, false, e.hoy).replace('Vence', 'Es')}`}</p></header>
      {varia ? ultima : importe}
      {paso ? <><p>¿Se debitó la cuota?</p>
        <Boton tipo="principal" onClick={() => pagado('debito_si')}>Sí, se debitó</Boton>
        <Boton onClick={() => hacer('debito_no', { pago: p.id })}>No</Boton></>
      : p.saldo_ok_en ? <p>Hay saldo en la cuenta del {c.cuenta}.</p>
      : <><p>Fijate que haya saldo en la cuenta del {c.cuenta}.</p><Boton tipo="principal" onClick={() => hacer('hay_saldo', { pago: p.id })}>Hay saldo</Boton></>}
    </article>
  }
  if (c.tipo === 'aprobacion') return <article className="tarjeta" id={id}>{titulo}{!varia && importe}
    <p>Hay que entrar a {c.cuenta} y aprobar la cuota.{varia && ' Fijate de cuánto es, así queda anotado.'}</p>{ultima}
    <Boton tipo="principal" onClick={() => pagado()}>Ya la aprobé</Boton></article>
  if (c.tipo === 'presencial') return <article className="tarjeta" id={id}>{titulo}{e.yo.ve_importes && importe}
    <p>Se paga en persona en {c.cuenta ?? 'la Bolsa de Comercio'}, con efectivo o Mercado Pago.{p.anotado && ` Va ${casa.nombre(p.anotado)}.`}</p>
    {!p.anotado && <Boton tipo="principal" onClick={() => hacer('voy_yo', { pago: p.id })}>Voy yo</Boton>}
    <Boton tipo={p.anotado ? 'principal' : ''} onClick={() => e.yo.ve_importes ? pagado() : hacer('pagado', { pago: p.id })}>Ya la pagué</Boton></article>

  const transfiere = c.tipo === 'transferencia', aMano = c.id === 'camion' && !c.alias // cada camión pasa sus propios datos
  const pagina = !p.enlace && c.tipo === 'factura' && c.pagina, puede = p.enlace || pagina || (transfiere && (varia || p.importe != null) && c.alias)
  return <article className="tarjeta" id={id}>
    {titulo}{pagina && p.importe == null ? <p>El importe se ve al entrar a pagar.</p> : varia ? <><p>El importe está en la boleta.</p>{ultima}</> : importe}
    {pagina && c.cliente && <p className="destino">Número de cliente <strong>{c.cliente}</strong></p>}
    {transfiere && c.alias && <p className="destino">Para <strong>{c.titular ?? 'titular sin cargar'}</strong><br />Alias <strong>{c.alias}</strong></p>}
    {otra && <p>También llegó la de {mesTxt(otra.vence)}. Podés pagar las dos juntas o dejarla para después.</p>}
    {cobro}{subio}
    {salio && <div className="pregunta"><p><strong>¿Lo pagaste?</strong></p>
      <Boton tipo="principal" onClick={() => pagado()}>Sí, lo pagué</Boton>
      {otra && <Boton onClick={lasDos}>Sí, pagué las dos</Boton>}
      <Boton onClick={() => marcarSalida(false)}>Todavía no</Boton></div>}
    {!salio && <>
      {puede && <><Boton tipo="principal" onClick={pagar}>Pagar</Boton>
        <p className="ayuda">{pagina ? `Se abre la página de pago. ${c.cliente ? 'Si te pide el número, pegalo: ya queda copiado. ' : ''}Revisá el importe y confirmá.` : p.enlace ? 'Se abre la página de pago. Revisá el importe y confirmá.' : varia ? 'Te pide el importe de la boleta y abre Mercado Pago. Pegá el texto, revisá el nombre y confirmá.' : 'Se abre Mercado Pago. Pegá el texto, revisá el nombre y el importe, y confirmá.'}</p></>}
      {aMano && <><p>Pedile el alias a quien trajo el agua y transferí desde Mercado Pago. Revisá el nombre antes de confirmar.</p>
        <Boton tipo="principal" onClick={() => { toque('pagar'); void hacer('abrio_pago', { pago: p.id }); marcarSalida(true); window.open(e.url_mercado_pago, '_blank', 'noopener') }}>Abrir Mercado Pago</Boton></>}
      {!puede && transfiere && !c.alias && !aMano && <p className="ayuda">Falta cargar el alias. Lo carga {casa.nombre(e.personas[0]?.id)} en la configuración.</p>}
      {!puede && !transfiere && <p className="ayuda">Se paga con el botón que llega en el correo.</p>}
      <Boton tipo={puede || aMano ? '' : 'principal'} onClick={() => pagado()}>{otra ? `Ya pagué la de ${mesTxt(p.vence)}` : 'Ya lo pagué'}</Boton>
      {otra && <Boton onClick={lasDos}>Ya pagué las dos</Boton>}
      {c.permite_efectivo && <Boton onClick={() => pagado('efectivo')}>Pagué en efectivo</Boton>}
    </>}
    {pagina && c.cliente && <div className="fila"><Boton tipo="chico" onClick={() => copiar(c.cliente!, 'Número')}>Copiar número</Boton></div>}
    {transfiere && <div className="fila">
      {c.alias && <Boton tipo="chico" onClick={() => copiar(c.alias!, 'Alias')}>Copiar alias</Boton>}
      {p.importe != null && !varia && <Boton tipo="chico" onClick={() => copiar(String(Math.round(p.importe!)), 'Importe')}>Copiar importe</Boton>}
      <Boton tipo="chico" onClick={cambiar}>{p.importe == null || varia ? 'Poner el importe' : 'Cambió el importe'}</Boton></div>}
  </article>
}
