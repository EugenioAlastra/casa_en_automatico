// Dibuja los íconos de la app. Uso: node scripts/iconos.mjs
import { createRequire } from 'node:module'
const { chromium } = createRequire('/')('playwright')
const b = await chromium.launch(); const p = await b.newPage()
for (const [n, t, e, r] of [['icono-192', 192, .62, .22], ['icono-512', 512, .62, .22], ['icono-180', 180, .6, 0], ['icono-maskable', 512, .48, 0]]) {
  await p.setViewportSize({ width: t, height: t })
  await p.setContent(`<body style="margin:0;background:transparent"><div style="width:${t}px;height:${t}px;background:#1c1c1c;border-radius:${t * r}px;display:grid;place-items:center">
  <svg width="${t * e}" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 11 12 3l9 8v10H3z"/><path d="m8.5 14.5 2.5 2.5 4.5-5"/></svg></div>`)
  await p.screenshot({ path: `public/${n}.png`, omitBackground: true })
}
await b.close()
