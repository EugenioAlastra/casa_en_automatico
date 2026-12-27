// Busca productos en el catálogo público de Carrefour (entrega en Las Heras). Solo para la familia, con su sesión.
// No arma ni paga nada: devuelve opciones para que una persona elija.
import { createClient } from 'npm:@supabase/supabase-js@2'

const CAB = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type' }
const BUSCAR = 'https://www.carrefour.com.ar/api/catalog_system/pub/products/search'
type Producto = { items: { itemId: string; nameComplete: string; sellers: { sellerId: string; commertialOffer: { Price: number; AvailableQuantity: number } }[] }[] }
const traer = async (u: string) => {
  const r = await fetch(u, { signal: AbortSignal.timeout(12000) })
  if (!r.ok) throw new Error(`El supermercado respondió ${r.status}`)
  return (await r.json() as Producto[]).flatMap(p => p.items.slice(0, 1)).flatMap(i => {
    const o = i.sellers.find(s => s.sellerId === '1')?.commertialOffer
    return o && o.AvailableQuantity > 0 && o.Price > 0 ? [{ sku: i.itemId, nombre: i.nameComplete, precio: o.Price }] : []
  })
}

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: CAB })
  const fin = (o: unknown, status = 200) => Response.json(o, { status, headers: CAB })
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } }, auth: { persistSession: false } })
  const { data: familia } = await db.rpc('soy_de_la_casa')
  if (familia !== true) return fin({ error: 'Sin permiso' }, 401)
  try {
    const { productos } = await req.json() as { productos: { nombre: string; sku?: string | null }[] }
    const lista = productos.slice(0, 60), r: Record<string, unknown[]> = {}
    // De a cinco, para no cargar el sitio.
    for (let i = 0; i < lista.length; i += 5) await Promise.all(lista.slice(i, i + 5).map(async p => {
      const elegido = p.sku && /^\d+$/.test(p.sku) ? await traer(`${BUSCAR}?fq=skuId:${p.sku}`).catch(() => []) : []
      r[p.nombre] = elegido.length ? elegido : await traer(`${BUSCAR}/${encodeURIComponent(p.nombre.slice(0, 60).replace(/[/?#%]/g, ' '))}?_from=0&_to=11`).catch(() => [])
    }))
    return fin(r)
  } catch (x) { console.error(x); return fin({ error: (x as Error).message }, 502) }
})
