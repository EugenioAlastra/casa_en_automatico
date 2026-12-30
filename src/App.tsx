import type { Session } from '@supabase/supabase-js'
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { activarAvisos, esIphone, guardar, hacer as mandar, instalada, leer, puedeAvisos, supa, toque, vaciarCola, type Estado } from './api'
import { Boton, Contexto, Hoja, type Casa } from './casa'
import { Config } from './Config'
import { Compras } from './Compras'
import { Estadisticas } from './Estadisticas'
import { Agua, Hoy, Pagos } from './Pestanias'

const MENU: [string, string, ReactNode][] = [
  ['hoy', 'Hoy', <path d="M3 11 12 3l9 8v10h-6v-6H9v6H3z" />],
  ['agua', 'Agua', <path d="M12 3s7 7.5 7 12a7 7 0 0 1-14 0c0-4.500 7-12 7-12z" />],
  ['compras', 'Compras', <path d="M3 4h2l2.500 11h10L20 7H6M9 20h.01M17 20h.01" />],
  ['pagos', 'Pagos', <path d="M3 6h18v12H3zM3 10h18M7 15h4" />],
  ['estadisticas', 'Estadísticas', <path d="M5 20v-7M12 20V4M19 20v-11" />],
]
type Instalar = Event & { prompt: () => Promise<void> }
let instalar: Instalar | null = null
window.addEventListener('beforeinstallprompt', ev => { ev.preventDefault(); instalar = ev as Instalar; window.dispatchEvent(new Event('instalable')) })

const Marco = ({ children }: { children: ReactNode }) => <main className="centro"><h1>Casa en Automático</h1>{children}</main>

