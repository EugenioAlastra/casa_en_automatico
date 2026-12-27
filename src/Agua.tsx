import { toque } from './api'
import { Boton, useCasa } from './casa'
import { diaDe, diaTxt, diasEntre, momentoTxt } from './util'

export function useAgua() {
  const { e } = useCasa()
  const pedido = e.pedidos.find(p => p.estado !== 'cargada')
  const tanda = e.tandas.find(t => t.estado !== 'cambiados')
  const yaSacados = !tanda && e.tandas.some(t => t.estado === 'cambiados' && t.afuera_en && diasEntre(diaDe(t.afuera_en), e.proximo_reparto) <= 3)
  const vispera = !tanda && !yaSacados && !e.reparto_salteado && diasEntre(e.hoy, e.proximo_reparto) <= 1
  return { pedido, tanda, vispera }
}

export function TarjetaBidones() {
  const { e, hacer, nombre } = useCasa(); const { tanda: t, vispera } = useAgua()
  if (t?.estado === 'afuera') return <article className="tarjeta" id={`tanda:${t.id}`}>
    <header><h2>Bidones afuera</h2><p>Los sacó {nombre(t.afuera_por)}, {momentoTxt(t.afuera_en!)}</p></header>
    <Boton tipo="principal" onClick={() => hacer('ya_cambiaron')}>Ya los cambiaron</Boton>
    <Boton onClick={() => hacer('no_paso')}>No pasó</Boton></article>
  if (t) return <article className="tarjeta" id={`tanda:${t.id}`}>
    <header><h2>Sacar los bidones</h2><p>Para el {diaTxt(t.fecha_prevista)} a la mañana</p></header>
    <p>{nombre(t.acabo_por)} avisó que se acabó el agua.</p>
    <Boton tipo="principal" onClick={() => hacer('ya_saque')}>Ya los saqué</Boton></article>
  if (vispera) return <article className="tarjeta" id={`reparto:${e.proximo_reparto}`}>
    <header><h2>{e.proximo_reparto === e.hoy ? 'Hoy' : 'Mañana'} pasa el repartidor</h2><p>Si hay bidones vacíos, hay que sacarlos</p></header>
    <Boton tipo="principal" onClick={() => hacer('ya_saque')}>Ya los saqué</Boton>
    <Boton onClick={() => hacer('no_hace_falta', { fecha: e.proximo_reparto })}>No hace falta</Boton></article>
  return null
}

export function TarjetaCisterna() {
  const { e, hacer, nombre } = useCasa(); const { pedido: q } = useAgua()
  if (!q) return null
  if (q.estado === 'baja') return <article className="tarjeta" id={`pedido:${q.id}`}>
    <header><h2>Falta agua en la cisterna</h2><p className="urgente">Avisó {nombre(q.baja_por)}, {momentoTxt(q.baja_en)}</p></header>
    {e.es_responsable_cisterna ? <>
      {e.enlace_aguatero ? <a className="boton principal" href={e.enlace_aguatero} target="_blank" rel="noopener" onClick={() => toque('pedir agua')}>Pedir agua</a>
        : <p className="ayuda">Falta cargar el teléfono del aguatero en la configuración.</p>}
      <p className="ayuda">Se abre WhatsApp con el mensaje escrito. Solo tocá enviar y volvé.</p>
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
