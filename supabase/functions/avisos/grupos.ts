export type Accion = { id: string; titulo: string; url?: string }
export type Aviso = {
  id: string; token: string; para: string; tipo: string; titulo: string; cuerpo: string; acciones: Accion[]
  entidad: string | null; entidad_id: string | null; clave: string; momento: string; suscripciones: unknown[]
}
export type Envio = {
  para: string; ids: string[]; suscripciones: unknown[]
  mensaje: { titulo: string; cuerpo: string; acciones: Accion[]; tokens: string[]; ver: string; etiqueta: string }
}

/** Un solo aviso por persona cuando coinciden varios pagos, y nunca dos por la misma cosa. */
export function agrupar(avisos: Aviso[]): Envio[] {
  const salida: Envio[] = []
  const grupos = new Map<string, Aviso[]>()
  for (const a of avisos) {
    const k = a.tipo === 'pago' ? `${a.para}|pagos` : a.entidad ? `${a.para}|${a.tipo}|${a.entidad}|${a.entidad_id}` : `${a.para}|${a.id}`
    grupos.set(k, [...(grupos.get(k) ?? []), a])
  }
  for (const lista of grupos.values()) {
    // De cada pago (u otra cosa) queda solo el aviso más reciente.
    const ultimos = [...new Map(lista.map(a => [a.entidad_id ?? a.id, a])).values()]
    const a = ultimos[ultimos.length - 1]
    const varios = ultimos.length > 1
    salida.push({
      para: a.para, ids: lista.map(x => x.id), suscripciones: a.suscripciones,
      mensaje: {
        titulo: varios ? `Hay ${ultimos.length} pagos pendientes` : a.titulo,
        cuerpo: varios ? ultimos.map(x => `${x.titulo}: ${x.cuerpo}`).join('\n') : a.cuerpo,
        acciones: varios ? [{ id: 'ver', titulo: 'Ver los pagos' }] : a.acciones.slice(0, 2),
        tokens: ultimos.map(x => x.token),
        ver: varios ? 'pagos' : a.entidad ? `${a.entidad}:${a.entidad_id}` : '',
        etiqueta: varios ? 'pagos' : a.entidad ? `${a.tipo}:${a.entidad_id}` : a.clave,
      },
    })
  }
  return salida
}
