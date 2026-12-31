import { useState, type FormEvent } from 'react'
import { Boton, useCasa } from './casa'
import { Importar } from './Estadisticas'
import { Celulares, Conexiones, Falta } from './Instalar'
import { cuandoVence, fechaTxt, leerImporte, momentoTxt } from './util'

type V = Record<string, string | boolean | null>
/** Lee el formulario entero: los interruptores van como sí/no y los importes como número. */
const leerForm = (ev: FormEvent<HTMLFormElement>, importes: string[] = []) => {
  ev.preventDefault(); const f = ev.currentTarget, v: V = {}
  for (const i of f.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>('[name]')) v[i.name] = i instanceof HTMLInputElement && i.type === 'checkbox' ? i.checked : i.value || null
  for (const k of importes) if (v[k]) { const n = leerImporte(String(v[k])); if (n == null) { alert('No entendí el importe. Escribilo así: 32500'); return null } v[k] = String(n) }
  return v
}
const Si = ({ n, t, v }: { n: string; t: string; v?: boolean }) => <label className="si"><input type="checkbox" name={n} defaultChecked={v} /> {t}</label>

const TIPOS = { transferencia: 'Transferencia (con alias)', factura: 'Factura que llega con otro importe cada vez', aprobacion: 'Se aprueba en el banco', debito: 'Se debita sola', presencial: 'En persona' }
const CATEGORIAS = { servicios: 'Servicios', agua: 'Agua', autos: 'Autos', expensas: 'Expensas', patentes: 'Patentes', otros: 'Otros' }

