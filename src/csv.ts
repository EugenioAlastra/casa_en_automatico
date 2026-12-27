import { leerImporte } from './util'
export type Fila = { fecha: string; nombre: string; categoria?: string; importe: number; consumo?: number; unidad?: string }
/** Lee una planilla con columnas fecha, nombre, importe y, si están, categoria, consumo y unidad. */
export function leerCsv(t: string): { filas: Fila[]; mal: number } | null {
  const ls = t.replace(/^\ufeff/, '').split(/\r?\n/).filter(l => l.trim()); if (ls.length < 2) return null
  const sep = [';', '\t', ','].sort((a, b) => ls[0].split(b).length - ls[0].split(a).length)[0]
  const partir = (l: string) => [...(l + sep).matchAll(new RegExp(`(?:"((?:[^"]|"")*)"|([^${sep}]*))${sep}`, 'g'))].map(m => (m[1]?.replace(/""/g, '"') ?? m[2]).trim())
  const cab = partir(ls[0]).map(c => c.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')), i = (...n: string[]) => cab.findIndex(c => n.includes(c))
  const f = i('fecha'), n = i('nombre', 'gasto', 'concepto', 'que', 'servicio', 'descripcion'), m = i('importe', 'monto', 'total', 'precio'), c = i('categoria', 'rubro'), k = i('consumo'), u = i('unidad')
  if (f < 0 || n < 0 || m < 0) return null
  let mal = 0
  const filas = ls.slice(1).flatMap(l => {
    const x = partir(l), d = x[f]?.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/), fecha = d ? `${d[3]}-${d[2].padStart(2, '0')}-${d[1].padStart(2, '0')}` : /^\d{4}-\d{2}-\d{2}$/.test(x[f]) ? x[f] : '', importe = leerImporte(x[m] ?? '')
    if (!fecha || Number.isNaN(Date.parse(fecha)) || !importe || !x[n]) { mal++; return [] }
    return [{ fecha, nombre: x[n], importe, categoria: c >= 0 ? x[c] : undefined, consumo: k >= 0 ? leerImporte(x[k] ?? '') ?? undefined : undefined, unidad: u >= 0 ? x[u] : undefined }]
  })
  return { filas, mal }
}
