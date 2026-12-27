import { leerImporte } from './util'
export type Renglon = { texto: string; importe: number; cantidad: number; unidad: string | null }
export type Ticket = { total: number | null; fecha: string | null; negocio: string | null; renglones: Renglon[] }

/** Código QR de una factura electrónica argentina: trae total y fecha exactos. Lo demás (CUIT, etc.) se descarta. */
export function leerQr(t: string): { total: number; fecha: string } | null {
  try {
    const u = new URL(t); if (u.protocol !== 'https:' || !/(^|\.)(afip|arca)\.gob\.ar$/.test(u.hostname)) return null
    const d = JSON.parse(atob((u.searchParams.get('p') ?? '').replace(/ /g, '+').replace(/-/g, '+').replace(/_/g, '/')))
    return Number(d.importe) > 0 && /^\d{4}-\d{2}-\d{2}$/.test(d.fecha) ? { total: Number(d.importe), fecha: d.fecha } : null
  } catch { return null }
}
const PLATA = String.raw`-?\$?\s*(\d{1,3}(?:[.\s]\d{3})+[.,]\d{2}|\d+[.,]\d{2})`
const plata = (t: string) => { const s = t.replace(/[$\s]/g, ''); return leerImporte(/\.\d{2}$/.test(s) ? s.slice(0, -3).replace(/[.,]/g, '') + ',' + s.slice(-2) : s) }
const NO = /sub\s?total|total|iva|i\.v\.a|vuelto|efectivo|tarjeta|cuit|c\.u\.i\.t|descuento|dto\b|ahorro|bonif|redondeo|cambio|pago|visa|master|d[eé]bito|cr[eé]dito|mercado ?pago|cajero|fecha|ticket|cae\b|puntos|promo|imp(uesto)?s?\b|ing\.? ?brutos|domicilio/i

/** Lo leído es una propuesta: siempre se muestra para confirmar. Lo dudoso queda vacío. */
export function leerTicket(texto: string): Ticket {
  const ls = texto.split('\n').map(l => l.replace(/[|_~*]/g, ' ').replace(/\s+/g, ' ').trim()).filter(Boolean)
  const fin = new RegExp(PLATA + String.raw`\s*[A-Z%]?$`), totales: number[] = [], renglones: Renglon[] = []
  let cant: { n: number; u: string | null; p: number } | null = null
  for (const l of ls) {
    const m = l.match(fin), n = m && plata(m[1])
    if (/(^|\s)total\b/i.test(l) && !/sub|iva|ahorro|descuento|articulos|unidades/i.test(l)) { if (n) totales.push(n); continue }
    // "2 x 1.200,00" o "0,450 kg x 8.000,00": la cantidad del producto que sigue o del que está en la misma línea.
    const q = l.match(new RegExp(String.raw`(\d+(?:[.,]\d{1,3})?)\s*(kg|k|lt|un|u)?\.?\s*[xX×]\s*` + PLATA, 'i'))
    const nq = q && { n: Number(q[1].replace(',', '.')), u: /^k/i.test(q[2] ?? '') || /[.,]\d{3}$/.test(q[1]) ? 'kg' : null, p: plata(q[3]) ?? 0 }
    if (NO.test(l) || !m || !n) { if (nq && nq.n > 0 && !NO.test(l)) cant = nq; continue }
    let nombre = l.slice(0, m.index).replace(q?.[0] ?? '\0', ' ').replace(/^\W*\d{6,14}\s+/, '').replace(/\(?\b(21|10[.,]5|27)([.,]00)?\s?%?\)?\s*$/, '').replace(/[^\p{L}\p{N}.,%/ ]/gu, ' ').replace(/\s+/g, ' ').trim()
      .replace(/\b(\d?[1-9]?[05]00|250|750)6$/, '$1G') // la G final de "500G" suele leerse como un 6
    if (nq && nq.n > 0 && !/\p{L}{3}/u.test(nombre)) { cant = nq; continue }
    if (l.slice(m.index).startsWith('-') || !/\p{L}{3}/u.test(nombre)) continue
    const c = nq ?? cant, ok = c && Math.abs(c.n * c.p - n) <= Math.max(1, n * .01)
    renglones.push({ texto: nombre.slice(0, 60), importe: n, cantidad: ok ? c.n : 1, unidad: ok ? c.u : null }); cant = null
  }
  const f = texto.match(/\b(\d{1,2})[/\-.](\d{1,2})[/\-.](20\d{2}|\d{2})\b/), distintos = [...new Set(totales)]
  const fecha = f && +f[2] <= 12 && +f[2] > 0 && +f[1] <= 31 && +f[1] > 0 ? `${f[3].length === 2 ? '20' + f[3] : f[3]}-${f[2].padStart(2, '0')}-${f[1].padStart(2, '0')}` : null
  const neg = ['Carrefour', 'Vea', 'Átomo', 'Changomás', 'Jumbo', 'Disco', 'Coto', 'Día', 'Makro', 'Vital', 'Maxiconsumo', 'Yaguar'].find(x => new RegExp(`(^|[^\\p{L}])${x.normalize('NFD').replace(/[\u0300-\u036f]/g, '')}([^\\p{L}]|$)`, 'iu').test(ls.slice(0, 8).join(' ').normalize('NFD').replace(/[\u0300-\u036f]/g, ''))) ?? null
  return { total: distintos.length === 1 ? distintos[0] : null, fecha, negocio: neg === 'Día' && !/dia\s*%|supermercados? dia/i.test(ls.slice(0, 8).join(' ')) ? null : neg, renglones }
}
/** Propone el producto de siempre para un nombre abreviado: primero lo ya confirmado, después lo que estaba en la compra. */
export function proponerNombre(texto: string, alias: Record<string, string>, comprados: string[]): string {
  const n = (t: string) => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().replace(/\s+/g, ' '), sing = (w: string) => w.length > 3 ? w.replace(/s$/, '') : w
  const k = n(texto).split(' ').map(sing).join(' '); if (alias[k]) return alias[k]
  const ps = k.split(/[^a-z0-9]+/), hit = comprados.filter(c => { const w = n(c).split(' ').map(sing).filter(x => x.length > 2); return w.length > 0 && w.every(x => ps.some(p => p === x || (p.length >= 4 && x.startsWith(p)))) })
  return hit.length === 1 ? hit[0] : texto[0].toUpperCase() + texto.slice(1).toLowerCase()
}