export function App() {
  const [sesion, setSesion] = useState<Session | null | undefined>(undefined)
  const [e, setE] = useState<Estado | null>(() => { const g = leer<Estado | null>('estado', null); return g?.compras ? g : null })
  const [afuera, setAfuera] = useState(false); const [sinRed, setSinRed] = useState(false)
  const [pes, setPes] = useState('hoy'); const [filtro, setFiltro] = useState('')
  const [aviso, setAviso] = useState<{ m: string; deshacer?: number; n: number } | null>(null)
  const [hoja, setHoja] = useState<ReactNode | null>(null)
  const [guia, setGuia] = useState(() => leer('guia', 0)); const [, repintar] = useState(0)
  const [ver, setVer] = useState(() => new URLSearchParams(location.search).get('ver') ?? '')
  const n = useRef(0), pedido = useRef(0), puesto = useRef(0)

  const avisar = useCallback((m: string, deshacer?: number) => setAviso({ m, deshacer, n: ++n.current }), [])
  const refrescar = useCallback(async () => {
    const mio = ++pedido.current; const { data, error } = await supa.rpc('estado_app')
    if (error) { setSinRed(true); return null }
    setSinRed(false)
    if (mio < puesto.current) return data as Estado | null // ya se mostró una respuesta más nueva
    puesto.current = mio
    if (data) { setE(data as Estado); guardar('estado', data); setAfuera(false) }
    return data as Estado | null
  }, [])

  useEffect(() => {
    void supa.auth.getSession().then(r => setSesion(r.data.session))
    const { data } = supa.auth.onAuthStateChange((_, s) => setSesion(s))
    const f = () => repintar(x => x + 1); window.addEventListener('instalable', f)
    if (location.search.includes('ver=')) history.replaceState(null, '', '/')
    return () => { data.subscription.unsubscribe(); window.removeEventListener('instalable', f) }
  }, [])

  const uid = sesion?.user.id
  useEffect(() => {
    if (!uid) return
    const poner = async () => {
      let d = await refrescar()
      if (d === null && navigator.onLine) {
        const { data, error } = await supa.rpc('vincular')
        if (!error) { if (data) d = await refrescar(); else { setAfuera(true); setE(null); localStorage.removeItem('estado') } }
      }
      if (d?.vapid && puedeAvisos && Notification.permission === 'granted') activarAvisos(d.vapid, false).catch(() => {})
    }
    const volver = async () => { if (document.hidden) return; await vaciarCola(avisar); await refrescar() }
    void vaciarCola(avisar).then(poner)
    const canal = supa.channel('casa').on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'pulso' }, () => { void refrescar() }).subscribe()
    const reloj = setInterval(volver, 5 * 60e3)
    document.addEventListener('visibilitychange', volver); window.addEventListener('online', volver)
    const msj = (ev: MessageEvent) => { if (typeof ev.data?.ver === 'string') { setVer(ev.data.ver); void refrescar() } }
    navigator.serviceWorker?.addEventListener('message', msj)
    return () => { void supa.removeChannel(canal); clearInterval(reloj); document.removeEventListener('visibilitychange', volver); window.removeEventListener('online', volver); navigator.serviceWorker?.removeEventListener('message', msj) }
  }, [uid, refrescar, avisar])

  // Una notificación lleva directo a su tarjeta.
  useEffect(() => {
    if (!ver || !e) return
    const lista = ver.startsWith('compras')
    setPes(lista ? 'compras' : ver.startsWith('resumen') ? 'estadisticas' : 'hoy')
    const t = setTimeout(() => {
      const x = document.getElementById(lista ? 'lista' : ver)
      if (x) { x.scrollIntoView({ block: 'center' }); x.classList.add('marcada'); setTimeout(() => x.classList.remove('marcada'), 2500) }
      setVer('')
    }, 150)
    return () => clearTimeout(t)
  }, [ver, e])
  useEffect(() => { if (!aviso) return; const t = setTimeout(() => setAviso(null), aviso.deshacer ? 12000 : 7000); return () => clearTimeout(t) }, [aviso])

  const casa = useMemo<Casa | null>(() => e && ({
    e, avisar, hoja: setHoja,
    hacer: async (accion, datos) => {
      const mudo = ['abrio_pago', 'elegir_super', 'tildar', 'recordar_agua'].includes(accion)
      if (!mudo) toque(accion)
      const r = await mandar(accion, datos)
      if (!mudo || !r.ok) avisar(r.mensaje, r.ok && accion !== 'deshacer' && !['recordar_manana', 'debito_no', 'aviso_prueba', 'proponer_menu', 'cambiar_rubro', 'elegir_super', 'agregar_concepto', 'eliminar_concepto', 'recuperar_concepto', 'anotar_cambio', 'quitar_cambio', 'poner_importe', 'editar_compra', 'mover_compra', 'editar_lista', 'agregar_cosa', 'cosa_hecha', 'borrar_cosa', 'guardar_telefono'].includes(accion) && !accion.startsWith('guardar_') && !['cargar_factura', 'agregar_patente'].includes(accion) ? r.historial_id : undefined)
      if (!r.enCola) await refrescar()
      return r
    },
    ir: (p, f = '') => { setPes(p); setFiltro(f); scrollTo(0, 0) },
    nombre: id => e.personas.find(p => p.id === id)?.nombre ?? 'el sensor',
    concepto: id => e.conceptos.find(c => c.id === id) ?? e.eliminados?.find(c => c.id === id) ?? { id, nombre: id, tipo: 'transferencia', categoria: 'otros', orden: 99, responsable: '' },
  }), [e, avisar, refrescar])

  const salir = async () => { await supa.auth.signOut(); for (const k of ['estado', 'panel', 'cola', 'comprando']) localStorage.removeItem(k); setE(null); setAfuera(false) }
  if (sesion === undefined) return <Marco><p>Abriendo…</p></Marco>
  if (!sesion) return <Marco><p>Entrá una sola vez y queda abierta.</p>
    <Boton tipo="principal" onClick={async () => { const { error } = await supa.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: location.origin, queryParams: { prompt: 'select_account' } } }); if (error) avisar('No se pudo abrir Google. Probá de nuevo') }}>Entrar con Google</Boton>
    {esIphone && !instalada && <PasosIphone />}</Marco>
  if (afuera) return <Marco><p>La cuenta {sesion.user.email} no está invitada. Pedile al administrador que la agregue, o entrá con otra.</p><Boton tipo="principal" onClick={salir}>Entrar con otra cuenta</Boton></Marco>
  if (!e || !casa) return <Marco><p>{sinRed ? 'No hay internet. Probá de nuevo en un rato.' : 'Abriendo…'}</p>{sinRed && <Boton onClick={refrescar}>Probar de nuevo</Boton>}</Marco>

  const activar = async () => {
    if (!e.vapid) { avisar('Los avisos todavía se están preparando'); return }
    const ok = await activarAvisos(e.vapid, true).catch(() => false)
    avisar(ok ? 'Listo, los avisos quedaron activados' : 'El celular no dio permiso. Se cambia en los ajustes de notificaciones'); await refrescar(); repintar(x => x + 1)
  }
  const extra = <>
    {instalar && !instalada && <article className="tarjeta"><header><h2>Instalar en el celular</h2><p>Queda con su ícono, como cualquier app</p></header><Boton tipo="principal" onClick={async () => { await instalar!.prompt(); instalar = null; repintar(x => x + 1) }}>Instalar</Boton></article>}
    {esIphone && !instalada && <article className="tarjeta"><header><h2>Agregar al inicio</h2><p>Hace falta para recibir avisos</p></header><PasosIphone /></article>}
    {puedeAvisos && (Notification.permission !== 'granted' || !e.mis_dispositivos) && <article className="tarjeta"><header><h2>Activar los avisos</h2><p>Para enterarte sin abrir la app</p></header><Boton tipo="principal" onClick={activar}>Activar avisos</Boton></article>}
  </>

  const titulo = pes === 'config' ? 'Configuración' : MENU.find(m => m[0] === pes)![1]
  return <Contexto.Provider value={casa}><div className={e.yo.vista_simple ? 'app simple' : 'app'}>
    <div className="arriba"><h1>{titulo}</h1><button className="icono" onClick={() => setGuia(0)}>Ayuda</button>
      {e.yo.es_admin && <button className="icono" onClick={() => casa.ir(pes === 'config' ? 'hoy' : 'config')}>{pes === 'config' ? 'Cerrar' : 'Configurar'}</button>}</div>
    {sinRed && <p className="sinred">No hay internet. Ves lo último que se guardó.</p>}
    <main>{pes === 'hoy' ? <Hoy extra={extra} /> : pes === 'agua' ? <Agua /> : pes === 'compras' ? <Compras /> : pes === 'pagos' ? <Pagos /> : pes === 'estadisticas' ? <Estadisticas filtro={filtro} /> : e.yo.es_admin ? <Config abrir={filtro} /> : <Hoy extra={extra} />}
      {pes === 'config' && <Boton tipo="texto" onClick={salir}>Cerrar sesión</Boton>}</main>
    <div className="toast" role="status">{aviso && <div key={aviso.n}><span>{aviso.m}</span>{aviso.deshacer && <button onClick={() => { const h = aviso.deshacer; setAviso(null); void casa.hacer('deshacer', { historial_id: h }) }}>Deshacer</button>}</div>}</div>
    <nav>{MENU.map(([id, t, d]) => <button key={id} aria-current={pes === id ? 'page' : undefined} onClick={() => casa.ir(id)}><svg viewBox="0 0 24 24" aria-hidden="true">{d}</svg>{t}</button>)}</nav>
    {hoja && <Hoja cerrar={() => setHoja(null)}>{hoja}</Hoja>}
    {guia < 3 && <Guia paso={guia} seguir={() => { const g = guia + 1; setGuia(g); if (g === 3) guardar('guia', 3) }} />}
  </div></Contexto.Provider>
}

