// Recorre la app en tamaño celular con los cuatro usuarios, sobre la base local.
import { createRequire } from 'node:module'
import { spawn, execSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import assert from 'node:assert/strict'
const { chromium, devices } = createRequire('/')('playwright')
const fotos = process.env.FOTOS ?? 'test-results'; mkdirSync(fotos, { recursive: true })
const env = { ...process.env, VITE_SUPABASE_URL: 'http://localhost:54321', VITE_SUPABASE_KEY: 'local' }
execSync('npx vite build --outDir node_modules/.recorrido --emptyOutDir', { env, stdio: 'pipe' })
const hijos = [spawn('node', ['scripts/servidor-local.mjs'], { stdio: 'inherit' }), spawn('node', ['node_modules/vite/bin/vite.js', 'preview', '--outDir', 'node_modules/.recorrido', '--port', '4173', '--strictPort'], { stdio: 'ignore' })]
const B = 'http://localhost:54321', W = 'http://localhost:4173'
const sql = async s => { const r = await fetch(B + '/sql', { method: 'POST', body: s }); const j = await r.json(); assert(r.ok, j.message); return j }
const reloj = t => sql(`set app.ahora='${t}-03'`)
let nav, codigo = 0
try {
  for (let i = 0; i < 60; i++) { try { await fetch(B + '/usuarios'); await fetch(W); break } catch { await new Promise(r => setTimeout(r, 250)) } }
  const us = await (await fetch(B + '/usuarios')).json()
  nav = await chromium.launch({ channel: 'chromium' }) // el modo completo permite notificaciones
  const errores = []
  const entrar = async (q, disp = 'Pixel 7', guia = 3, extra = {}) => {
    const ctx = await nav.newContext({ ...devices[disp], defaultBrowserType: undefined, locale: 'es-AR', permissions: disp === 'Pixel 7' ? ['clipboard-read', 'clipboard-write'] : [], ...extra })
    const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url'), exp = Math.floor(Date.now() / 1000) + 86400
    const s = { access_token: `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: us[q], exp, role: 'authenticated' })}.x`, refresh_token: 'x', token_type: 'bearer', expires_in: 86400, expires_at: exp, user: { id: us[q], email: q + '@ejemplo.com' } }
    await ctx.addInitScript(([s, g]) => { if (!localStorage.getItem('sb-localhost-auth-token')) { localStorage.setItem('sb-localhost-auth-token', JSON.stringify(s)); if (g) localStorage.setItem('guia', g) } }, [s, guia])
    const p = await ctx.newPage(); p.on('pageerror', e => errores.push(`${q}: ${e.message}`))
    await p.goto(W); await p.getByRole('heading', { name: 'Hoy', exact: true }).waitFor()
    return p
  }
  const b = (p, n) => p.getByRole('button', { name: n, exact: true })
  const toast = (p, t) => p.locator('.toast', { hasText: t }).waitFor({ timeout: 5000 })
  const foto = (p, n, full = false) => p.screenshot({ path: `${fotos}/${n}.png`, fullPage: full })
  const revisar = async p => { // nada se sale de la pantalla y los botones son grandes
    const r = await p.evaluate(() => ({ ancho: document.documentElement.scrollWidth - innerWidth, chicos: [...document.querySelectorAll('.simple main .tarjeta .boton')].filter(x => x.offsetHeight && x.offsetHeight < 56).map(x => x.textContent), letra: parseFloat(getComputedStyle(document.querySelector('.app')).fontSize) }))
    assert.equal(r.ancho, 0, 'se sale de la pantalla'); assert.deepEqual(r.chicos, []); return r
  }

  await reloj('2027-01-04 19:40'); await sql('select privado.cada_hora()')
  // Administrador: configura
  const adm = await entrar('admin'); await b(adm, 'Configurar').click()
  await adm.getByText('Pagos: alias, importes y responsables').click()
  for (const [n, alias, imp] of [['Expensas', 'BARRIO.EJEMPLO.MP', '95.000'], ['Bidones de agua', 'BIDON.EJEMPLO.MP', '24.500'], ['Camión de agua', 'CAMION.EJEMPLO.MP', '80.000'], ['Cuota de la camioneta', '', '410000'], ['Cuota del auto', '', '350000']]) {
    const f = adm.locator('form.bloque', { has: adm.getByRole('heading', { name: n, exact: true }) })
    await f.getByLabel('Alias o CBU').fill(alias); await f.getByLabel('Titular').fill('Titular Ejemplo'); await f.getByLabel('Importe habitual').fill(imp)
    await f.getByRole('button', { name: 'Guardar' }).click(); await toast(adm, 'Listo'); await adm.waitForTimeout(150)
  }
  await adm.getByText('Camión de agua y Mercado Pago').click(); await adm.getByLabel(/Teléfono del aguatero/).fill('5492610000000')
  await adm.locator('form', { has: adm.getByLabel(/Teléfono del aguatero/) }).getByRole('button', { name: 'Guardar' }).click(); await toast(adm, 'Listo')
  await adm.getByText('Cargar una factura o importe').click()
  const fac = adm.locator('details', { hasText: 'Cargar una factura' }).first(), sel = fac.locator('select').first()
  await sel.selectOption({ label: (await sel.locator('option').allTextContents()).find(x => x.startsWith('Gas')) })
  await fac.locator('[name=importe]').fill('32500'); await fac.locator('[name=vence]').fill('2027-01-05'); await fac.locator('[name=enlace]').fill('https://pagos.ejemplo.com/f')
  await adm.locator('form', { has: adm.getByLabel('Enlace del botón de pago') }).getByRole('button', { name: 'Guardar' }).click(); await toast(adm, 'Listo')
  await revisar(adm); await foto(adm, 'admin-config', true)

  // Mamá: guía, expensas por Mercado Pago
  const ma = await entrar('mama', 'Pixel 7', 0); await foto(ma, 'mama-guia')
  await b(ma, 'Seguir').click(); await b(ma, 'Seguir').click(); await b(ma, 'Empezar').click()
  assert((await revisar(ma)).letra >= 18); await foto(ma, 'mama-hoy', true)
  const exp = ma.locator('article', { has: ma.getByRole('heading', { name: 'Expensas' }) })
  await ma.context().route(/mercadopago/, r => r.fulfill({ body: 'mp' }))
  const [mp] = await Promise.all([ma.context().waitForEvent('page'), exp.getByRole('button', { name: 'Pagar', exact: true }).click()])
  assert.match(mp.url(), /mercadopago\.com\.ar/); await mp.close()
  assert.equal(await ma.evaluate(() => navigator.clipboard.readText()), 'Transferir $95.000 al alias BARRIO.EJEMPLO.MP')
  await exp.getByText('¿Lo pagaste?').waitFor(); await foto(ma, 'mama-lo-pagaste')
  assert.equal((await sql(`select count(*)::int n from pagos where estado='pagado'`))[0].n, 0, 'abrir no es pagar')
  await exp.getByRole('button', { name: 'Sí, lo pagué' }).click(); await toast(ma, 'Listo, quedó registrado'); await foto(ma, 'mama-deshacer')
  await ma.locator('.toast').getByRole('button', { name: 'Deshacer' }).click(); await toast(ma, 'quedó como antes'); await exp.waitFor()
  await exp.getByRole('button', { name: 'Cambió el importe' }).click(); await ma.getByLabel('Importe en pesos').fill('99.000'); await foto(ma, 'mama-importe'); await b(ma, 'Guardar').click(); await toast(ma, '$99.000')
  await exp.getByRole('button', { name: 'Ya lo pagué' }).click(); await toast(ma, 'Listo'); await exp.waitFor({ state: 'detached' })

  // Papá avisa sin internet; se envía al volver
  const pa = await entrar('papa'); await revisar(pa); await foto(pa, 'papa-hoy')
  await pa.context().setOffline(true); await b(pa, 'Se acabó el agua de los bidones').click(); await toast(pa, 'No hay internet'); await foto(pa, 'papa-sin-internet')
  await pa.context().setOffline(false); await pa.getByRole('heading', { name: 'Sacar los bidones' }).waitFor()
  assert.equal((await sql(`select count(*)::int n from tandas_bidones`))[0].n, 1)

  // Miércoles: administrador los saca, hermana (iPhone) confirma, mamá ve el pago
  await reloj('2027-01-06 07:15'); await sql('select privado.cada_hora()')
  await adm.reload(); await b(adm, 'Ya los saqué').click(); await toast(adm, 'Listo')
  const he = await entrar('hermana', 'iPhone 14'); await revisar(he); await foto(he, 'hermana-hoy', true)
  await b(he, 'Ya los cambiaron').click(); await toast(he, 'Listo')
  for (const t of ['Agua', 'Pagos', 'Estadísticas']) { await b(he, t).click(); await he.waitForTimeout(300); assert.doesNotMatch(await he.locator('main').innerText(), /\$\d|EJEMPLO/, `hermana ve importes en ${t}`) }
  await foto(he, 'hermana-estadisticas', true)
  await pa.reload(); await b(pa, 'Cisterna baja').click(); await toast(pa, 'Ya se avisó')
  await ma.reload(); await ma.getByRole('heading', { name: 'Bidones de agua' }).waitFor()
  assert.match(await ma.getByRole('link', { name: 'Pedir agua' }).getAttribute('href'), /^https:\/\/wa\.me\/5492610000000\?text=Hola/)
  await foto(ma, 'mama-hoy-miercoles', true)
  await b(ma, 'Ya lo envié').click(); await toast(ma, 'Listo'); await pa.reload(); await b(pa, 'Ya cargaron').click(); await toast(pa, 'Listo')
  await ma.reload(); await b(ma, 'Pagué en efectivo').click(); await toast(ma, 'Listo'); await b(ma, 'Ya la aprobé').click(); await toast(ma, 'Listo')
  for (const [t, n] of [['Agua', 'agua'], ['Pagos', 'pagos'], ['Compras', 'compras'], ['Estadísticas', 'estadisticas']]) { await b(ma, t).click(); await ma.waitForTimeout(300); await revisar(ma); await foto(ma, `mama-${n}`, true) }
  const [baja] = await Promise.all([ma.waitForEvent('download'), (async () => { await ma.getByText('Filtrar o descargar').click(); await b(ma, 'Descargar planilla (CSV)').click() })()]); assert.match(baja.suggestedFilename(), /\.csv$/)
  // Letra del celular al doble y modo oscuro
  const gr = await entrar('mama', 'Pixel 7', 3, { colorScheme: 'dark', viewport: { width: 360, height: 740 } }); await gr.addStyleTag({ content: 'html{font-size:150%}' }); await revisar(gr); await foto(gr, 'mama-oscuro-letra-grande', true)
  // Compras: agregar escribiendo, sugerencia, comprar menos una cosa y menú
  await b(pa, 'Falta comprar').click(); await pa.getByLabel('¿Qué falta?').fill('2 leches, un maple de huevos y pan'); await pa.locator('dialog').getByRole('button', { name: 'Agregar', exact: true }).click(); await toast(pa, 'se agregaron 3')
  await b(pa, 'Compras').click(); await revisar(pa); await foto(pa, 'papa-compras', true)
  await b(pa, 'Compro yo').click(); await toast(pa, 'comprás vos'); await b(pa, 'Compra hecha').click(); await pa.getByText('Algo no había').click(); await pa.getByRole('checkbox', { name: 'Pan' }).check(); await foto(pa, 'papa-compra-hecha')
  await b(pa, 'Listo, menos lo marcado').click(); await toast(pa, 'Listo')
  assert.deepEqual((await sql(`select p.nombre from compra_items i join productos p on p.id=i.producto_id where estado='pendiente'`)).map(x => x.nombre), ['Pan'])
  await sql(`insert into compra_items(producto_id,estado,agregado_en,resuelto_en) select id,'comprado',now(),d::timestamptz from productos, unnest(array['2026-12-23','2026-12-30']) d where clave='huevo'`)
  await reloj('2027-01-11 10:00'); await sql('select privado.cada_hora()'); await pa.reload(); await b(pa, 'Compras').click(); await pa.getByText('Se compra cada semana').waitFor(); await foto(pa, 'papa-sugerencia', true)
  await b(pa, 'Agregar Huevos').click(); await toast(pa, 'se agregó huevos')
  await pa.getByText('Menú de la semana').click()
  for (const [n, i] of [['Tarta', 'acelga, 2 tapas de tarta'], ['Guiso', 'lentejas'], ['Milanesas', '1 kilo de carne']]) { await b(pa, 'Agregar una comida').click(); await pa.getByLabel('Nombre').fill(n); await pa.getByLabel(/Qué lleva/).fill(i); await b(pa, 'Guardar').click(); await toast(pa, 'Listo'); await pa.locator('dialog').waitFor({ state: 'detached' }) }
  await b(pa, 'Completar la semana').click(); await toast(pa, 'menú está armado'); await pa.getByText('Lentejas').first().waitFor(); await revisar(pa); await foto(pa, 'papa-menu', true)
  await adm.reload(); await b(adm, 'Configurar').click(); await adm.getByText('Conectar Gmail y el sensor').click(); await b(adm, 'Copiar el texto para Gmail').click(); await toast(adm, 'Copiado')
  const gs = await adm.evaluate(() => navigator.clipboard.readText()); assert.match(gs, /var CLAVE = '[0-9a-f]{64}'/); assert.doesNotMatch(gs, /'__/); await foto(adm, 'admin-conexiones')

  // Notificación: se muestra, y el botón registra sin abrir la app
  const pagoLuz = (await sql(`select id from pagos where clave='luz:2027-01'`))[0].id
  await reloj('2027-01-08 09:00'); const [t] = (await sql('select tareas_tomar() r'))[0].r.filter(x => x.entidad_id === pagoLuz && x.acciones.some(a => a.id === 'pagado'))
  const sw = ma.context().serviceWorkers()[0] ?? await ma.context().waitForEvent('serviceworker')
  await ma.context().grantPermissions(['notifications', 'clipboard-read', 'clipboard-write'], { origin: W })
  const msj = { titulo: t.titulo, cuerpo: t.cuerpo, acciones: [{ id: 'pagado', titulo: 'Ya lo pagué' }], tokens: [t.token], ver: 'pago:' + pagoLuz, etiqueta: 'x' }
  const vistas = await sw.evaluate(async m => {
    const ver = async () => (await self.registration.getNotifications()).map(n => [n.title, n.body, n.actions.map(a => a.title).join()])
    const esperar = async ev => { const w = []; ev.waitUntil = p => w.push(p); self.dispatchEvent(ev); await Promise.all(w) }
    await esperar(new PushEvent('push', { data: JSON.stringify(m) })); const a = await ver()
    const [n] = await self.registration.getNotifications()
    await esperar(new NotificationEvent('notificationclick', { notification: n, action: 'pagado' })); return [a, await ver()]
  }, msj)
  console.log('Notificación:', JSON.stringify(vistas))
  assert.equal(vistas[0][0][0], 'Luz'); assert.equal(vistas[1][0][0], 'Listo')
  assert.equal((await sql(`select estado from pagos where id='${pagoLuz}'`))[0].estado, 'pagado')
  // Instalable
  const cdp = await adm.context().newCDPSession(adm); const { installabilityErrors } = await cdp.send('Page.getInstallabilityErrors'); console.log('Instalación:', installabilityErrors)
  assert.deepEqual(installabilityErrors.filter(x => x.errorId !== 'in-incognito'), []); assert.deepEqual(errores, [])
  console.log('Recorrido completo: bien')
} catch (e) { console.error(e); codigo = 1; for (const [i, c] of (nav?.contexts() ?? []).entries()) await c.pages()[0]?.screenshot({ path: `${fotos}/error-${i}.png`, timeout: 3000 }).catch(() => {}) }
finally { await nav?.close(); hijos.forEach(h => h.kill()) }
process.exit(codigo)
