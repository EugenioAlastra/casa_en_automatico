import type { Estado, Pago } from './api'
import { cuandoVence, diasEntre, diaTxt, pesos } from './util'

/** Algo para hacer, en el día que corresponde. `hora` solo cuando el horario importa. */
export type Cosa = { clave: string; dia: string; limite?: string; hora?: string; titulo: string; nota?: string; urgente?: string; pago?: Pago; bidones?: boolean; propia?: boolean; ir?: 'pagos' | 'compras' | 'agua' }
export const DIAS = 7
export const sumar = (f: string, n: number) => new Date(Date.parse(f + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10)
/** Verde: faltan 5 días o más. Amarillo: de 4 a 2. Rojo: mañana, hoy o vencido. */
export const tono = (hoy: string, limite: string) => { const d = diasEntre(hoy, limite); return d >= 5 ? 'verde' : d >= 2 ? 'amarillo' : 'rojo' }
const mayor = (a: string, b: string) => a > b ? a : b

export function agenda(e: Estado): { cosas: Cosa[]; despues: Cosa[]; luego: Pago[] } {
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
    cosas.push({ clave: p.id, dia, limite: p.vence, titulo: `${c.tipo === 'aprobacion' ? 'Aprobar' : c.tipo === 'debito' ? ya ? 'Confirmar débito' : c.pide_saldo === false ? 'Se debita' : 'Revisar saldo' : 'Pagar'}: ${c.nombre}${plata}`, urgente: ya ? v : undefined, nota: [ya ? '' : c.tipo === 'debito' ? v.replace('Vence', 'Se debita') : v, quien(responsable)].filter(Boolean).join(' · '), ir: 'pagos', pago: toca && dia === hoy ? p : undefined })
    if (p.vence > dia && p.vence <= fin && !p.vence_estimado) cosas.push({ clave: 'v' + p.id, dia: p.vence, titulo: `${c.tipo === 'debito' ? 'Se debita' : 'Último día'}: ${c.nombre}`, nota: c.tipo === 'debito' ? 'Se cobra solo' : quien(responsable), ir: 'pagos' })
  }
  // Bidones: solo si alguien avisó que hay que sacarlos, el día que pasa el repartidor y antes de las 09:00.
  const t = e.tandas.find(x => x.estado !== 'cambiados')
  if (t?.estado === 'afuera') cosas.push({ clave: t.id, dia: mayor(hoy, t.fecha_prevista), titulo: 'Bidones afuera', bidones: true })
  else if (t) cosas.push({ clave: t.id, dia: mayor(e.proximo_reparto, t.fecha_prevista), hora: '07:00', titulo: 'Sacar los bidones', bidones: true })
  // Lo que anotó la familia. Si pasó el día y nadie lo marcó, sigue en hoy.
  for (const k of e.cosas ?? []) cosas.push({ clave: k.id, dia: mayor(hoy, k.dia), hora: k.dia < hoy ? undefined : k.hora ?? undefined, titulo: k.texto, urgente: k.dia < hoy ? `Era para el ${diaTxt(k.dia)}` : undefined, nota: quien(k.para), propia: true })
  // Cada lista con fecha va en su día. La que no tiene fecha es la compra de la semana.
  for (const l of e.compras.listas ?? []) {
    const xs = e.compras.items.filter(i => i.lista_id === l.id), f = l.fecha; if (!f) continue
    cosas.push({ clave: `lista:${l.id}`, dia: mayor(hoy, f), titulo: `Comprar${l.nombre ? ': ' + l.nombre : ''} · ${xs.length} ${xs.length === 1 ? 'producto' : 'productos'}`, urgente: f < hoy ? `Era para el ${diaTxt(f)}` : undefined, limite: f, nota: xs.slice(0, 3).map(i => i.nombre).join(', ') + (xs.length > 3 ? '…' : ''), ir: 'compras' })
  }
  const n = e.compras.items.filter(i => !i.lista_id).length
  if (n && !e.compras.hecha) cosas.push({ clave: 'compras', dia: hoy, limite: sumar(e.compras.semana, 3), titulo: `Compras · ${n} ${n === 1 ? 'producto' : 'productos'}`, nota: e.compras.turno ? quien(e.compras.turno) : 'Nadie se anotó todavía', ir: 'compras' })
  // Primero lo que no tiene horario (lo vencido arriba de todo) y después por hora.
  const orden = (c: Cosa) => c.dia + (c.hora ?? (c.urgente ? '' : '00'))
  cosas.sort((a, b) => orden(a) < orden(b) ? -1 : orden(a) > orden(b) ? 1 : 0)
  return { cosas: cosas.filter(c => c.dia <= fin), despues: cosas.filter(c => c.dia > fin), luego }
}
