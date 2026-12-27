import { useCallback, useEffect, useState } from 'react'
import { supa, type Registro } from './api'
import { Boton, useCasa } from './casa'
import { csv, momentoTxt, pesos } from './util'

type Filtro = { persona: string; tema: string; desde: string; hasta: string }
const pedir = async (f: Filtro, antes: number | null, limite: number) => {
  const { data, error } = await supa.rpc('ver_historial', { p_persona: f.persona || null, p_tema: f.tema || null, p_desde: f.desde || null, p_hasta: f.hasta || null, p_antes: antes, p_limite: limite })
  if (error) throw error
  return data as Registro[]
}

export function Historial({ tema = '', completo = false }: { tema?: string; completo?: boolean }) {
  const { e, hacer, avisar } = useCasa()
  const [f, setF] = useState<Filtro>({ persona: '', tema, desde: '', hasta: '' })
  const [filas, setFilas] = useState<Registro[] | null>(null); const [mas, setMas] = useState(false); const [falla, setFalla] = useState(false)
  const n = completo ? 50 : 10
  const cargar = useCallback(async (antes: number | null, previas: Registro[]) => {
    try { const r = await pedir(f, antes, n); setFilas([...previas, ...r]); setMas(r.length === n); setFalla(false) } catch { setFalla(true) }
  }, [f, n])
  useEffect(() => { void cargar(null, []) }, [cargar, e])
  const bajar = async () => {
    try {
      const r = await pedir(f, null, 5000)
      const url = URL.createObjectURL(new Blob([csv(r.map(x => ({ Fecha: momentoTxt(x.en), 'Fecha ISO': x.en, Quién: x.persona, Qué: x.texto, Tema: x.tema, Importe: x.importe ?? '', Medio: x.medio ?? '' })))], { type: 'text/csv' }))
      Object.assign(document.createElement('a'), { href: url, download: `historial-${e.hoy}.csv` }).click(); setTimeout(() => URL.revokeObjectURL(url), 5000)
    } catch { avisar('No hay internet. Probá de nuevo más tarde') }
  }
  const campo = (k: keyof Filtro) => ({ value: f[k], onChange: (ev: { target: { value: string } }) => setF({ ...f, [k]: ev.target.value }) })
  return <section><h2 className="seccion">Quién hizo qué</h2>
    <details className="filtros"><summary>Filtrar o descargar</summary>
      <label>Persona<select {...campo('persona')}><option value="">Todos</option>{e.personas.map(p => <option key={p.id} value={p.id}>{p.nombre}</option>)}<option value="sistema">El sistema</option></select></label>
      {!tema && <label>Tema<select {...campo('tema')}><option value="">Todos</option><option value="pagos">Pagos</option><option value="agua">Agua</option><option value="compras">Compras</option>{e.yo.es_admin && <option value="config">Configuración</option>}</select></label>}
      <label>Desde<input type="date" {...campo('desde')} /></label><label>Hasta<input type="date" {...campo('hasta')} /></label>
      <Boton onClick={bajar}>Descargar planilla (CSV)</Boton></details>
    {falla && <p className="ayuda">No hay internet. El historial aparece cuando vuelva.</p>}
    {filas?.length === 0 && <p className="ayuda">Todavía no hay registros.</p>}
    <ul className="historial">{filas?.map(x => <li key={x.id} className={x.persona_id ? '' : 'sistema'}>
      <span>{x.texto}{x.importe != null && ` · ${pesos(x.importe)}`}{x.medio && ` · ${({ efectivo: 'en efectivo', mercado_pago: 'Mercado Pago', debito: 'débito automático', aprobacion: 'aprobado en el banco', enlace: 'enlace de la factura', presencial: 'en persona' } as Record<string, string>)[x.medio] ?? x.medio}`}</span>
      <small>{momentoTxt(x.en)}{!x.persona_id && ' · automático'}</small>
      {x.deshacible && <Boton tipo="texto" nombre={`Deshacer: ${x.texto}`} onClick={() => hacer('deshacer', { historial_id: x.id })}>Deshacer</Boton>}</li>)}</ul>
    {mas && <Boton onClick={() => cargar(filas!.at(-1)!.id, filas!)}>Ver más</Boton>}
  </section>
}
