import type { Item } from './api'
import { cuanto } from './productos'

type Cant = { cantidad?: string | null; unidad?: string | null }
/** Una cantidad como rango: "0,5", "0.5", "1/2", "1 ½" o "4 a 6". Null si no se puede sumar sin adivinar. */
export function leerCantidad(t?: string | null): [number, number] | null {
  const s = (t ?? '').trim().toLowerCase().replace(/(\d)?\s*½/g, (_, n) => n ? `${n},5` : '0,5')
  const uno = (x: string) => {
    const f = x.match(/^(?:(\d+)\s+)?(\d+)\/(\d+)$/); if (f) return +f[3] ? +(f[1] ?? 0) + +f[2] / +f[3] : null
    // "1.500" puede ser mil quinientos o uno y medio.
    return /^\d+([.,]\d+)?$/.test(x) && !/^[1-9]\d{0,2}[.,]\d{3}$/.test(x) ? +x.replace(',', '.') : null
  }
  const r = s.split(/\s*(?:\ba\b|-)\s*/).map(uno)
  return r.length > 2 || r.some(n => n == null) ? null : [r[0]!, r[r.length - 1]!]
}
const IGUALES: [string, RegExp][] = [['', /^(u|un|unidad|unidade)?$/], ['kg', /^(kg|kilo|kilogramo|k)$/], ['g', /^(g|gr|gramo)$/], ['l', /^(l|lt|litro)$/], ['ml', /^(ml|cc|mililitro)$/]]
/** "Kilos", "kg." y "KG" son la misma unidad. */
const unidad = (u?: string | null) => { const s = (u ?? '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f.]/g, '').replace(/s$/, ''); return IGUALES.find(([, r]) => r.test(s))?.[0] ?? s }
const A_CHICA: Record<string, [string, number]> = { kg: ['peso', 1000], g: ['peso', 1], l: ['volumen', 1000], ml: ['volumen', 1] }

const escribir = (r: [number, number], coma: boolean) => { const n = (x: number) => { const s = String(Math.round(x * 1000) / 1000); return coma ? s.replace('.', ',') : s }; return r[0] === r[1] ? n(r[0]) : `${n(r[0])} a ${n(r[1])}` }
const conComa = (a: Cant, b: Cant) => !`${a.cantidad}${b.cantidad}`.includes('.') || `${a.cantidad}${b.cantidad}`.includes(',')
const igual = (a: Cant, b: Cant) => !cuanto(a) && !cuanto(b)

/** La suma, solo si es la misma unidad y las dos cantidades se entienden. Si no, null: hay que preguntar. */
export function sumarCantidad(a: Cant, b: Cant): { cantidad: string; unidad: string } | null {
  if (igual(a, b)) return { cantidad: '', unidad: '' }
  const x = leerCantidad(a.cantidad), y = leerCantidad(b.cantidad)
  if (!x || !y || unidad(a.unidad) !== unidad(b.unidad)) return null
  const u = (y[1] !== 1 && b.unidad) || a.unidad || b.unidad || ''
  return { cantidad: escribir([x[0] + y[0], x[1] + y[1]], conComa(a, b)), unidad: u }
}
/** Lo que se le ofrece a la persona cuando no se pueden sumar solas. */
export function opciones(a: Cant, b: Cant): { texto: string; cantidad: string; unidad: string }[] {
  const r: { texto: string; cantidad: string; unidad: string }[] = [], x = leerCantidad(a.cantidad), y = leerCantidad(b.cantidad), p = A_CHICA[unidad(a.unidad)], q = A_CHICA[unidad(b.unidad)]
  if (x && y && p && q && p[0] === q[0]) { // kilos con gramos: se puede sumar en la unidad más grande
    const m = Math.max(p[1], q[1]), s = { cantidad: escribir([0, 1].map(i => (x[i] * p[1] + y[i] * q[1]) / m) as [number, number], conComa(a, b)), unidad: (p[1] >= q[1] ? a.unidad : b.unidad) ?? '' }
    r.push({ texto: `Sumar: ${cuanto(s)}`, ...s }) }
  const ta = cuanto(a), tb = cuanto(b)
  if (ta && tb && ta.length + tb.length < 88) r.push({ texto: `Llevar las dos: ${ta} + ${tb}`, cantidad: `${ta} + ${tb}`, unidad: '' })
  for (const [t, z] of [[ta, a], [tb, b]] as const) if (t) r.push({ texto: `Solo ${t}`, cantidad: z.cantidad ?? '', unidad: z.unidad ?? '' })
  return r
}
export type Suma = { item: string; con: string; vio: string; cantidad: string; unidad: string }
export const suma = (a: Item, b: Item, r: Cant): Suma => ({ item: a.id, con: b.id, vio: `${cuanto(a)}|${cuanto(b)}`, cantidad: r.cantidad ?? '', unidad: r.unidad ?? '' })
/** Los que se mueven y ya están en la otra lista. */
export const repetidos = (mueven: Item[], destino: Item[]) => mueven.flatMap(a => { const b = destino.find(x => x.producto === a.producto && x.id !== a.id); return b ? [{ a, b }] : [] })
