// Recibe el aviso del sensor de la cisterna (desde MacroDroid). La clave viaja en la dirección y la valida la base.
import { createClient } from 'npm:@supabase/supabase-js@2'

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })

Deno.serve(async req => {
  if (req.method !== 'POST' && req.method !== 'GET') return new Response('No', { status: 405 })
  const q = new URL(req.url).searchParams
  const { data, error } = await db.rpc('sensor_cisterna', { p_clave: q.get('clave') ?? '', p_estado: q.get('estado') ?? '' })
  if (error) { console.error(error.code); return new Response('No', { status: error.code === '42501' ? 401 : 500 }) }
  return Response.json(data)
})
