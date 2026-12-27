import { useState } from 'react'
import guion from '../gmail/correo.gs?raw'
import { supa } from './api'
import { Boton, useCasa } from './casa'


/** Copia el script de Gmail y la dirección del sensor ya completos: no hay nada para editar a mano. */
export function Conexiones() {
  const { avisar } = useCasa(); const [ver, setVer] = useState('')
  const copiar = async (que: 'correo' | 'baja' | 'normal' | 'recuperada') => {
    const { data, error } = await supa.rpc('claves_instalacion')
    if (error) { avisar('No hay internet. Probá de nuevo'); return }
    const base = import.meta.env.VITE_SUPABASE_URL, k = data as Record<string, string>
    const t = que === 'correo' ? guion.replace('__URL__', base).replace('__PUBLICA__', import.meta.env.VITE_SUPABASE_KEY).replace('__CLAVE__', k.clave_correo)
      : `${base}/functions/v1/sensor?estado=${que}&clave=${k.clave_sensor}`
    try { await navigator.clipboard.writeText(t); avisar('Copiado. No lo compartas: tiene una clave') } catch { setVer(t) }
  }
  return <>
    <h3>Correos de luz y gas</h3><ol className="pasos"><li>Entrá a <strong>script.google.com</strong> con la cuenta de Gmail donde llegan las facturas.</li><li>Tocá <strong>Nuevo proyecto</strong> y borrá lo que aparece.</li>
      <li>Copiá el texto con este botón y pegalo ahí.</li><li>Tocá <strong>Guardar</strong>, elegí <strong>instalar</strong> en la lista de arriba y tocá <strong>Ejecutar</strong>.</li><li>Aceptá los permisos.</li></ol>
    <Boton onClick={() => copiar('correo')}>Copiar el texto para Gmail</Boton>
    <h3>Sensor de la cisterna</h3><p className="ayuda">Se hace una vez, en el Android donde está Smart Life. Si marca «bajo», se espera 10 minutos antes de avisar. Mientras tanto, el botón "Cisterna baja" cumple la misma función.</p>
    <ol className="pasos"><li>Instalá <strong>MacroDroid</strong> desde Play Store y tocá <strong>Agregar macro</strong>.</li><li>En Disparadores elegí <strong>Notificación recibida</strong>, la app <strong>Smart Life</strong> y, en el texto, una palabra que aparezca solo cuando falta agua.</li>
      <li>En Acciones elegí <strong>Solicitud HTTP</strong>, método <strong>GET</strong>, y pegá la dirección del primer botón.</li><li>Guardá y repetí con los otros dos avisos y sus botones: nivel normal y volvió el agua (cisterna llena).</li><li>En los ajustes del celular, quitale a MacroDroid el ahorro de batería.</li></ol>
    <Boton onClick={() => copiar('baja')}>Copiar dirección: falta agua</Boton><Boton onClick={() => copiar('normal')}>Copiar dirección: nivel normal</Boton><Boton onClick={() => copiar('recuperada')}>Copiar dirección: volvió el agua</Boton>
    {ver && <textarea readOnly rows={6} value={ver} onFocus={ev => ev.target.select()} aria-label="Texto para copiar" />}</>
}

/** Solo lo que falta. Cuando no falta nada, desaparece. */
export function Falta() {
  const { e } = useCasa(); const a = e.admin!
  const sin = e.personas.filter(p => p.activo && !p.email).map(p => p.nombre), noEntro = e.personas.filter(p => p.activo && p.email && !p.entro).map(p => p.nombre), noAvisos = e.personas.filter(p => p.activo && p.entro && !p.dispositivos).map(p => p.nombre)
  const alias = e.conceptos.filter(c => c.tipo === 'transferencia' && c.id !== 'camion' && (!c.alias || !c.titular)).map(c => c.nombre), importes = e.conceptos.filter(c => c.mensual && c.importe_fijo && !c.importe).map(c => c.nombre), correos = e.conceptos.filter(c => c.tipo === 'factura' && !a.config[`correo_${c.id}`]).map(c => c.nombre)
  const l = (x: (string | undefined)[]) => x.join(', '), lat = (x: string) => a.latidos?.some(q => q.proceso === x)
  const xs = [sin.length && ['Personas y permisos', `Falta la cuenta de Google de ${l(sin)}`], noEntro.length && ['Preparar un celular', `Todavía no entró: ${l(noEntro)}`], noAvisos.length && ['Preparar un celular', `Sin avisos activados: ${l(noAvisos)}`],
    alias.length && ['Pagos: fechas, alias e importes', `Falta alias o titular: ${l(alias)}`], importes.length && ['Pagos: fechas, alias e importes', `Falta el importe: ${l(importes)}`],
    correos.length && ['Correos, aumentos y menú', `Falta de qué correo llega la factura: ${l(correos)}`], !lat('correo') && ['Conectar Gmail y el sensor', 'Falta conectar el Gmail donde llegan las facturas'], !lat('sensor') && ['Conectar Gmail y el sensor', 'Falta conectar el sensor de la cisterna']].filter(Boolean) as [string, string][]
  if (!xs.length) return null
  return <article className="tarjeta"><header><h2>Falta configurar · {xs.length}</h2><p>Tocá cada cosa para ir</p></header><ul className="lista">{xs.map(([d, t]) => <li key={t}><button className="item" onClick={() => { const s = [...document.querySelectorAll('summary')].find(x => x.textContent === d); if (s) { (s.parentElement as HTMLDetailsElement).open = true; s.scrollIntoView({ block: 'start' }) } }}>{t}</button></li>)}</ul></article>
}
export const Celulares = () => <>
  <h3>Android</h3><ol className="pasos"><li>Abrí esta dirección en <strong>Chrome</strong>: {location.origin}</li><li>Entrá con la cuenta de Google de esa persona.</li><li>Tocá <strong>Instalar</strong> y después <strong>Activar avisos</strong>.</li>
    <li>Para que no lleguen tarde: mantené apretado el ícono, tocá <strong>Información de la app</strong>, <strong>Batería</strong>, y elegí <strong>Sin restricciones</strong>. Hacé lo mismo con Chrome.</li><li>En Samsung, además: Ajustes, Batería, <strong>Límites de uso en segundo plano</strong>, y agregala a las que nunca se suspenden.</li></ol>
  <h3>iPhone</h3><ol className="pasos"><li>Abrí la misma dirección en <strong>Safari</strong>, tocá <strong>Compartir</strong> y <strong>Agregar a inicio</strong>.</li><li>Entrá desde el ícono nuevo y tocá <strong>Activar avisos</strong>.</li></ol></>
