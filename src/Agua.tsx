import { toque } from './api'
import { Boton, useCasa, useCopiar } from './casa'
import { diaTxt, momentoTxt } from './util'

export function useAgua() {
  const { e } = useCasa()
  const pedido = e.pedidos.find(p => p.estado !== 'cargada')
  const tanda = e.tandas.find(t => t.estado !== 'cambiados')
  return { pedido, tanda }
}

export function TarjetaBidones() {
  const { e, hacer, nombre } = useCasa(); const { tanda: t } = useAgua()
  if (t?.estado === 'afuera') return <article className="tarjeta" id={`tanda:${t.id}`}>
    <header><h2>Bidones afuera</h2><p>Los sacó {nombre(t.afuera_por)}, {momentoTxt(t.afuera_en!)}</p></header>
    <Boton tipo="principal" onClick={() => hacer('ya_cambiaron')}>Ya los cambiaron</Boton>
    <Boton onClick={() => hacer('no_paso')}>No pasó</Boton></article>
  if (t) return <article className="tarjeta" id={`tanda:${t.id}`}>
    <header><h2>Sacar los bidones</h2><p>Para el {diaTxt(t.fecha_prevista > e.proximo_reparto ? t.fecha_prevista : e.proximo_reparto)}, antes de las 9</p></header>
    <p>{nombre(t.acabo_por)} avisó que se acabó el agua.</p>
    <Boton tipo="principal" onClick={() => hacer('ya_saque')}>Ya los saqué</Boton></article>
  return null
}

export function TarjetaCisterna() {
  const copiar = useCopiar()
  const { e, hacer, nombre } = useCasa(); const { pedido: q } = useAgua()
  if (!q) return null
  if (q.estado === 'baja') return <article className="tarjeta" id={`pedido:${q.id}`}>
    <header><h2>Falta agua en la cisterna</h2><p className="urgente">Avisó {nombre(q.baja_por)}, {momentoTxt(q.baja_en)}</p></header>
    {e.recordar_agua && <><p><strong>Pasaron más de 3 horas y nadie pidió el camión.</strong></p>
      <a className="boton principal" href={e.recordar_agua} target="_blank" rel="noreferrer" onClick={() => void hacer('recordar_agua')}>Escribirle a {nombre(e.responsable_cisterna)} por WhatsApp</a>
      <p className="ayuda">{e.recordar_agua.includes('wa.me/?') ? `Elegí el chat y tocá Enviar. ${e.yo.es_admin ? 'Para que se abra directo, cargá su número en Configurar → Camión de agua.' : ''}` : 'El mensaje ya está escrito: solo tocá Enviar.'}</p></>}
    {e.agua_recordada && <p className="ayuda">{e.agua_recordada.por === e.yo.id ? 'Abriste' : `${nombre(e.agua_recordada.por)} abrió`} el mensaje para {nombre(e.responsable_cisterna)}, {momentoTxt(e.agua_recordada.en)}</p>}
    {e.es_responsable_cisterna ? <>
      <Boton tipo={e.recordar_agua ? undefined : 'principal'} onClick={() => { toque('copiar mensaje'); void copiar(e.mensaje_aguatero!, 'Mensaje') }}>Copiar mensaje</Boton>
      <p className="ayuda">Pegalo en el WhatsApp del aguatero, envialo y volvé.</p>
      <Boton onClick={() => hacer('agua_pedida')}>Ya lo envié</Boton></> : <p>El camión lo pide {nombre(e.responsable_cisterna)}.</p>}
    <Boton tipo="texto" onClick={() => hacer('ya_cargaron')}>Ya cargaron</Boton></article>
  return <article className="tarjeta" id={`pedido:${q.id}`}>
    <header><h2>Camión de agua pedido</h2><p>Lo pidió {nombre(q.pedida_por)}, {momentoTxt(q.pedida_en!)}</p></header>
    <Boton tipo="principal" onClick={() => hacer('ya_cargaron')}>Ya cargaron</Boton></article>
}

export function BotonesAgua() {
  const { hacer } = useCasa(); const { pedido, tanda } = useAgua()
  if (pedido && tanda) return null
  return <div className="siempre">
    {!tanda && <Boton onClick={() => hacer('se_acabo')}>Se acabó el agua de los bidones</Boton>}
    {!pedido && <Boton onClick={() => hacer('cisterna_baja')}>Cisterna baja</Boton>}</div>
}
