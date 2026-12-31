// Recorre la app en tamaño celular con los cuatro usuarios, sobre la base local.
import { createRequire } from 'node:module'
import { spawn, execSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import assert from 'node:assert/strict'
const { chromium, devices } = createRequire('/')('playwright')
const fotos = process.env.FOTOS ?? 'test-results'; mkdirSync(fotos, { recursive: true })
const env = { ...process.env, VITE_SUPABASE_URL: 'http://localhost:54321', VITE_SUPABASE_KEY: 'local' }
execSync('node scripts/ocr.mjs && npx vite build --outDir node_modules/.recorrido --emptyOutDir', { env, stdio: 'pipe' })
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
    const ctx = await nav.newContext({ ...devices[disp], defaultBrowserType: undefined, locale: 'es-AR', colorScheme: 'dark', permissions: disp === 'Pixel 7' ? ['clipboard-read', 'clipboard-write'] : [], ...extra })
    const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url'), exp = Math.floor(Date.now() / 1000) + 86400
    const s = { access_token: `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: us[q], exp, role: 'authenticated' })}.x`, refresh_token: 'x', token_type: 'bearer', expires_in: 86400, expires_at: exp, user: { id: us[q], email: q + '@ejemplo.com' } }
    await ctx.addInitScript(([s, g]) => { if (!localStorage.getItem('sb-localhost-auth-token')) { localStorage.setItem('sb-localhost-auth-token', JSON.stringify(s)); if (g) localStorage.setItem('guia', g) } }, [s, guia])
    const p = await ctx.newPage(); p.on('pageerror', e => errores.push(`${q}: ${e.message}`)); p.on('console', m => m.type() === 'error' && /ocr|tesser|Error:/i.test(m.text()) && console.log(q, m.text().slice(0, 300)))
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
  await adm.getByText('Pagos: fechas, alias e importes').click()
  for (const [n, alias, imp] of [['Expensas', 'BARRIO.EJEMPLO.MP', '95.000'], ['Bidones de agua', 'BIDON.EJEMPLO.MP', '24.500'], ['Camión de agua', '', '80.000'], ['Cuota de la camioneta', '', '410000'], ['Cuota del auto', '', '350000']]) {
    const f = adm.locator('details', { has: adm.getByLabel('Qué pago') }); await f.getByLabel('Qué pago').selectOption({ label: n })
    if (alias) { await f.getByLabel('Alias o CBU').fill(alias); await f.getByLabel('Titular').fill('Titular Ejemplo') } await f.getByLabel('Importe habitual').fill(imp)
    await f.getByRole('button', { name: 'Guardar' }).click(); await toast(adm, 'Listo'); await adm.waitForTimeout(150)
  }
  assert.equal(await adm.getByText(/teléfono del aguatero/i).count(), 0)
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
  await ma.reload(); await b(ma, 'Ya lo envié').waitFor(); assert.equal(await ma.getByRole('heading', { name: 'Bidones de agua' }).count(), 0, 'bidones no aparece antes del 10')
  for (const x of [ma, pa, he]) assert.equal(await b(x, 'Configurar').count(), 0, 'solo el administrador configura')
  await ma.locator('article', { hasText: 'Falta agua en la cisterna' }).screenshot({ path: `${process.env.FOTOS ?? '.'}/mama-cisterna.png` }); await b(ma, 'Copiar mensaje').click(); await toast(ma, 'Mensaje copiado'); assert.match(await ma.evaluate(() => navigator.clipboard.readText()), /^Hola, ¿cómo le va\? Necesitamos un camión/)
  await foto(ma, 'mama-hoy-miercoles', true)
  // El administrador ve lo que le toca a cada uno y los movimientos; los demás, solo lo suyo
  await adm.reload(); await b(adm, 'Hoy').click(); const lacasa = adm.locator('.dia').first(); await lacasa.getByText(/^Pagar: Gas · /).waitFor(); await lacasa.getByText(/Le toca a Mamá/).first().waitFor(); await adm.getByRole('heading', { name: 'Más adelante' }).waitFor(); assert.equal(await adm.locator('.dia').count(), 8); await adm.locator('.historial').getByText(/Papá avisó que la cisterna está baja/).waitFor()
  await revisar(adm); await foto(adm, 'admin-hoy', true); await pa.reload(); await pa.locator('.dia').first().getByText(/^Pagar: Gas · /).waitFor(); assert.equal(await b(pa, 'Ya lo envié').count() + await b(pa, 'Copiar mensaje').count(), 0, 'papá no marca el pedido de agua'); await pa.getByText('El camión lo pide Mamá.').waitFor(); await foto(pa, 'papa-hoy', true)
  const anotar = async (p, t, h) => { await b(p, 'Anotar algo en la agenda').click(); await p.getByLabel('Qué hay que hacer').fill(t); await p.getByLabel('Día').fill('2027-01-08'); if (h) await p.getByLabel(/Hora/).fill(h); await revisar(p); await foto(p, 'agenda-anotar'); await b(p, 'Guardar').click(); await toast(p, 'Quedó para el viernes 8') }
  await b(pa, 'Hoy').click(); await anotar(pa, 'Viene el plomero', '15:00'); await anotar(pa, 'Llevar el auto al taller', '09:00'); const vie = pa.locator('.dia', { hasText: 'Viernes 8' }); await vie.getByText('Viene el plomero').waitFor(); await vie.getByText('Llevar el auto al taller').waitFor()
  const orden = await vie.innerText(); assert.ok(orden.indexOf('09:00') < orden.indexOf('15:00') && orden.indexOf('Revisar saldo') < orden.indexOf('09:00'), 'ordenado por hora'); await foto(pa, 'papa-agenda', true)
  await vie.getByText('Llevar el auto al taller').click(); await foto(pa, 'agenda-ver'); await b(pa, 'Ya está hecho').click(); await vie.getByText('Llevar el auto al taller').waitFor({ state: 'detached' })
  await b(he, 'Hoy').click(); await he.reload(); await he.getByText('Viene el plomero').waitFor(); const lade = he.locator('.dia').first(); await lade.getByText(/^Pagar: Gas/).waitFor(); await lade.getByText(/Le toca a Mamá/).first().waitFor(); assert.doesNotMatch(await he.locator('main').innerText(), /\$\d|EJEMPLO/, 'hermana no ve importes'); await revisar(he); await foto(he, 'hermana-pendiente', true)
  assert.equal(await he.getByText('Más adelante').count() + await pa.getByText('Más adelante').count(), 0)
  // A las 3 horas, un botón le manda el mensaje a Mamá
  await sql("update personas set avisa_demoras=true where nombre='Papá'"); await sql("update pedidos_agua set baja_en = '2027-01-06 07:15-03' where estado='baja'"); await pa.reload(); await pa.getByText('El camión lo pide Mamá.').waitFor()
  const we = x => x.getByRole('link', { name: 'Escribirle a Mamá por WhatsApp' }); await we(pa).waitFor({ state: 'detached', timeout: 8000 }); await sql("update pedidos_agua set baja_en = baja_en - interval '4 hours' where estado='baja'")
  await adm.reload(); await b(adm, 'Hoy').click(); assert.match(await we(adm).getAttribute('href'), /^https:\/\/wa\.me\/\?text=Mam/); await adm.getByText(/cargá su número en Configurar/).waitFor()
  await b(adm, 'Configurar').click(); await adm.getByText('Camión de agua y Mercado Pago').click(); await adm.getByLabel('WhatsApp de Mamá').fill('2610000000'); await adm.locator('details[open]').last().screenshot({ path: `${process.env.FOTOS ?? '.'}/admin-telefono.png` }); await b(adm, 'Guardar número').click(); await toast(adm, 'guardado')
  for (const [x, n] of [[pa, 'papa'], [adm, 'admin']]) { await x.reload(); await b(x, 'Hoy').click(); assert.match(await we(x).getAttribute('href'), /^https:\/\/wa\.me\/5492610000000\?text=Mam.*cisterna/); const [v] = await Promise.all([x.context().waitForEvent('page'), we(x).click()]); await v.close(); await x.getByText(/Abriste el mensaje para Mamá/).waitFor(); await revisar(x); await x.locator('article', { hasText: 'Falta agua en la cisterna' }).last().screenshot({ path: `${process.env.FOTOS ?? '.'}/${n}-recordar.png` }) }
  await ma.reload(); await ma.getByText(/abrió el mensaje para Mamá/).waitFor(); assert.equal(await we(ma).count(), 0)
  await sql("update personas set avisa_demoras=false where nombre='Papá'")
  await b(ma, 'Ya lo envié').click(); await toast(ma, 'Listo'); await pa.reload(); await b(pa, 'Ya cargaron').click(); await toast(pa, 'Listo')
  await ma.reload(); await ma.getByText(/Pedile el alias a quien trajo el agua/).waitFor(); await b(ma, 'Abrir Mercado Pago').waitFor(); assert.equal(await ma.getByText('Falta cargar el alias').count(), 0);  assert.equal(await ma.evaluate(() => matchMedia('(prefers-color-scheme: dark)').matches && getComputedStyle(document.body).backgroundColor), 'rgb(244, 244, 244)', 'siempre clara'); await ma.locator('article', { hasText: 'Camión de agua' }).screenshot({ path: `${process.env.FOTOS ?? '.'}/mama-camion.png` }); await b(ma, 'Pagué en efectivo').click(); await toast(ma, 'Listo'); assert.equal(await b(ma, 'Ya la aprobé').count(), 0, 'la camioneta aparece el 7'); await reloj('2027-01-07 09:00'); await ma.reload(); await ma.getByText(/La última fue de \$410\.000/).waitFor(); await foto(ma, 'mama-camioneta'); await b(ma, 'Ya la aprobé').click(); await b(ma, 'No me acuerdo').click(); await toast(ma, 'Listo'); await b(ma, 'Pagos').click(); await b(ma, 'Poner el importe').click(); await ma.getByLabel('Importe en pesos').fill('421300'); await ma.locator('dialog').getByRole('button', { name: 'Guardar' }).click(); await ma.getByText(/camioneta · \$421\.300/).first().waitFor(); await b(ma, 'Hoy').click()
  for (const [t, n] of [['Agua', 'agua'], ['Pagos', 'pagos'], ['Compras', 'compras'], ['Estadísticas', 'estadisticas']]) { await b(ma, t).click(); await ma.waitForTimeout(300); await revisar(ma); await foto(ma, `mama-${n}`, true) }
  const [baja] = await Promise.all([ma.waitForEvent('download'), (async () => { await b(ma, 'Ver más').click(); await ma.getByText('Filtrar o descargar').click(); await b(ma, 'Descargar planilla (CSV)').click() })()]); assert.match(baja.suggestedFilename(), /\.csv$/)
  // Letra del celular al doble y modo oscuro
  const gr = await entrar('mama', 'Pixel 7', 3, { colorScheme: 'dark', viewport: { width: 360, height: 740 } }); await gr.addStyleTag({ content: 'html{font-size:150%}' }); await revisar(gr); await foto(gr, 'mama-oscuro-letra-grande', true)
  // Compras: agregar escribiendo, sugerencia, comprar menos una cosa y menú
  await b(pa, 'Falta comprar').click(); for (const [i, f] of [['Leches', '2', ''], ['Huevos', '1', 'maple'], ['Pan', '0,5', 'kg']].entries()) for (const [j, t] of ['Producto', 'Cantidad', 'Unidad'].entries()) if (f[j]) await pa.getByLabel(`${t} ${i + 1}`).fill(f[j]); await revisar(pa); await foto(pa, 'papa-falta-comprar'); await pa.locator('dialog').getByRole('button', { name: 'Agregar', exact: true }).click(); await toast(pa, 'se agregaron 3')
  await b(pa, 'Compras').click(); await revisar(pa); await foto(pa, 'papa-compras', true); await pa.locator('.item', { hasText: 'Pan' }).getByText('Editar').click(); assert.equal(await pa.getByLabel('Cantidad', { exact: true }).inputValue(), '0,5'); await pa.getByLabel('Cantidad', { exact: true }).fill('0.75'); await foto(pa, 'papa-editar-compra'); await b(pa, 'Guardar').click(); await toast(pa, 'Pan: 0.75 kg'); await pa.locator('.item', { hasText: '0.75' }).waitFor()
  await b(pa, 'Ponerle fecha o separar').click(); const dl = pa.locator('dialog'); await dl.getByLabel('Nombre (opcional)').fill('Lácteos'); await dl.getByLabel('Día').fill('2027-01-09'); await dl.getByRole('checkbox', { name: /^Leches/ }).check(); await revisar(pa); await foto(pa, 'papa-pasar'); await b(pa, 'Pasar').click(); await toast(pa, 'Lácteos del sábado 9'); await pa.getByRole('heading', { name: /^Lácteos · sábado 9 de enero · 1/ }).waitFor()
  await b(pa, 'Cambiar nombre o día').click(); await dl.getByLabel('Día').fill('2027-01-10'); await foto(pa, 'papa-editar-lista'); await b(pa, 'Guardar').click(); await toast(pa, 'del domingo 10'); await pa.locator('.item', { hasText: 'Huevos' }).click(); await dl.getByLabel('En qué lista').selectOption({ label: 'Lácteos · domingo 10 de enero' }); await foto(pa, 'papa-editar-producto'); await b(pa, 'Guardar').click(); await pa.getByRole('heading', { name: /^Lácteos · domingo 10 de enero · 2/ }).waitFor(); await foto(pa, 'papa-dos-listas', true)
  await b(pa, 'Hoy').click(); await pa.locator('.dia', { hasText: 'Domingo 10' }).getByText('Comprar: Lácteos · 2 productos').waitFor(); await b(pa, 'Compras').click(); await b(pa, 'Pasar a otra lista').click(); await dl.getByLabel('A qué lista').selectOption({ label: 'Lista general' }); await pa.getByRole('checkbox', { name: 'Toda la lista' }).check(); await b(pa, 'Pasar').click(); await toast(pa, 'a la lista general')
  const anota = async (xs, n, d) => { for (const [i, f] of xs.entries()) for (const [j, t] of ['Producto', 'Cantidad', 'Unidad'].entries()) if (f[j]) await pa.getByLabel(`${t} ${i + 1}`).fill(f[j]); await pa.getByLabel('En qué lista').selectOption('nueva'); await pa.getByLabel('Nombre (opcional)').fill(n); await pa.getByLabel('Día').fill(d); await pa.getByRole('button', { name: 'Agregar', exact: true }).click(); await pa.getByRole('heading', { name: new RegExp('^' + n) }).waitFor() }
  // Con internet lento, lo que se escribe mientras se envía no se pierde; y si el envío se rechaza, vuelve lo escrito
  await pa.route('**/rpc/hacer*', async x => { await new Promise(r => setTimeout(r, 700)); await x.continue() }); await pa.getByLabel('Producto 1').fill('Sal'); await pa.getByRole('button', { name: 'Agregar', exact: true }).click(); await pa.waitForTimeout(150); await pa.getByLabel('Producto 1').fill('Azúcar'); await toast(pa, 'se agregó sal'); await pa.waitForTimeout(500); assert.equal(await pa.getByLabel('Producto 1').inputValue(), 'Azúcar'); await pa.unroute('**/rpc/hacer*')
  await pa.getByLabel('En qué lista').selectOption('nueva'); await pa.getByRole('button', { name: 'Agregar', exact: true }).click(); await toast(pa, 'Ponele un nombre o un día'); await pa.waitForFunction(() => document.querySelector('[aria-label="Producto 1"]')?.value === 'Azúcar', null, { timeout: 5000 }); await pa.getByLabel('Producto 1').fill(''); await sql("update compra_items i set estado='sacado' from productos p where p.id=i.producto_id and p.nombre='Sal'")
  await anota([['Asado', '2', 'kg'], ['Carbón', '1', 'bolsa']], 'Asado', '2027-01-09'); await anota([['Asado', '1,5', 'kg'], ['Carbón', '3', 'kg']], 'Domingo', '2027-01-10')
  await pa.locator('article', { has: pa.getByRole('heading', { name: /^Domingo/ }) }).getByRole('button', { name: 'Cambiar nombre o día' }).click(); await dl.getByLabel('Día').fill('2027-01-09'); await b(pa, 'Guardar').click(); await dl.getByText('2 productos repetidos').waitFor(); await foto(pa, 'papa-mismo-dia')
  await b(pa, 'Juntarlas en una sola').click(); await dl.getByText('¿Cuánto llevamos?').waitFor(); await b(pa, 'Guardar').click(); await toast(pa, 'Falta elegir'); await dl.getByLabel('Llevar las dos: 3 kg + 1 bolsa').check(); await revisar(pa); await foto(pa, 'papa-dudas'); await b(pa, 'Guardar').click(); await toast(pa, 'Asado: 3,5 kg')
  await pa.getByRole('heading', { name: /^Asado y Domingo · sábado 9 de enero · 2/ }).waitFor(); await foto(pa, 'papa-juntas', true); await sql("update compra_items set estado='sacado' where lista_id is not null and estado='pendiente'"); await pa.reload(); await b(pa, 'Compras').click()
  await gr.reload(); await b(gr, 'Compras').click(); await revisar(gr); await foto(gr, 'compras-letra-grande', true)
  // Hacer compras: tildar, cerrar y volver, y finalizar con algo sin comprar
  await anota([['Arroz', '1', 'kg'], ['Fideos', '2', 'paquetes'], ['Tomate', '3', 'latas']], 'Súper', '2027-01-09'); const su = pa.locator('article', { has: pa.getByRole('heading', { name: /^Súper/ }) })
  await su.getByRole('button', { name: 'Hacer compras' }).click(); await pa.getByText('Faltan 3 de 3').waitFor(); await b(pa, 'Finalizar compra').click(); await toast(pa, 'Tildá primero'); await pa.getByRole('checkbox', { name: /Arroz/ }).check(); await pa.getByRole('checkbox', { name: /Fideos/ }).check(); await pa.getByText('Falta 1 de 3').waitFor()
  // Mamá lo ve en su celular, tilda otra cosa y Papá la ve
  for (let i = 0; i < 40 && (await sql('select count(*)::int n from compra_items where carrito_por is not null'))[0].n < 2; i++) await pa.waitForTimeout(100)
  await ma.reload(); await b(ma, 'Compras').click(); const sm = ma.locator('article', { has: ma.getByRole('heading', { name: /^Súper/ }) }); await sm.getByText('Comprando ahora · 2 de 3 en el carrito').waitFor(); await sm.getByText('✓ En el carrito de Papá').first().waitFor(); await sm.screenshot({ path: `${process.env.FOTOS ?? '.'}/mama-ve-carrito.png` })
  await sm.getByRole('button', { name: 'Hacer compras' }).click(); await ma.getByRole('checkbox', { name: /Tomate/ }).check(); for (let i = 0; i < 40 && (await sql('select count(*)::int n from compra_items where carrito_por is not null'))[0].n < 3; i++) await ma.waitForTimeout(100)
  await pa.reload(); await b(pa, 'Compras').click(); await pa.locator('.carrito').getByText('Mamá').waitFor(); await foto(pa, 'papa-carrito-de-dos', true); await pa.getByRole('checkbox', { name: /Tomate/ }).uncheck(); await b(ma, 'Volver a la lista').click(); await b(ma, 'Hoy').click()
  await pa.reload(); await b(pa, 'Compras').click(); await pa.getByText('En el carrito · 2').waitFor(); await pa.getByRole('checkbox', { name: /Fideos/ }).uncheck(); await pa.getByText('Faltan 2 de 3').waitFor(); await revisar(pa); await foto(pa, 'papa-comprando', true)
  await b(pa, 'Finalizar compra').click(); await dl.getByText('Quedan 2 en la lista').waitFor(); await foto(pa, 'papa-finalizar'); await b(pa, 'Finalizar').click(); await toast(pa, 'Quedan 2 productos por comprar'); await pa.getByRole('heading', { name: /^Súper · sábado 9 de enero · 2/ }).waitFor()
  // Sin internet también se finaliza, y lo comprado no vuelve a aparecer
  await su.getByRole('button', { name: 'Hacer compras' }).click(); await pa.context().setOffline(true); await pa.getByRole('checkbox', { name: /Fideos/ }).check(); await b(pa, 'Finalizar compra').click(); await b(pa, 'Finalizar').click(); await toast(pa, 'No hay internet'); await pa.getByRole('heading', { name: /^Súper · sábado 9 de enero · 1/ }).waitFor(); await pa.context().setOffline(false)
  for (let i = 0; i < 40 && (await sql("select count(*)::int n from compras where not anulada"))[0].n < 2; i++) await pa.waitForTimeout(100); assert.equal((await sql("select count(*)::int n from compras where not anulada and parcial"))[0].n, 2)
  await sql("update compra_items set estado='sacado' where estado='pendiente' and lista_id is not null"); await sql('update compras set anulada=true'); await pa.reload(); await b(pa, 'Compras').click()
  await b(pa, 'Compro yo').click(); await toast(pa, 'comprás vos'); await b(pa, 'Compra hecha').click(); await pa.getByText('Algo no había').click(); await pa.getByRole('checkbox', { name: /^Pan/ }).check(); await foto(pa, 'papa-compra-hecha')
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

  // Comprar por internet: el supermercado se simula; se comprueba el enlace
  await pa.route('**/functions/v1/super', x => x.fulfill({ json: { Huevos: [{ sku: '11', nombre: 'Huevos blancos 30 u', precio: 7000 }, { sku: '12', nombre: 'Huevos color 12 u', precio: 3500 }], Pan: [] }, headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' } }))
  await b(pa, 'Comprar por internet').click(); await pa.locator('dialog').getByLabel(/^Huevos/).selectOption('11'); await pa.waitForTimeout(400)
  assert.equal(await pa.getByRole('link', { name: 'Armar el carrito' }).getAttribute('href'), 'https://www.carrefour.com.ar/checkout/cart/add?sc=1&sku=11&qty=1&seller=1'); await foto(pa, 'papa-super'); await b(pa, 'Volver').click()
  assert.equal((await sql(`select super_sku from productos where clave='huevo'`))[0].super_sku, '11')

  // Ticket: se lee una foto inventada, en el celular, y se confirma
  const hojaT = await pa.context().newPage(); await hojaT.setViewportSize({ width: 520, height: 520 })
  await hojaT.setContent(`<body style="background:#fff"><pre style="font:20px 'DejaVu Sans Mono',monospace;margin:30px;color:#111">SUPERMERCADOS VEA\nFecha 11/01/2027\n\n2 x 1.200,00\nLECHE ENTERA 1L        2.400,00\nPAN LACTAL             1.850,50\nYERBA MATE 500G        3.100,00\n\nTOTAL                  7.350,50</pre>`); const ticket = await hojaT.screenshot(); await hojaT.close()
  const pedidos = []; pa.on('request', q => pedidos.push(q.url()))
  await b(pa, 'Agregar el ticket de esa compra').click(); await pa.locator('dialog input[type=file]').setInputFiles({ name: 't.png', mimeType: 'image/png', buffer: ticket })
  await pa.getByLabel('Total en pesos').and(pa.locator('[value="7350,5"]')).waitFor({ timeout: 20000 }); await foto(pa, 'papa-ticket')
  assert.equal(await pa.getByLabel('Negocio').inputValue(), 'Vea'); assert.deepEqual(await pa.getByLabel(/^Producto: /).evaluateAll(x => x.map(i => i.value)), ['Leche entera 1l', 'Pan lactal', 'Yerba mate 500g'])
  assert.deepEqual(pedidos.filter(u => !u.startsWith('http://localhost') && !u.startsWith('blob:') && !u.startsWith('data:')), [], 'la foto no sale del celular')
  await pa.locator('dialog').getByRole('button', { name: 'Guardar', exact: true }).click(); await toast(pa, 'Listo'); assert.equal((await sql('select count(*)::int n from compra_precios'))[0].n, 3)

  // Panel: vacío, y con un año de datos inventados
  await b(pa, 'Estadísticas').click(); await pa.getByText('Lo más importante').waitFor(); await foto(pa, 'papa-panel-inicio', true)
  await sql(`insert into pagos(clave,concepto_id,periodo,vence,importe,importe_confirmado,estado,pagado_en,pagado_por,consumo,consumo_unidad,creado_en)
    select c||':'||to_char(m,'YYYY-MM'), c, m::date, m::date+9, round((base*(1+i*suba))::numeric), true, 'pagado', m+interval '8 days 12 hours', (select id from personas where nombre='Mamá'), case when c='luz' then 200+20*(i%3) end, case when c='luz' then 'kWh' end, now()
    from generate_series(0,12) i, lateral (select '2025-12-01'::timestamp + i*interval '1 month' m) f, (values ('luz',20000,.05),('expensas',60000,.03),('auto',300000,0)) v(c,base,suba) on conflict do nothing;
    insert into ipc select ('2025-12-01'::date + i*interval '1 month')::date, 2 from generate_series(0,12) i; insert into gastos(fecha,nombre,categoria,importe) values ('2026-12-20','Plomero','otros',45000)`)
  await pa.reload(); await b(pa, 'Estadísticas').click(); await pa.getByLabel('Mes').selectOption('2026-12'); await pa.getByText(/que en noviembre/).first().waitFor(); assert.equal(await pa.locator('main article li').count(), 3, 'tres frases arriba'); await revisar(pa); await foto(pa, 'papa-panel-simple', true); await b(pa, 'Ver más').click(); await pa.locator('summary', { hasText: /^Pagos$/ }).click(); await pa.locator('summary', { hasText: 'Qué aumentó' }).click()
  await pa.locator('#aumentos summary').filter({ hasText: 'Luz' }).click(); await pa.getByText(/La tarifa subió .* y usaron/).waitFor(); assert.equal(await pa.getByText('Faltan datos').count(), 0); for (const x of ['En qué se gasta', 'Lo que viene', 'Súper']) await pa.locator('summary', { hasText: x }).click()
  // Adentro de Servicios, cada uno con su importe
  await pa.locator('details', { hasText: 'En qué se gasta' }).last().getByRole('button', { name: /Servicios/ }).click(); const ds = pa.locator('dialog'); await ds.getByRole('heading', { name: 'Servicios' }).waitFor(); for (const x of ['Luz']) await ds.locator('li', { hasText: new RegExp(`^${x} · \\$`) }).first().waitFor(); await foto(pa, 'papa-servicios'); await b(pa, 'Volver').click()
  await revisar(pa); await foto(pa, 'papa-panel', true); await pa.getByRole('button', { name: /en diciembre$/ }).click(); await pa.locator('dialog').getByText('Plomero · $45.000').waitFor(); await b(pa, 'Volver').click()
  await pa.locator('summary', { hasText: 'Anotar un cambio' }).click(); await pa.getByLabel('Qué cambiaron').fill('lámparas'); await pa.locator('form', { has: pa.getByLabel('Qué cambiaron') }).getByRole('button', { name: 'Guardar' }).click(); await toast(pa, 'vas a ver si sirvió'); await b(pa, 'Agregar gasto').click(); await pa.getByLabel('En qué').fill('Ferretería'); await pa.getByLabel('Cuánto').fill('12.500'); await pa.locator('dialog').getByRole('button', { name: 'Guardar', exact: true }).click(); await toast(pa, 'Listo')
  await he.reload(); await b(he, 'Estadísticas').click(); await b(he, 'Ver más').click(); await he.locator('summary', { hasText: 'Súper' }).waitFor(); assert.equal(await he.locator('summary', { hasText: /^Pagos$/ }).count(), 0); assert.equal(await he.getByText('Lo más importante').count(), 0); assert.doesNotMatch(await he.locator('main').innerText(), /300\.000|45\.000/); await foto(he, 'hermana-panel', true)
  await adm.reload(); await b(adm, 'Configurar').click(); await adm.getByText(/Falta configurar/).waitFor(); await foto(adm, 'admin-falta'); await adm.getByText(/Falta de qué correo/).click(); await adm.getByLabel(/Correo que manda la factura de luz/).waitFor()

  // Pagos configurables: agregar, cambiar fechas, eliminar y recuperar
  await adm.reload(); await b(adm, 'Configurar').click(); await adm.getByText('Pagos: fechas, alias e importes').click(); await foto(adm, 'admin-pagos', true)
  const pg = adm.locator('details', { has: adm.getByText('Pagos: fechas, alias e importes') })
  await pg.getByLabel('Qué pago').selectOption('nuevo'); await pg.getByLabel('Nombre').fill('Internet'); await pg.getByLabel('Avisar desde el día').fill('12'); await pg.getByLabel('Vence el día').fill('20'); await revisar(adm); await foto(adm, 'admin-pago-nuevo', true)
  await pg.getByRole('button', { name: 'Agregar', exact: true }).click(); await toast(adm, 'se agregó Internet')
  await pg.getByLabel('Qué pago').selectOption({ label: 'Internet' }); assert.equal(await pg.getByLabel('Vence el día').inputValue(), '20')
  await pg.getByLabel('Vence el día').fill('22'); await pg.getByRole('button', { name: 'Guardar' }).click(); await toast(adm, 'Listo')
  assert.match((await sql(`select max(vence)::text v from pagos where concepto_id=(select id from conceptos where nombre='Internet')`))[0].v, /-22$/)
  await pg.getByRole('button', { name: 'Eliminar este pago' }).click(); await toast(adm, 'se eliminó'); await b(adm, 'Volver a agregar Internet').click(); await toast(adm, 'volvió a la lista')

  // Notificación: se muestra, y el botón registra sin abrir la app
  await ma.reload(); await b(ma, 'Pagos').click(); const bid = ma.locator('article', { hasText: 'Bidones de agua' }); await bid.getByText(/La última fue de \$24\.500/).waitFor(); await bid.screenshot({ path: `${process.env.FOTOS ?? '.'}/mama-bidones.png` })
  await bid.getByRole('button', { name: 'Pagar', exact: true }).click(); await ma.getByText('¿Cuánto dice la boleta?').waitFor(); await ma.getByLabel('Importe en pesos').fill('38700'); const [mpB] = await Promise.all([ma.context().waitForEvent('page'), b(ma, 'Seguir a Mercado Pago').click()]); await mpB.close()
  assert.equal(await ma.evaluate(() => navigator.clipboard.readText()), 'Transferir $38.700 al alias BIDON.EJEMPLO.MP'); await bid.getByText('$38.700').waitFor(); await b(bid, 'Sí, lo pagué').click(); await bid.waitFor({ state: 'detached' }); assert.equal((await sql(`select importe::int n from pagos where clave='bidones:2027-01'`))[0].n, 38700)
  await sql(`update conceptos set pagina='https://pagos.ejemplo.com/luz', cliente='1234567' where id='luz'; update pagos set vence='2027-01-14', vence_estimado=false, avisa_desde='2027-01-10' where clave='luz:2027-01'; update pagos set vence='2027-02-10', vence_estimado=false where clave='luz:2027-02'`)
  await ma.reload(); await b(ma, 'Pagos').click(); const luz = ma.locator('article', { hasText: 'El importe se ve al entrar a pagar' }); await luz.getByText('1234567').waitFor(); await luz.getByText(/También llegó la de febrero/).waitFor(); await revisar(ma); await luz.scrollIntoViewIfNeeded(); await luz.screenshot({ path: `${process.env.FOTOS ?? '.'}/mama-luz.png` })
  await luz.getByRole('button', { name: 'Ya pagué las dos' }).click(); await ma.getByText('¿Cuánto fue la de enero?').waitFor(); await ma.getByLabel('Importe en pesos').fill('20000'); await ma.locator('dialog').getByRole('button', { name: 'Guardar' }).click()
  await ma.getByText('¿Cuánto fue la de febrero?').waitFor(); await ma.getByLabel('Importe en pesos').fill('20500'); await ma.locator('dialog').getByRole('button', { name: 'Guardar' }).click(); await luz.waitFor({ state: 'detached' })
  assert.deepEqual((await sql(`select estado, importe::int n from pagos where concepto_id='luz' and clave in ('luz:2027-01','luz:2027-02') order by clave`)), [{ estado: 'pagado', n: 20000 }, { estado: 'pagado', n: 20500 }]); await sql(`update pagos set estado='pendiente', pagado_en=null, pagado_por=null where clave='luz:2027-01'`)
  const pagoLuz = (await sql(`select id from pagos where clave='luz:2027-01'`))[0].id
  await sql(`update pagos set importe=21000, importe_confirmado=true, vence='2027-01-10', vence_estimado=false where id='${pagoLuz}'; select privado.programar_pago('${pagoLuz}')`)
  const [t] = (await sql('select tareas_tomar() r'))[0].r.filter(x => x.entidad_id === pagoLuz && x.acciones.some(a => a.id === 'pagado'))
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