/** Fechas, datos y alta o baja de cada pago. Un formulario por vez. */
function Pagos() {
  const { e, hacer } = useCasa(); const [id, setId] = useState(e.conceptos[0]?.id ?? 'nuevo'), [tipoNuevo, setTipoNuevo] = useState<keyof typeof TIPOS>('transferencia')
  const c = e.conceptos.find(x => x.id === id), tipo = c?.tipo ?? tipoNuevo, mensual = !c || c.mensual
  const prox = c && (e.pagos.filter(p => p.concepto_id === c.id && p.estado === 'pendiente').map(p => p.periodo).sort()[0] ?? e.hoy), fin = c?.ultima_cuota
  const faltan = prox && fin ? Math.max(0, (+fin.slice(0, 4) - +prox.slice(0, 4)) * 12 + +fin.slice(5, 7) - +prox.slice(5, 7) + 1) || null : null
  const enviar = async (ev: FormEvent<HTMLFormElement>) => { const f = ev.currentTarget, v = leerForm(ev, ['importe']); if (!v) return
    const r = await hacer(c ? 'guardar_concepto' : 'agregar_concepto', c ? { ...v, id: c.id } : v); if (r.ok && !c) f.reset() }
  return <>
    <label>Qué pago<select value={c?.id ?? 'nuevo'} onChange={ev => setId(ev.target.value)}>{e.conceptos.map(x => <option key={x.id} value={x.id}>{x.nombre}</option>)}<option value="nuevo">+ Agregar un pago nuevo</option></select></label>
    <form key={c ? JSON.stringify(c) : 'nuevo'} onSubmit={enviar}>
      <label>Nombre<input name="nombre" required maxLength={40} defaultValue={c?.nombre} placeholder="Internet" autoComplete="off" /></label>
      {!c && <><label>Cómo se paga<select name="tipo" value={tipoNuevo} onChange={ev => setTipoNuevo(ev.target.value as keyof typeof TIPOS)}>{Object.entries(TIPOS).map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></label>
        <label>Categoría<select name="categoria" defaultValue="servicios">{Object.entries(CATEGORIAS).map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></label></>}
      {mensual ? <><label>Avisar desde el día<input name="desde" type="number" min="1" max="31" required defaultValue={c?.dia_desde} /></label>
        <label>{tipo === 'debito' ? 'Se debita el día' : 'Vence el día'}<input name="hasta" type="number" min="1" max="31" required defaultValue={c?.dia_hasta ?? c?.dia_vence} /></label>
        <label>Si sigue pendiente, avisarme a mí (días antes de vencer)<input name="dias_admin" type="number" min="0" max="20" required defaultValue={c?.dias_admin ?? 1} /></label>
        <p className="ayuda">Se repite todos los meses. {tipo === 'factura' ? 'Cuando llega la factura se avisa en el momento y vale la fecha que trae.' : 'Si vence en fin de semana o feriado, se avisa el día hábil anterior.'}</p></>
        : <p className="ayuda">{c?.id === 'patentes' ? 'Las fechas se cargan en «Agregar una patente».' : 'Se avisa cuando cargan la cisterna.'}</p>}
      {c?.id === 'camion' && <p className="ayuda">Dejá vacíos el alias y el titular si cambian en cada carga.</p>}
      {tipo === 'transferencia' && <><label>Alias o CBU<input name="alias" defaultValue={c?.alias ?? ''} autoCapitalize="characters" autoComplete="off" /></label><label>Titular<input name="titular" defaultValue={c?.titular ?? ''} autoComplete="off" /></label></>}
      {tipo === 'factura' && <><label>Página donde se paga<input name="pagina" type="url" placeholder="https://" defaultValue={c?.pagina ?? ''} autoComplete="off" /></label>
        <label>Número de cliente (NIC o número de cuenta)<input name="cliente" maxLength={40} defaultValue={c?.cliente ?? ''} autoComplete="off" /></label></>}
      {tipo !== 'factura' && <label>Importe habitual<input name="importe" inputMode="decimal" defaultValue={c?.importe ?? ''} /></label>}
      {tipo === 'transferencia' && <Si n="varia" t="El importe cambia todos los meses (se pone al pagar)" v={c?.importe_fijo === false} />}
      {tipo !== 'factura' && <label>{tipo === 'presencial' ? 'Dónde se paga' : 'Se paga desde'}<input name="cuenta" defaultValue={c?.cuenta ?? (tipo === 'transferencia' ? 'Mercado Pago' : '')} /></label>}
      {tipo === 'debito' && <Si n="pide_saldo" t="Pedir que se revise si hay saldo antes del débito" v={c ? c.pide_saldo !== false : false} />}
      {mensual && tipo !== 'factura' && <label>Cuotas que faltan (vacío si no termina)<input name="cuotas" type="number" min="1" max="600" defaultValue={faltan ?? ''} /></label>}
      <label>Responsable<select name="responsable" defaultValue={c?.responsable ?? e.conceptos.find(x => x.id === 'expensas')?.responsable}>{e.personas.map(x => <option key={x.id} value={x.id}>{x.nombre}</option>)}</select></label>
      <Si n="permite_efectivo" t="Se puede pagar en efectivo" v={c?.permite_efectivo} />
      <button className="boton principal">{c ? 'Guardar' : 'Agregar'}</button>
      {c && <Boton tipo="texto" onClick={async () => { if ((await hacer('eliminar_concepto', { id: c.id })).ok) setId(e.conceptos.find(x => x.id !== c.id)?.id ?? 'nuevo') }}>Eliminar este pago</Boton>}
    </form>
    {!!e.eliminados?.length && <><h3>Eliminados</h3><p className="ayuda">Lo que ya se pagó sigue en el historial y en las estadísticas.</p>{e.eliminados.map(x => <Boton key={x.id} onClick={() => hacer('recuperar_concepto', { id: x.id })}>Volver a agregar {x.nombre}</Boton>)}</>}
  </>
}

export function Config({ abrir }: { abrir: string }) {
  const { e, hacer, concepto, nombre } = useCasa(); const a = e.admin!
  const [pago, setPago] = useState('')
  const facturas = e.pagos.filter(p => p.estado === 'pendiente' && concepto(p.concepto_id).tipo !== 'transferencia')
  const p = facturas.find(x => x.id === pago) ?? facturas.find(x => concepto(x.concepto_id).tipo === 'factura' && x.importe == null) ?? facturas[0]
  const enviar = (accion: string, extra: V = {}, importes: string[] = []) => (ev: FormEvent<HTMLFormElement>) => { const v = leerForm(ev, importes); if (v) void hacer(accion, { ...v, ...extra }) }
  return <>
    <Falta />
    <details className="tarjeta" open={abrir === 'factura'}><summary>Cargar una factura o importe</summary>
      {p ? <form key={p.id} onSubmit={enviar('cargar_factura', { pago: p.id }, ['importe', 'consumo', 'impuestos', 'recargo'])}>
        <label>Pago<select value={p.id} onChange={ev => setPago(ev.target.value)}>{facturas.map(x => <option key={x.id} value={x.id}>{concepto(x.concepto_id).nombre} · {cuandoVence(x.vence, x.vence_estimado, e.hoy)}</option>)}</select></label>
        <label>Importe<input name="importe" inputMode="decimal" defaultValue={p.importe ?? ''} /></label>
        <label>Vence el<input name="vence" type="date" defaultValue={p.vence_estimado ? '' : p.vence} /></label>
        {concepto(p.concepto_id).tipo === 'factura' && <><label>Enlace del botón de pago<input name="enlace" type="url" placeholder="https://" defaultValue={p.enlace ?? ''} /></label>
          <label>Consumo (opcional)<input name="consumo" inputMode="decimal" defaultValue={p.consumo ?? ''} /></label>
          <label>Unidad<select name="consumo_unidad" defaultValue={p.consumo_unidad ?? (p.concepto_id === 'luz' ? 'kWh' : 'm³')}><option>kWh</option><option>m³</option></select></label>
          <label>Cuántos días cubre (opcional)<input name="dias" type="number" min="1" max="120" defaultValue={p.dias ?? ''} /></label>
          <label>Impuestos y cargos fijos (opcional)<input name="impuestos" inputMode="decimal" defaultValue={p.impuestos ?? ''} /></label></>}
        <label>Recargo por pagar tarde (si hubo)<input name="recargo" inputMode="decimal" defaultValue={p.recargo ?? ''} /></label>
        <button className="boton principal">Guardar</button><Boton tipo="texto" onClick={() => hacer('anular_pago', { pago: p.id })}>Este no hay que pagarlo</Boton></form> : <p>No hay pagos pendientes.</p>}</details>

    <details className="tarjeta"><summary>Agregar una patente</summary><form onSubmit={enviar('agregar_patente', {}, ['importe'])}>
      <label>Vence el<input name="vence" type="date" required min={e.hoy} /></label><label>Importe (opcional)<input name="importe" inputMode="decimal" /></label>
      <button className="boton principal">Agregar</button></form></details>

    <details className="tarjeta"><summary>Personas y permisos</summary>{e.personas.map(x => <form key={x.id} className="bloque" onSubmit={enviar('guardar_persona', { id: x.id })}>
      <h3>{x.nombre}</h3><p className="ayuda">{x.entro ? 'Ya entró' : 'Todavía no entró'} · {x.dispositivos ? `avisos en ${x.dispositivos} ${x.dispositivos === 1 ? 'dispositivo' : 'dispositivos'}` : 'sin avisos activados'} · {a.toques?.[x.id] ?? 0} toques este mes</p>
      <label>Nombre<input name="nombre" defaultValue={x.nombre} required /></label><label>Cuenta de Google<input name="email" type="email" defaultValue={x.email ?? ''} /></label>
      <Si n="vista_simple" t="Vista simple (letra y botones grandes)" v={x.vista_simple} /><Si n="ve_importes" t="Ve importes y datos de pago" v={x.ve_importes} />
      <Si n="avisa_bidones" t="Avisos para sacar los bidones" v={x.avisa_bidones} /><Si n="avisa_patentes" t="Avisos de patentes" v={x.avisa_patentes} /><Si n="avisa_compras" t="Avisos de compras" v={x.avisa_compras} />{!x.es_admin && <Si n="avisa_demoras" t="Recibe los mismos avisos de demoras que yo" v={x.avisa_demoras} />}<Si n="activo" t="Puede entrar" v={x.activo} />
      <button className="boton">Guardar</button><Boton tipo="texto" onClick={() => hacer('aviso_prueba', { persona: x.id })}>Enviar aviso de prueba</Boton></form>)}</details>

    <details className="tarjeta"><summary>Pagos: fechas, alias e importes</summary><Pagos /></details>

    <details className="tarjeta"><summary>Camión de agua y Mercado Pago</summary><form onSubmit={enviar('guardar_telefono')}>
      <label>WhatsApp de {nombre(e.responsable_cisterna)}<input name="telefono" type="tel" inputMode="tel" autoComplete="off" placeholder="2610000000" defaultValue={e.personas.find(x => x.id === e.responsable_cisterna)?.telefono?.replace(/^549/, '') ?? ''} /></label>
      <p className="ayuda">Los 10 números, sin el 0 ni el 15. Se usa para recordarle que pida el agua.</p><button className="boton">Guardar número</button></form><form className="bloque separado" onSubmit={enviar('guardar_config')}>
      <label>Mensaje para pedir el camión<textarea name="mensaje_aguatero" rows={4} defaultValue={a.config.mensaje_aguatero ?? ''} /></label>
      <label>Quién lo pide<select name="responsable_cisterna" defaultValue={a.config.responsable_cisterna}>{e.personas.map(x => <option key={x.id} value={x.id}>{x.nombre}</option>)}</select></label>
      <label>Enlace para abrir Mercado Pago<input name="url_mercado_pago" type="url" required defaultValue={a.config.url_mercado_pago} /></label><button className="boton principal">Guardar</button></form></details>

    <details className="tarjeta"><summary>Correos, aumentos y menú</summary><form onSubmit={ev => { const v = leerForm(ev); if (v) void hacer('guardar_ajustes', { ...v, menu_activo: v.menu_activo ? 'si' : 'no' }) }}>
      {e.conceptos.filter(c => c.tipo === 'factura').map(({ id: k, nombre: q }) => <div className="bloque" key={k}><label>Correo que manda la factura de {q.toLowerCase()}<input name={`correo_${k}`} defaultValue={a.config[`correo_${k}`] ?? ''} placeholder="facturas@empresa.com" autoCapitalize="none" autoComplete="off" /></label>
        <label>Página del botón de pago de {q.toLowerCase()}<input name={`enlace_${k}`} defaultValue={a.config[`enlace_${k}`] ?? ''} placeholder="pagos.empresa.com" autoCapitalize="none" autoComplete="off" /></label></div>)}
      <label>Avisarme si algo sube más de (%)<input name="tope_aumento" type="number" min="1" max="999" required defaultValue={e.tope_aumento} /></label>
      <Si n="menu_activo" t="Proponer el menú todos los jueves" v={a.config.menu_activo === 'si'} /><button className="boton principal">Guardar</button></form></details>
    <details className="tarjeta"><summary>Conectar Gmail y el sensor</summary><Conexiones /></details>
    <details className="tarjeta"><summary>Preparar un celular</summary><Celulares /></details>
    <details className="tarjeta"><summary>Importar gastos anteriores</summary><Importar /></details>

    <details className="tarjeta"><summary>Cómo está funcionando</summary>
      <ul className="lista">{a.latidos?.map(l => <li key={l.proceso}><span className={l.ok ? '' : 'urgente'}>{({ cada_hora: 'Revisión de avisos', diaria: 'Preparación diaria', correo: 'Lectura de correos', sensor: 'Sensor de la cisterna', fuentes: 'Inflación y clima' } as Record<string, string>)[l.proceso] ?? l.proceso}: {l.ok ? 'bien' : 'con problemas'}</span><small>{l.ultimo && momentoTxt(l.ultimo)}{l.detalle && ` · ${l.detalle}`}</small></li>) ?? <li>Todavía no corrió ninguna tarea.</li>}</ul>
      {a.uso && <p className="ayuda">Espacio usado: {a.uso.mb} de 500 MB. Avisos enviados este mes: {a.uso.avisos}. El plan gratuito permite 500.000 llamadas por mes: sobra.</p>}
      <h3>Avisos</h3><ul className="lista">{a.avisos.map(x => <li key={x.id}><span>{x.titulo} · {nombre(x.para)}</span><small>{momentoTxt(x.momento)} · {x.respondido_en ? 'respondido' : x.abierto_en ? 'abierto' : ({ pendiente: 'programado', enviando: 'saliendo', enviado: 'enviado', fallo: 'no se pudo entregar' } as Record<string, string>)[x.estado]}{x.error && ` · ${x.error}`}</small></li>)}</ul></details>

    <details className="tarjeta"><summary>Feriados</summary><p className="ayuda">Se revisan solos todos los lunes.</p><ul className="lista">{a.feriados?.map(f => <li key={f.fecha}><span>{fechaTxt(f.fecha)} de {f.fecha.slice(0, 4)}</span><small>{f.nombre}</small></li>)}</ul></details>
  </>
}
