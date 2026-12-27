export const ZONA = 'America/Argentina/Mendoza'
export const pesos = (n: number | null | undefined) => n == null ? 'Importe a confirmar' : '$' + Math.round(Number(n)).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.')
/** Acepta "32500", "32.500", "$ 32.500,50". Devuelve null si no se entiende. */
export function leerImporte(t: string): number | null {
  let s = t.replace(/[$\s]/g, '')
  if (!s) return null
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.')
  else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '')
  return /^\d+(\.\d{1,2})?$/.test(s) && Number(s) > 0 ? Number(s) : null
}
const aDia = (f: string) => new Date(f + 'T12:00:00Z')
export const diasEntre = (a: string, b: string) => Math.round((aDia(b).getTime() - aDia(a).getTime()) / 864e5)
export const diaTxt = (f: string) => new Intl.DateTimeFormat('es-AR', { weekday: 'long', day: 'numeric', timeZone: 'UTC' }).format(aDia(f)).replace(',', '')
export const mesTxt = (f: string) => new Intl.DateTimeFormat('es-AR', { month: 'long', timeZone: 'UTC' }).format(aDia(f))
export const fechaTxt = (f: string) => new Intl.DateTimeFormat('es-AR', { day: 'numeric', month: 'long', timeZone: 'UTC' }).format(aDia(f))
export const momentoTxt = (t: string) => new Intl.DateTimeFormat('es-AR', { weekday: 'short', day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: ZONA }).format(new Date(t)).replace(/(\d)-(\d)/, '$1/$2')
export const diaDe = (t: string) => new Intl.DateTimeFormat('en-CA', { timeZone: ZONA }).format(new Date(t))
export function cuandoVence(vence: string, estimado: boolean, hoy: string) {
  const d = diasEntre(hoy, vence)
  if (estimado) return d < 0 ? 'Ya puede haber vencido' : d === 0 ? 'Puede vencer desde hoy' : `Puede vencer desde el ${d < 7 ? diaTxt(vence) : fechaTxt(vence)}`
  return d < 0 ? `Venció el ${diaTxt(vence)}` : d === 0 ? 'Vence hoy' : d === 1 ? 'Vence mañana' : d < 7 ? `Vence el ${diaTxt(vence)}` : `Vence el ${fechaTxt(vence)}`
}
export const frasePago = (importe: number, alias: string) => `Transferir ${pesos(importe)} al alias ${alias}`
export function csv(filas: Record<string, unknown>[]) {
  if (!filas.length) return ''
  // Un apóstrofo evita que la planilla ejecute un texto como si fuera una fórmula.
  const c = (v: unknown) => { let s = String(v ?? ''); if (/^[=+\-@\t]/.test(s) && Number.isNaN(Number(s))) s = "'" + s; return `"${s.replace(/"/g, '""')}"` }
  const k = Object.keys(filas[0])
  return '\ufeff' + [k, ...filas.map(f => k.map(x => f[x]))].map(f => f.map(c).join(';')).join('\r\n')
}
export function bajarCsv(nombre: string, filas: Record<string, unknown>[]) {
  const url = URL.createObjectURL(new Blob([csv(filas)], { type: 'text/csv' }))
  Object.assign(document.createElement('a'), { href: url, download: `${nombre}.csv` }).click(); setTimeout(() => URL.revokeObjectURL(url), 5000)
}
