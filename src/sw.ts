/// <reference lib="webworker" />
import { createHandlerBoundToURL, precacheAndRoute, cleanupOutdatedCaches } from 'workbox-precaching'
import { clientsClaim } from 'workbox-core'

declare const self: ServiceWorkerGlobalScope & { __WB_MANIFEST: { url: string; revision: string | null }[] }
type Accion = { id: string; titulo: string; url?: string }
type Mensaje = { titulo: string; cuerpo: string; acciones: Accion[]; tokens: string[]; ver: string; etiqueta: string }

self.skipWaiting(); clientsClaim()
precacheAndRoute(self.__WB_MANIFEST); cleanupOutdatedCaches()
const inicio = createHandlerBoundToURL('/index.html')
self.addEventListener('fetch', e => {
  if (e.request.mode === 'navigate' && new URL(e.request.url).origin === self.location.origin)
    e.respondWith(inicio({ request: e.request, event: e, url: new URL(e.request.url) }))
})

const URL_BASE = import.meta.env.VITE_SUPABASE_URL, CLAVE = import.meta.env.VITE_SUPABASE_KEY
const responder = async (token: string, accion: string) => {
  const r = await fetch(`${URL_BASE}/rest/v1/rpc/responder_aviso`, { method: 'POST', keepalive: true,
    headers: { 'Content-Type': 'application/json', apikey: CLAVE }, body: JSON.stringify({ p_token: token, p_accion: accion }) })
  if (!r.ok) throw new Error(String(r.status))
  return await r.json() as { ok: boolean; mensaje: string }
}
const mostrar = (titulo: string, o: NotificationOptions & { actions?: { action: string; title: string }[]; renotify?: boolean }) => self.registration.showNotification(titulo, { icon: '/icono-192.png', badge: '/icono-192.png', lang: 'es-AR', ...o })

self.addEventListener('push', e => {
  const m = e.data?.json() as Mensaje
  e.waitUntil(mostrar(m.titulo, { body: m.cuerpo, tag: m.etiqueta, renotify: true, data: m, requireInteraction: true, actions: m.acciones.map(a => ({ action: a.id, title: a.titulo })) }))
})

const abrirApp = async (ver: string) => {
  const url = ver ? `/?ver=${encodeURIComponent(ver)}` : '/'
  const [c] = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
  if (c) { c.postMessage({ ver }); await c.focus() } else await self.clients.openWindow(url)
}

self.addEventListener('notificationclick', e => {
  const m = e.notification.data as Mensaje | null
  e.notification.close()
  if (!m?.tokens) { e.waitUntil(abrirApp('')); return }
  const a = m.acciones.find(x => x.id === e.action)
  if (a?.url) {
    // Primero abrir: el navegador solo lo permite enseguida después del toque.
    e.waitUntil(Promise.all([self.clients.openWindow(a.url), responder(m.tokens[0], a.id).catch(() => {})])); return
  }
  if (!a || a.id === 'ver') {
    e.waitUntil(Promise.all([abrirApp(m.ver), ...m.tokens.map(t => responder(t, 'ver').catch(() => {}))])); return
  }
  e.waitUntil(responder(m.tokens[0], a.id)
    .then(r => mostrar(r.ok ? 'Listo' : m.titulo, { body: r.mensaje, tag: m.etiqueta, silent: true, data: { ...m, acciones: [] } }))
    .catch(() => mostrar(m.titulo, { body: 'No hay internet y no quedó registrado. Tocá acá para abrir la app.', tag: m.etiqueta, data: { ...m, acciones: [] } })))
})
