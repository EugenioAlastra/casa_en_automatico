import { useEffect, useState } from 'react'
import { supa, type Item } from './api'
import { Boton, useCasa } from './casa'
import { cuanto } from './productos'
import { pesos } from './util'

type Opcion = { sku: string; nombre: string; precio: number }
const TIENDA = 'https://www.carrefour.com.ar'
/** Cuántos paquetes son: "2 paquetes" son 2, "2 kilos" no se sabe. */
export const unidades = (c: string | null) => Number(c?.match(/^(\d+)(?: (paquete|caja|lata|botella|sachet|pote|frasco|bolsa|maple|unidad|rollo|bidon|bidón)\w*)?$/)?.[1] ?? 1)
/** El sitio reordena las cantidades cuando son distintas, así que el enlace lleva una de cada uno. */
export const enlaceCarrito = (skus: string[]) => `${TIENDA}/checkout/cart/add?sc=1&${[...new Set(skus)].map(s => `sku=${s}&qty=1&seller=1`).join('&')}`

export function CompraOnline({ items }: { items: Item[] }) {
  const { hacer, hoja } = useCasa()
  const [op, setOp] = useState<Record<string, Opcion[]> | null>(null); const [falla, setFalla] = useState(false); const [el, setEl] = useState<Record<string, string>>({})
  const [lista] = useState(items)
  const buscar = async () => {
    setFalla(false)
    const { data, error } = await supa.functions.invoke('super', { body: { productos: lista.map(i => ({ nombre: i.nombre, sku: i.sku })) } })
    if (error) { setFalla(true); return }
    const d = data as Record<string, Opcion[]>; setOp(d); setEl(Object.fromEntries(lista.filter(i => i.sku && d[i.nombre]?.some(o => o.sku === i.sku)).map(i => [i.id, i.sku!])))
  }
  useEffect(() => { void buscar() }, []) // eslint-disable-line
  const elegidos = lista.flatMap(i => { const o = op?.[i.nombre]?.find(x => x.sku === el[i.id]); return o ? [{ ...o, i, n: unidades(cuanto(i)) }] : [] }), subir = elegidos.filter(x => x.n > 1)
  return <><h2>Comprar por internet</h2><p className="ayuda">Carrefour entrega en Las Heras. Elegí cada producto una sola vez: la próxima ya queda elegido.</p>
    {!op && !falla && <p>Buscando los productos…</p>}{falla && <><p>No se pudo consultar el supermercado.</p><Boton onClick={buscar}>Probar de nuevo</Boton></>}
    {op && lista.map(i => <label key={i.id}>{i.nombre}{cuanto(i) && ` · ${cuanto(i)}`}<select value={el[i.id] ?? ''} onChange={ev => {
      const s = ev.target.value; setEl({ ...el, [i.id]: s }); void hacer('elegir_super', { producto: i.producto, sku: s || null, nombre: op[i.nombre].find(o => o.sku === s)?.nombre })
    }}><option value="">{op[i.nombre]?.length ? 'No agregar' : 'No se encontró'}</option>{op[i.nombre]?.map(o => <option key={o.sku} value={o.sku}>{pesos(o.precio)} · {o.nombre}</option>)}</select></label>)}
    {elegidos.length > 0 && <><p><strong>{pesos(elegidos.reduce((t, x) => t + x.precio * x.n, 0))}</strong> aproximado, sin el envío</p>
      {subir.length > 0 && <p className="alerta">El carrito lleva uno de cada uno. Ahí subí la cantidad de: {subir.map(x => `${x.i.nombre.toLowerCase()} (${x.n})`).join(', ')}.</p>}
      <a className="boton principal" href={enlaceCarrito(elegidos.map(x => x.sku))} target="_blank" rel="noreferrer">Armar el carrito</a><p className="ayuda">Revisalo y pagalo en la página de Carrefour. La app no paga nada.</p></>}
    <Boton tipo="texto" onClick={() => hoja(null)}>Volver</Boton></>
}
