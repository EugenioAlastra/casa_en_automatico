import { createClient } from '@supabase/supabase-js'

export const supa = createClient(import.meta.env.VITE_SUPABASE_URL, import.meta.env.VITE_SUPABASE_KEY)

export type Persona = { id: string; telefono?: string | null; nombre: string; email?: string | null; es_admin?: boolean; vista_simple?: boolean; ve_importes?: boolean; avisa_demoras?: boolean
  avisa_bidones?: boolean; avisa_patentes?: boolean; avisa_compras?: boolean; activo?: boolean; entro?: boolean; dispositivos?: number }
export type Concepto = { id: string; nombre: string; tipo: 'factura' | 'transferencia' | 'aprobacion' | 'debito' | 'presencial'; categoria: string; orden: number
  responsable: string; pide_saldo?: boolean; mensual?: boolean; dia_vence?: number; dia_desde?: number; dia_hasta?: number | null; dias_admin?: number; ultima_cuota?: string | null; importe?: number | null; importe_fijo?: boolean; alias?: string | null; titular?: string | null
  cobro_cambio?: string | null; cuenta?: string | null; permite_efectivo?: boolean; pagina?: string | null; cliente?: string | null }
export type Pago = { id: string; concepto_id: string; periodo: string; vence: string; vence_estimado: boolean; avisa_desde?: string | null; estado: 'pendiente' | 'pagado'
  importe?: number | null; importe_confirmado?: boolean; importe_anterior?: number | null; enlace?: string | null; pagado_en?: string | null; pagado_por?: string | null
  medio?: string | null; saldo_ok_en?: string | null; anotado?: string | null; consumo?: number | null; consumo_unidad?: string | null; dias?: number | null; impuestos?: number | null; recargo?: number | null }
export type Pedido = { id: string; estado: 'baja' | 'pedida' | 'cargada'; baja_en: string; baja_por: string; pedida_en?: string; pedida_por?: string; cargada_en?: string; cargada_por?: string }
export type Tanda = { id: string; estado: 'acabo' | 'afuera' | 'cambiados'; fecha_prevista: string; acabo_en?: string; acabo_por?: string; afuera_en?: string; afuera_por?: string; cambiados_en?: string; cambiados_por?: string }
export type Registro = { id: number; en: string; persona_id: string | null; persona: string; accion: string; tema: string; texto: string; importe: number | null; medio: string | null; deshacible: boolean }
export type Item = { id: string; producto: string; nombre: string; rubro: string; cantidad: string | null; unidad?: string | null; lista_id?: string | null; carrito_por?: string | null; motivo: string | null; por: string | null; no_habia: boolean; sku: string | null }
export type ListaCompra = { id: string; nombre: string | null; fecha: string | null }
export type Sugerencia = { producto: string; nombre: string; rubro: string; cantidad: string | null; unidad?: string | null; origen: string; motivo: string }
export type EstadoCompras = { items: Item[]; sugerencias: Sugerencia[]; frecuentes: string[]; aprendiendo: boolean; semana: string; turno: string | null; hecha: boolean
  listas?: ListaCompra[]; compras: { id: string; en: string; persona_id: string; total: number | null; negocio: string | null; productos: number; con_precios: boolean }[]; negocios: string[]
  comidas: { id: string; nombre: string; ingredientes: { nombre: string; cantidad: string | null }[] }[]; menu: Record<string, string> }
export type Estado = {
  compras: EstadoCompras; tope_aumento: number
  yo: Persona; hoy: string; ahora: string; personas: Persona[]; conceptos: Concepto[]; eliminados?: Concepto[]; pagos: Pago[]; pedidos: Pedido[]; tandas: Tanda[]
  proximo_reparto: string; reparto_salteado: boolean; cosas?: { id: string; texto: string; dia: string; hora: string | null; para: string | null; creada_por: string }[]; es_responsable_cisterna: boolean; recordar_agua?: string | null; agua_recordada?: { por: string; en: string } | null; responsable_cisterna: string; mensaje_aguatero: string | null
  url_mercado_pago: string; vapid: string | null; mis_dispositivos: number
  admin: null | { uso?: { mb: number; avisos: number }; config: Record<string, string>; latidos: { proceso: string; ultimo: string; ok: boolean; detalle: string | null }[] | null; toques: Record<string, number> | null
    avisos: { id: string; titulo: string; cuerpo: string; para: string; momento: string; estado: string; abierto_en: string | null; respondido_en: string | null; error: string | null }[]
    feriados: { fecha: string; nombre: string; tipo: string }[] | null }
}
export type Respuesta = { ok: boolean; mensaje: string; historial_id?: number; enCola?: boolean }
type EnCola = { accion: string; datos: unknown; clave: string; en: string }

export const leer = <T,>(k: string, d: T): T => { try { return JSON.parse(localStorage.getItem(k) ?? '') as T } catch { return d } }
export const guardar = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)) } catch { /* sin espacio */ } }

const enviar = (x: EnCola) => supa.rpc('hacer', { p_accion: x.accion, p_datos: x.datos, p_clave: x.clave, p_en: x.en })
// Sin conexión, error del servidor o sesión por renovar: se guarda y se reintenta.
const reintentable = (s: number) => s === 0 || s === 401 || s === 408 || s === 429 || s >= 500

export async function hacer(accion: string, datos: unknown = {}): Promise<Respuesta> {
  const x: EnCola = { accion, datos, clave: crypto.randomUUID(), en: new Date().toISOString() }
  const cola = leer<EnCola[]>('cola', [])
  if (!cola.length && navigator.onLine) {
    const { data, error, status } = await enviar(x)
    if (!error) return data as Respuesta
    if (!reintentable(status)) return { ok: false, mensaje: 'No se pudo guardar. Probá de nuevo' }
  }
  guardar('cola', [...leer<EnCola[]>('cola', []), x])
  return { ok: true, enCola: true, mensaje: 'No hay internet. Lo guardé y lo envío cuando vuelva' }
}

let vaciando = false
export async function vaciarCola(avisar: (m: string) => void) {
  if (vaciando || !navigator.onLine) return
  vaciando = true
  try {
    for (let cola = leer<EnCola[]>('cola', []); cola.length; cola = leer<EnCola[]>('cola', [])) {
      const { data, error, status } = await enviar(cola[0])
      if (error && reintentable(status)) break
      guardar('cola', leer<EnCola[]>('cola', []).slice(1))
      if (error) avisar('Algo que estaba guardado no se pudo enviar')
      else if (!(data as Respuesta).ok) avisar((data as Respuesta).mensaje)
      else if (cola.length === 1) avisar('Volvió internet. Ya se envió todo')
    }
  } finally { vaciando = false }
}

export const toque = (que: string) => { void supa.rpc('registrar_toque', { p_que: que }).then(() => {}) }

// ---------- Notificaciones ----------
export const esIphone = /iPhone|iPad/.test(navigator.userAgent)
export const instalada = matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true
export const puedeAvisos = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window

export async function activarAvisos(vapid: string, preguntar: boolean): Promise<boolean> {
  if (!puedeAvisos) return false
  if (Notification.permission !== 'granted' && (!preguntar || await Notification.requestPermission() !== 'granted')) return false
  const reg = await navigator.serviceWorker.ready
  const s = await reg.pushManager.getSubscription() ?? await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: vapid })
  const { error } = await supa.rpc('guardar_suscripcion', { p_datos: s.toJSON(), p_dispositivo: esIphone ? 'iPhone' : /Android/.test(navigator.userAgent) ? 'Android' : 'Computadora' })
  return !error
}
