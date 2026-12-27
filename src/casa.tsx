import { createContext, useContext, useEffect, useRef, type ReactNode } from 'react'
import type { Concepto, Estado, Pago, Respuesta } from './api'

export type Casa = {
  e: Estado
  hacer: (accion: string, datos?: unknown) => Promise<Respuesta>
  avisar: (mensaje: string) => void
  hoja: (contenido: ReactNode | null) => void
  ir: (pestania: string, filtro?: string) => void
  nombre: (id?: string | null) => string
  concepto: (id: string) => Concepto
}
export const Contexto = createContext<Casa>(null as never)
export const useCasa = () => useContext(Contexto)

export function Boton({ children, onClick, tipo = '', disabled, nombre }: { children: ReactNode; onClick: () => unknown; tipo?: string; disabled?: boolean; nombre?: string }) {
  const ocupado = useRef(false)
  return <button type="button" className={`boton ${tipo}`} disabled={disabled} aria-label={nombre} onClick={async () => {
    if (ocupado.current) return // dos toques seguidos cuentan como uno
    ocupado.current = true
    try { await onClick() } finally { ocupado.current = false }
  }}>{children}</button>
}

export function Hoja({ children, cerrar }: { children: ReactNode; cerrar: () => void }) {
  const r = useRef<HTMLDialogElement>(null)
  useEffect(() => { const d = r.current!; if (!d.open) d.showModal(); return () => d.close() }, [])
  return <dialog ref={r} className="hoja" onCancel={ev => { ev.preventDefault(); cerrar() }}>{children}</dialog>
}

export const debePagar = (e: Estado, p: Pago) => p.anotado === e.yo.id || e.conceptos.find(c => c.id === p.concepto_id)?.responsable === e.yo.id

export function useCopiar() {
  const { avisar, hoja } = useCasa()
  return async (texto: string, que: string) => {
    try { await navigator.clipboard.writeText(texto); avisar(`${que} copiado`); return true }
    catch { hoja(<><h2>Copialo a mano</h2><p className="copiable">{texto}</p><Boton onClick={() => hoja(null)}>Volver</Boton></>); return false }
  }
}
