import type { Estado, Pago } from './api'
import { cuandoVence, diasEntre, pesos } from './util'

/** Algo para hacer, en el día que corresponde. `hora` solo cuando el horario importa. */
export type Cosa = { clave: string; dia: string; hora?: string; titulo: string; nota?: string; urgente?: string; pago?: Pago; bidones?: boolean; ir?: 'pagos' | 'compras' | 'agua' }
export const DIAS = 7
export const sumar = (f: string, n: number) => new Date(Date.parse(f + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10)
const mayor = (a: string, b: string) => a > b ? a : b

export function agenda(e: Estado): { cosas: Cosa[]; luego: Pago[] } {
  const hoy = e.hoy, fin = sumar(hoy, DIAS - 1), cosas: Cosa[] = [], luego: Pago[] = []
  const quien = (id?: string | null) => !id ? '' : id === e.yo.id ? 'Te toca a vos' : `Le toca a ${e.personas.find(p => p.id === id)?.nombre}`
  for (const p of e.pagos.filter(x => x.estado === 'pendiente')) {
    const c = e.conceptos.find(x => x.id === p.concepto_id); if (!c) continue
    const espera = c.tipo === 'factura' && p.vence_estimado && !p.importe_confirmado // todavía no hay nada para pagar
    const saldo = c.tipo === 'debito' && !!p.saldo_ok_en && p.vence >= hoy // ya hay saldo: solo queda que se debite
    const dia = mayor(hoy, saldo ? p.vence : p.avisa_desde ?? sumar(p.vence, -10))
    if (espera || dia > fin) { if (diasEntre(hoy, p.vence) <= 31) luego.push(p); continue }
    const responsable = p.anotado ?? (c.id === 'patentes' ? null : c.responsable), toca = c.id === 'patentes' ? (p.anotado ? p.anotado === e.yo.id : e.yo.avisa_patentes || e.yo.es_admin) : responsable === e.yo.id
    const plata = p.importe != null ? ` · ${pesos(p.importe)}${p.importe_confirmado ? '' : ' (a confirmar)'}` : ''
    if (saldo) { cosas.push({ clave: p.id, dia, titulo: `Se debita: ${c.nombre}${plata}`, nota: 'Se cobra solo' }); continue }
    const v = dia > hoy && p.vence === dia ? 'Vence ese día' : cuandoVence(p.vence, !!p.vence_estimado, hoy), ya = p.vence <= hoy && !p.vence_estimado
    cosas.push({ clave: p.id, dia, titulo: `${c.tipo === 'aprobacion' ? 'Aprobar' : c.tipo === 'debito' ? ya ? 'Confirmar débito' : 'Revisar saldo' : 'Pagar'}: ${c.nombre}${plata}`, urgente: ya ? v : undefined, nota: [ya ? '' : c.tipo === 'debito' ? v.replace('Vence', 'Se debita') : v, quien(responsable)].filter(Boolean).join(' · '), ir: 'pagos', pago: toca && dia === hoy ? p : undefined })
    if (p.vence > dia && p.vence <= fin && !p.vence_estimado) cosas.push({ clave: 'v' + p.id, dia: p.vence, titulo: `${c.tipo === 'debito' ? 'Se debita' : 'Último día'}: ${c.nombre}`, nota: c.tipo === 'debito' ? 'Se cobra solo' : quien(responsable), ir: 'pagos' })
  }
  // Bidones: se sacan la noche anterior al reparto, o ese día antes de las 08:00.
  const t = e.tandas.find(x => x.estado !== 'cambiados'), noche = (f: string) => f <= hoy ? { dia: hoy, hora: '07:00' } : { dia: sumar(f, -1), hora: '20:00' }
  if (t?.estado === 'afuera') cosas.push({ clave: t.id, dia: mayor(hoy, t.fecha_prevista), titulo: 'Bidones afuera', bidones: true })
  else if (t) cosas.push({ clave: t.id, ...noche(t.fecha_prevista), titulo: 'Sacar los bidones', bidones: true })
  const sacados = e.tandas.find(x => x.estado === 'cambiados' && x.afuera_en)?.afuera_en
  for (const f of e.repartos ?? []) {
    if (t ? f <= t.fecha_prevista : sacados && f === e.proximo_reparto && diasEntre(sacados.slice(0, 10), f) <= 3) continue
    const cuando = noche(f)
    cosas.push({ clave: 'r' + f, ...cuando, titulo: 'Sacar los bidones, si hay vacíos', nota: f === hoy ? 'Pasa hoy el repartidor' : 'Al otro día pasa el repartidor', ir: 'agua', bidones: !t && cuando.dia === hoy && (e.yo.avisa_bidones || e.yo.es_admin) })
  }
  const n = e.compras.items.length
  if (n && !e.compras.hecha) cosas.push({ clave: 'compras', dia: hoy, titulo: `Compras · ${n} ${n === 1 ? 'producto' : 'productos'}`, nota: e.compras.turno ? quien(e.compras.turno) : 'Nadie se anotó todavía', ir: 'compras' })
  // Primero lo que no tiene horario (lo vencido arriba de todo) y después por hora.
  const orden = (c: Cosa) => c.dia + (c.hora ?? (c.urgente ? '' : '00'))
  return { cosas: cosas.filter(c => c.dia <= fin).sort((a, b) => orden(a) < orden(b) ? -1 : orden(a) > orden(b) ? 1 : 0), luego }
}
