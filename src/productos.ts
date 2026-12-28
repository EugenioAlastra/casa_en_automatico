const limpiar = (t: string) => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
const RUBROS: [string, RegExp][] = [
  ['Congelados', /congelad|helado/],
  ['Limpieza', /lavandina|detergente|jabon (en polvo|liquido|para la ropa)|suavizante|esponja|trapo|bolsa.*(residuo|basura|consorcio)|limpia|desengras|papel (higienico|de cocina)|rollo|servilleta|desodorante de ambiente|insecticida/],
  ['Perfumería', /shampoo|champu|acondicionador|jabon|pasta (de dientes|dental)|cepillo|desodorante|algodon|panal|toallita|maquina de afeitar|crema (de afeitar|corporal|de manos)|alcohol/],
  ['Mascotas', /perro|gato|balanceado|piedrita/],
  ['Panadería', /\bpan(es|cito|citos)?\b(?! rallado)|factura|tortita|medialuna|prepizza|tapa(s)? (de|para) (tarta|empanada|pascualina)|bizcocho/],
  ['Lácteos y huevos', /(?<!de )leche(?! condensada)|yogur|queso|manteca|crema|huevo|ricota|muzza|postrecito/],
  ['Fiambrería', /jamon|salame|mortadela|salchicha|paleta|panceta|fiambre/],
  ['Carnicería', /carne|pollo|milanesa|bife|asado|cerdo|chorizo|morcilla|molida|nalga|peceto|pechuga|pata muslo|pescado|merluza|hamburguesa|costeleta/],
  ['Almacén', /tomate (triturado|en lata)|pure de tomate|salsa|extracto|caldo|en lata|lata de/],
  ['Verdulería', /papa(?!s fritas)|batata|cebolla|tomate|lechuga|zanahoria|zapallo|zapallito|acelga|espinaca|morron|pimiento|ajo\b|ajos|limon|naranja|manzana|banana|pera|uva|durazno|frutilla|mandarina|palta|choclo|berenjena|pepino|remolacha|brocoli|coliflor|repollo|rucula|perejil|albahaca|puerro|verdeo|fruta|verdura|kiwi|melon|sandia|ciruela/],
  ['Bebidas', /gaseosa|coca|agua|jugo|vino|cerveza|soda|fernet|sprite|fanta/],
  ['Almacén', /arroz|fideo|harina|azucar|yerba|cafe|\bte\b|aceite|\bsal\b|vinagre|polenta|lenteja|garbanzo|poroto|galletita|mermelada|dulce|cacao|atun|mayonesa|ketchup|mostaza|avena|cereal|pan rallado|especia|oregano|pimienta|pimenton|comino|snack|papas fritas|mate cocido|edulcorante|miel|levadura|leche condensada|gelatina|flan/],
]
export const TODOS_LOS_RUBROS = ['Verdulería', 'Carnicería', 'Fiambrería', 'Lácteos y huevos', 'Panadería', 'Almacén', 'Bebidas', 'Congelados', 'Limpieza', 'Perfumería', 'Mascotas', 'Otros']
export const rubroDe = (n: string) => RUBROS.find(([, r]) => r.test(limpiar(n)))?.[0] ?? 'Otros'
export const esBasico = (n: string) => /^(sal( fina| gruesa)?|aceite.*|vinagre.*|pimienta|oregano|pimenton.*|comino|especias?|condimentos?|laurel|aji molido|nuez moscada|ajo)$/.test(limpiar(n).trim())

const NUM: Record<string, string> = { un: '1', una: '1', uno: '1', dos: '2', tres: '3', cuatro: '4', cinco: '5', seis: '6', siete: '7', ocho: '8', nueve: '9', diez: '10', doce: '12', media: '½', medio: '½' }
const UNIDAD = 'kilos?|kg|gramos|grs?|litros?|lts?|paquetes?|maples?|docenas?|latas?|botellas?|cajas?|bolsas?|sachets?|potes?|frascos?|atados?|bidones|bidón|bandejas?|rollos?|unidades'
export type Nuevo = { nombre: string; cantidad?: string; unidad?: string; rubro: string; basico: boolean }
/** Cantidad y unidad juntas, para leer: "1,5 kg". */
export const cuanto = (x: { cantidad?: string | null; unidad?: string | null }) => [x.cantidad, x.unidad].filter(Boolean).join(' ')
/** "2 leches, un maple de huevos y pan" → tres productos con su cantidad. No separa los que ya se conocen ("jamón y queso"). */
export function leerProductos(texto: string, conocidos: string[] = []): Nuevo[] {
  const sabe = new Set(conocidos.map(limpiar))
  const partes = texto.split(/[;\n]+|,(?!\d)|(?<!\d),/).flatMap(p => sabe.has(limpiar(p.trim())) ? [p] : p.split(/\s+y\s+/i))
  return partes.map(p => p.trim().replace(/\.$/, '')).filter(Boolean).map(p => {
    // "papas 1,5 kg" o "morcilla 4 a 6": la cantidad después del nombre.
    const f = p.match(new RegExp(`^(\\D.*?)\\s+(\\d+(?:[.,/]\\d+)?(?:\\s+a\\s+\\d+)?)\\s*(${UNIDAD})?$`, 'i'))
    if (f && !NUM[f[1].split(' ')[0].toLowerCase()]) return { nombre: f[1][0].toUpperCase() + f[1].slice(1), cantidad: f[2], unidad: f[3]?.toLowerCase(), rubro: rubroDe(f[1]), basico: esBasico(f[1]) }
    const m = p.match(new RegExp(`^(?:(\\d+(?:[.,]\\d+)?|½|${Object.keys(NUM).join('|')})\\s+|(\\d+(?:[.,]\\d+)?)(?=[a-z]))?(?:(${UNIDAD})\\s+(?:de\\s+)?)?(.+)$`, 'i'))
    const n = m && (m[1] ?? m[2]), u = m?.[3], nombre = (m?.[4] ?? p).trim()
    const num = n ? NUM[n.toLowerCase()] ?? n : u ? '1' : ''
    return { nombre: nombre[0].toUpperCase() + nombre.slice(1), cantidad: num || undefined, unidad: u?.toLowerCase(), rubro: rubroDe(nombre), basico: esBasico(nombre) }
  })
}
