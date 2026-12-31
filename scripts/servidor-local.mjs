// Base de prueba en memoria, con las mismas reglas que Supabase. Uso: npm run local
// No es para producción: acepta cualquier sesión.
import { createServer } from 'node:http'
import { readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'

const raiz = new URL('..', import.meta.url)
const db = new PGlite()
const preparar = readFileSync(new URL('tests/base.ts', raiz), 'utf8').match(/PREPARAR = `([\s\S]*?)`/)[1]
await db.exec(preparar)
for (const f of ['20261227000100_base', '20261227000200_acciones', '20261227000400_feriados_trasladables', '20261227000600_botones_ultimo_dia', '20261228000100_compras', '20261228000200_correo_y_sensor', '20261228000300_panel', '20261228000500_pagos_configurables', '20261228000600_estadisticas', '20261228000700_pagar_con_numero', '20261228000800_dos_facturas', '20261228000900_comprobantes', '20261228001000_importe_variable', '20261228001100_transferencia_variable', '20261228001200_copiar_mensaje', '20261228001300_sensor_espera', '20261228001400_demoras', '20261228001500_a_quien_le_toca', '20261228001600_agenda', '20261228001700_cosas_y_bidones', '20261228001800_bidones_hasta_las_9', '20261228001900_compras_columnas', '20261228002000_listas', '20261228002100_juntar_listas', '20261228002200_hacer_compras', '20261228002300_tildes', '20261228002400_recordar_agua', '20261228002500_recordar_whatsapp', '20261228002600_debito_simple']) await db.exec(readFileSync(new URL(`supabase/migrations/${f}.sql`, raiz), 'utf8'))
const usuarios = {}
for (const [q, n] of [['admin', 'Administrador'], ['mama', 'Mamá'], ['papa', 'Papá'], ['hermana', 'Hermana']]) {
  const { rows: [u] } = await db.query(`insert into auth.users(email,email_confirmed_at) values ($1,now()) returning id`, [`${q}@ejemplo.com`])
  await db.query('update personas set user_id=$1, email=$2 where nombre=$3', [u.id, `${q}@ejemplo.com`, n]); usuarios[q] = u.id
}
const cab = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*', 'Content-Type': 'application/json' }
createServer(async (req, res) => {
  const fin = (c, o) => { res.writeHead(c, cab); res.end(JSON.stringify(o ?? null)) }
  if (req.method === 'OPTIONS') return fin(200)
  let t = ''; for await (const x of req) t += x
  if (req.url === '/usuarios') return fin(200, usuarios)
  if (req.url === '/sql') { try { return fin(200, (await db.exec(t)).at(-1)?.rows) } catch (e) { return fin(400, { message: e.message }) } }
  const f = req.url.match(/^\/rest\/v1\/rpc\/([a-z_]+)$/)?.[1]
  if (!f) return fin(404, {})
  let sub = ''; try { sub = JSON.parse(Buffer.from(req.headers.authorization.split('.')[1], 'base64url')).sub ?? '' } catch { /* anónimo */ }
  const p = Object.entries(JSON.parse(t || '{}')).filter(([k]) => k !== 'p_en') // la hora la pone la base simulada, no el reloj real del navegador
  try {
    const r = await db.transaction(async tx => {
      await tx.exec(`set local role ${sub ? 'authenticated' : 'anon'}; set local request.jwt.claim.sub='${sub.replace(/[^0-9a-f-]/g, '')}'`)
      return (await tx.query(`select ${f}(${p.map(([k], i) => `${k} => $${i + 1}`)}) r`, p.map(x => x[1]))).rows[0].r
    })
    fin(200, r)
  } catch (e) { fin(e.code === '42501' ? 403 : 400, { message: e.message, code: e.code }) }
}).listen(54321, () => console.log('Base local en http://localhost:54321', usuarios))
