import { createRoot } from 'react-dom/client'
import { App } from './App'
import './estilo.css'
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  let habia = !!navigator.serviceWorker.controller
  navigator.serviceWorker.register('/sw.js').then(r => {
    document.addEventListener('visibilitychange', () => { if (!document.hidden) r.update().catch(() => {}) })
  })
  // La app se actualiza sola, pero nunca mientras alguien la está usando.
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!habia) { habia = true; return }
    if (document.hidden) location.reload()
    else document.addEventListener('visibilitychange', () => { if (document.hidden) location.reload() }, { once: true })
  })
}
createRoot(document.getElementById('app')!).render(<App />)
