// Manda las notificaciones y revisa los feriados. La llama solo Supabase Cron, con una clave interna.
import { createClient } from 'npm:@supabase/supabase-js@2'
import webpush from 'npm:web-push@3.6.7'
import { agrupar } from './grupos.ts'

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })
const rpc = async (f: string, p: Record<string, unknown> = {}) => {
  const { data, error } = await db.rpc(f, p)
  if (error) throw new Error(`${f}: ${error.message}`)
  return data
}

async function enviar(aj: Record<string, string>) {
  webpush.setVapidDetails(Deno.env.get('SUPABASE_URL')!, aj.vapid_publica, aj.vapid_privada)
  let enviados = 0, fallos = 0
  // La segunda vuelta manda el aviso al administrador si algo falló en la primera.
  for (let vuelta = 0; vuelta < 2; vuelta++) {
    const envios = agrupar(await rpc('tareas_tomar'))
    if (!envios.length) break
    await Promise.all(envios.map(async e => {
      const vencidas: string[] = []; const errores: string[] = []; let ok = false
      await Promise.all((e.suscripciones as webpush.PushSubscription[]).map(async s => {
        try {
          await webpush.sendNotification(s, JSON.stringify(e.mensaje), { TTL: 86400, urgency: 'high', timeout: 10000 })
          ok = true
        } catch (x) {
          const codigo = (x as { statusCode?: number }).statusCode
          if (codigo === 404 || codigo === 410) vencidas.push(s.endpoint)
          errores.push(`${codigo ?? ''} ${(x as Error).message}`)
        }
      }))
      ok ? enviados++ : fallos++
      await rpc('tareas_cerrar', { p_ids: e.ids, p_ok: ok, p_error: ok ? null : errores.join('; ') || 'No tiene los avisos activados en ningún celular', p_vencidas: vencidas })
    }))
  }
  return { enviados, fallos }
}

async function feriados() {
  const anio = Number(new Intl.DateTimeFormat('en', { timeZone: 'America/Argentina/Mendoza', year: 'numeric' }).format(new Date()))
  const r: unknown[] = []
  for (const a of [anio, anio + 1]) {
    try {
      const res = await fetch(`https://api.argentinadatos.com/v1/feriados/${a}`, { signal: AbortSignal.timeout(10000) })
      if (!res.ok) throw new Error(`La fuente respondió ${res.status}`)
      r.push(await rpc('tareas_feriados', { p_anio: a, p_lista: await res.json() }))
    } catch (x) {
      r.push(await rpc('tareas_feriados', { p_anio: a, p_lista: [], p_error: (x as Error).message }))
    }
  }
  return r
}

// Inflación oficial (INDEC, publicada por ArgentinaDatos) y temperatura de la zona (Open-Meteo). No se manda ningún dato de la familia.
async function fuentes() {
  const errores: string[] = []
  const traer = async (que: string, u: string) => {
    try { const r = await fetch(u, { signal: AbortSignal.timeout(20000) }); if (!r.ok) throw new Error(`respondió ${r.status}`); return await r.json() } catch (x) { errores.push(`${que}: ${(x as Error).message}`); return null }
  }
  const dia = (n: number) => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10)
  const [ipc, clima] = await Promise.all([traer('Inflación', 'https://api.argentinadatos.com/v1/finanzas/indices/inflacion'),
    traer('Clima', `https://archive-api.open-meteo.com/v1/archive?latitude=-32.9&longitude=-68.8&start_date=${dia(480)}&end_date=${dia(2)}&daily=temperature_2m_mean&timezone=America%2FArgentina%2FMendoza`)])
  return await rpc('tareas_fuentes', { p_ipc: ipc, p_clima: clima?.daily ?? null, p_error: errores.join('; ') || null })
}

Deno.serve(async req => {
  try {
    let aj = await rpc('tareas_ajustes') as Record<string, string>
    if (!aj?.clave_tareas || req.headers.get('x-clave') !== aj.clave_tareas) return new Response('No', { status: 401 })
    if (!aj.vapid_publica) {
      const k = webpush.generateVAPIDKeys()
      await rpc('tareas_iniciar', { p_publica: k.publicKey, p_privada: k.privateKey })
      aj = await rpc('tareas_ajustes') as Record<string, string>
    }
    const { tarea } = await req.json()
    return Response.json(tarea === 'feriados' ? await feriados() : tarea === 'fuentes' ? await fuentes() : tarea === 'iniciar' ? { ok: true } : await enviar(aj))
  } catch (x) {
    console.error(x)
    return Response.json({ error: (x as Error).message }, { status: 500 })
  }
})