const PasosIphone = () => <ol className="pasos"><li>Abrí esta página en <strong>Safari</strong>.</li>
  <li>Tocá el botón <strong>Compartir</strong> <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 15V3m-4 4 4-4 4 4M6 11H4v10h16V11h-2" /></svg></li>
  <li>Elegí <strong>Agregar a inicio</strong>.</li><li>Abrí la app desde el ícono nuevo y tocá <strong>Activar avisos</strong>.</li></ol>

function Guia({ paso, seguir }: { paso: number; seguir: () => void }) {
  const t = [['Lo que hay que hacer está en "Hoy"', 'Cada cosa es una tarjeta con un botón. Si no hay tarjetas, está todo en orden.'],
    ['Tocar "Pagar" no descuenta plata', 'Solo prepara el pago. Siempre lo confirmás vos, después de revisar el nombre y el importe.'],
    ['Si te equivocás, tocá "Deshacer"', 'Aparece abajo después de cada toque. No se puede romper nada.']][paso]
  return <Hoja cerrar={seguir}><p className="ayuda">{paso + 1} de 3</p><h2>{t[0]}</h2><p>{t[1]}</p><Boton tipo="principal" onClick={seguir}>{paso < 2 ? 'Seguir' : 'Empezar'}</Boton></Hoja>
}
