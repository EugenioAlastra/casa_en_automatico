import { PGlite } from '@electric-sql/pglite'
import { readFileSync } from 'node:fs'

export const PREPARAR = `
create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
grant usage on schema public to anon, authenticated, service_role;
create schema auth; grant usage on schema auth to authenticated;
create table auth.users (id uuid primary key default gen_random_uuid(), email text, email_confirmed_at timestamptz);
create table auth.identities (user_id uuid, provider text, identity_data jsonb);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
`
export type Quien = 'admin' | 'mama' | 'papa' | 'hermana'
const NOMBRES: Record<Quien, string> = { admin: 'Administrador', mama: 'Mamá', papa: 'Papá', hermana: 'Hermana' }

let copia: Blob | undefined

/** `demoras`: Papá recibe los avisos de demoras del administrador, como en la casa real. */
export async function casa(ahora: string, demoras = false) {
  const db = new PGlite(copia ? { loadDataDir: copia } : {})
  if (!copia) {
    await db.exec(PREPARAR)
    for (const f of ['20261227000100_base', '20261227000200_acciones', '20261227000400_feriados_trasladables', '20261227000600_botones_ultimo_dia', '20261228000100_compras', '20261228000200_correo_y_sensor', '20261228000300_panel', '20261228000500_pagos_configurables', '20261228000600_estadisticas', '20261228000700_pagar_con_numero', '20261228000800_dos_facturas', '20261228000900_comprobantes', '20261228001000_importe_variable', '20261228001100_transferencia_variable', '20261228001200_copiar_mensaje', '20261228001300_sensor_espera', '20261228001400_demoras', '20261228001500_a_quien_le_toca', '20261228001600_agenda', '20261228001700_cosas_y_bidones', '20261228001800_bidones_hasta_las_9', '20261228001900_compras_columnas', '20261228002000_listas', '20261228002100_juntar_listas', '20261228002200_hacer_compras', '20261228002300_tildes', '20261228002400_recordar_agua', '20261228002500_recordar_whatsapp', '20261228002600_debito_simple'])
      await db.exec(readFileSync(new URL(`../supabase/migrations/${f}.sql`, import.meta.url), 'utf8'))
    for (const q of Object.keys(NOMBRES)) {
      const r = await db.query<{ id: string }>(`insert into auth.users(email, email_confirmed_at) values ($1, now()) returning id`, [`${q}@ejemplo.com`])
      await db.query(`update personas set user_id=$1, email=$2 where nombre=$3`, [r.rows[0].id, `${q}@ejemplo.com`, NOMBRES[q as Quien]])
    }
    copia = await db.dumpDataDir('none') as Blob
  }
  const fila = async <T = any>(sql: string, p: any[] = []) => (await db.query<T>(sql, p)).rows
  const uno = async <T = any>(sql: string, p: any[] = []) => (await fila<T>(sql, p))[0]
  const ids = Object.fromEntries(await Promise.all((Object.keys(NOMBRES) as Quien[]).map(async q => [q, await uno(`select id, user_id from personas where nombre=$1`, [NOMBRES[q]])])))
  const reloj = (t: string) => db.exec(`set app.ahora = '${t}-03'`)
  await reloj(ahora)
  if (!demoras) await db.exec('update personas set avisa_demoras = false')
  // Ejecuta como lo haría la app: con el rol "authenticated" y la sesión de esa persona.
  const como = async <T = any>(q: Quien | null, sql: string, p: any[] = []): Promise<T[]> => db.transaction(async tx => {
    await tx.exec(`set local role ${q ? 'authenticated' : 'anon'}; set local request.jwt.claim.sub = '${q ? ids[q].user_id : ''}'`)
    return (await tx.query<T>(sql, p)).rows
  })
  const hacer = async (q: Quien, accion: string, datos: any = {}, clave: string | null = null, en: string | null = null) =>
    (await como(q, `select hacer($1,$2,$3,$4) r`, [accion, datos, clave, en]))[0].r as { ok: boolean; mensaje: string; historial_id: number }
  const estado = async (q: Quien) => (await como(q, `select estado_app() r`))[0].r
  const avisos = (donde = 'true') => fila(`select a.*, p.nombre, to_char(momento at time zone 'America/Argentina/Mendoza','YYYY-MM-DD HH24:MI') cuando
    from avisos a join personas p on p.id=a.para where a.estado='pendiente' and ${donde} order by momento, p.orden`)
  const pago = (clave: string) => uno(`select * , vence::text v from pagos where clave=$1`, [clave])
  return { db, fila, uno, ids, reloj, como, hacer, estado, avisos, pago }
}
