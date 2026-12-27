import { useState } from 'react'
import guion from '../gmail/correo.gs?raw'
import { supa } from './api'
import { Boton, useCasa } from './casa'

/** Copia el script de Gmail y la dirección del sensor ya completos: no hay nada para editar a mano. */
export function Conexiones() {
  const { avisar } = useCasa(); const [ver, setVer] = useState('')
  const copiar = async (que: 'correo' | 'baja' | 'recuperada') => {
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
    <h3>Sensor de la cisterna</h3><p className="ayuda">Son dos direcciones para MacroDroid: una para cuando falta agua y otra para cuando vuelve.</p>
    <Boton onClick={() => copiar('baja')}>Copiar dirección: falta agua</Boton><Boton onClick={() => copiar('recuperada')}>Copiar dirección: volvió el agua</Boton>
    {ver && <textarea readOnly rows={6} value={ver} onFocus={ev => ev.target.select()} aria-label="Texto para copiar" />}</>
}
