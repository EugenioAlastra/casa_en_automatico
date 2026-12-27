import { expect, test } from 'vitest'
import { csv, cuandoVence, frasePago, leerImporte, pesos } from '../src/util'
test('importes', () => {
  expect(['32500', '32.500', '$ 32.500,50', '1.250.000', '12.5', '', 'abc', '0', '-5'].map(leerImporte)).toEqual([32500, 32500, 32500.5, 1250000, 12.5, null, null, null, null])
  expect(pesos(1234567.4)).toBe('$1.234.567'); expect(pesos(null)).toBe('Importe a confirmar')
  expect(frasePago(18000, 'ALIAS.DE.EJEMPLO')).toBe('Transferir $18.000 al alias ALIAS.DE.EJEMPLO')
})
test('vencimientos', () => {
  expect(cuandoVence('2027-01-05', false, '2027-01-02')).toBe('Vence el martes 5')
  expect(cuandoVence('2027-01-01', false, '2026-12-31')).toBe('Vence mañana')
  expect(cuandoVence('2027-01-05', false, '2027-01-07')).toBe('Venció el martes 5')
  expect(cuandoVence('2027-02-10', false, '2027-01-07')).toBe('Vence el 10 de febrero')
})
test('csv', () => { expect(csv([{ a: 'x;"y"', b: 5, c: '=1+1' }])).toBe('\ufeff"a";"b";"c"\r\n"x;""y""";"5";"\'=1+1"') })
