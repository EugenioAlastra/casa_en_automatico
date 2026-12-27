import { expect, test } from 'vitest'
import { agrupar, type Aviso } from '../supabase/functions/avisos/grupos'
const a = (x: Partial<Aviso>): Aviso => ({ id: crypto.randomUUID(), token: 't', para: 'mama', tipo: 'pago', titulo: 'Gas', cuerpo: '$1.', acciones: [{ id: 'pagado', titulo: 'Ya' }], entidad: 'pago', entidad_id: 'g', clave: 'k', momento: '', suscripciones: [], ...x })
test('dos pagos distintos salen en un solo aviso', () => {
  const r = agrupar([a({}), a({ titulo: 'Expensas', entidad_id: 'e', cuerpo: '$2.' })])
  expect(r.length).toBe(1); expect(r[0].ids.length).toBe(2)
  expect(r[0].mensaje).toMatchObject({ titulo: 'Hay 2 pagos pendientes', cuerpo: 'Gas: $1.\nExpensas: $2.', ver: 'pagos' })
})
test('dos avisos del mismo pago se mandan una vez, con el texto más nuevo', () => {
  const r = agrupar([a({ cuerpo: 'viejo' }), a({ cuerpo: 'nuevo' })])
  expect(r.length).toBe(1); expect(r[0].ids.length).toBe(2); expect(r[0].mensaje.cuerpo).toBe('nuevo')
})
test('no mezcla personas ni temas', () => {
  expect(agrupar([a({}), a({ para: 'admin' }), a({ tipo: 'cisterna', entidad: 'pedido', entidad_id: 'p' })]).length).toBe(3)
})
