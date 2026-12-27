/**
 * Casa en Automático: lee las facturas de luz y gas y manda solo importe, vencimiento, enlace y consumo.
 * Instalación: pegar todo en script.google.com, elegir "instalar" arriba y tocar Ejecutar. Una sola vez.
 * Lee únicamente correos de los remitentes cargados en la app. No borra ni modifica nada.
 */
var URL_BASE = '__URL__';
var CLAVE_PUBLICA = '__PUBLICA__';
var CLAVE = '__CLAVE__';

function instalar() {
  ScriptApp.getProjectTriggers().forEach(function (t) { ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('revisar').timeBased().everyHours(4).create();
  PropertiesService.getScriptProperties().deleteProperty('ultima').deleteProperty('vistos');
  revisar();
  Logger.log('Listo. Quedó instalado y ya hizo la primera lectura.');
}

function revisar() {
  var props = PropertiesService.getScriptProperties();
  var ahora = Date.now(), ultima = Number(props.getProperty('ultima') || 0);
  // Una lectura por día; cada 4 horas solo si se espera una factura.
  if (ahora - ultima < 20 * 36e5 && props.getProperty('seguido') !== 'si') return;
  try {
    var c = llamar({ p_clave: CLAVE });
    if (c.admin) props.setProperty('admin', c.admin);
    c.correos.forEach(function (m) { MailApp.sendEmail(m.para, 'Casa en Automático: ' + m.asunto, m.texto + '\n\nAbrí la app para resolverlo.'); });
    var vistos = JSON.parse(props.getProperty('vistos') || '[]'), facturas = [];
    Object.keys(c.remitentes).forEach(function (concepto) {
      var lista = String(c.remitentes[concepto] || '').split(/[\s,;]+/).filter(String);
      if (!lista.length) return;
      var q = 'newer_than:35d from:(' + lista.join(' OR ') + ')';
      GmailApp.search(q, 0, 20).forEach(function (hilo) {
        hilo.getMessages().forEach(function (m) {
          if (vistos.indexOf(m.getId()) >= 0 || facturas.length >= 40) return;
          var f = extraer(m.getSubject() + '\n' + m.getPlainBody(), m.getBody());
          f.id = m.getId(); f.concepto = concepto; f.dominio = dominio(m.getFrom());
          f.autentico = autentico(m.getHeader('Authentication-Results'), f.dominio);
          // Un correo viejo sin vencimiento claro ya no sirve.
          if (!f.comprobante && !f.vence && !f.vencimientos && ahora - m.getDate().getTime() > 10 * 864e5) { vistos.push(f.id); return; }
          // Un correo sin importe ni vencimiento (publicidad, avisos) no es una factura.
          if (f.importe || f.vence || f.vencimientos || f.dudoso) {
            // Si trae dos facturas, van por separado y en orden.
            (f.vencimientos || [f.vence]).forEach(function (v, i) { var g = {}; for (var k in f) if (k !== 'vencimientos') g[k] = f[k]; g.vence = v; if (i) g.id = f.id + ':' + i; facturas.push(g); });
          } else vistos.push(f.id);
        });
      });
    });
    llamar({ p_clave: CLAVE, p_facturas: facturas });
    vistos = vistos.concat(facturas.map(function (f) { return f.id; }).filter(function (id) { return id.indexOf(':') < 0; })).slice(-300);
    props.setProperties({ vistos: JSON.stringify(vistos), ultima: String(ahora), seguido: c.seguido ? 'si' : 'no' });
    if (!c.cron_ok) alertar('Los recordatorios no están corriendo. Entrá a Configurar para ver el detalle.');
  } catch (e) {
    alertar('No se pudo completar la revisión: ' + e.message);
    throw e;
  }
}

function llamar(datos) {
  var r = UrlFetchApp.fetch(URL_BASE + '/rest/v1/rpc/correo_sincronizar', { method: 'post', contentType: 'application/json', headers: { apikey: CLAVE_PUBLICA }, payload: JSON.stringify(datos), muteHttpExceptions: true });
  if (r.getResponseCode() !== 200) throw new Error('la base respondió ' + r.getResponseCode());
  return JSON.parse(r.getContentText());
}

/** Avisa por correo sin depender de la base, como mucho una vez por día. */
function alertar(texto) {
  var props = PropertiesService.getScriptProperties(), hoy = new Date().toDateString();
  if (props.getProperty('alerta') === hoy) return;
  MailApp.sendEmail(props.getProperty('admin') || Session.getEffectiveUser().getEmail(), 'Casa en Automático: algo no funciona', texto);
  props.setProperty('alerta', hoy);
}

// ---------- Lectura. Si hay más de una respuesta posible, no elige: la app pide revisión. ----------
function dominio(de) { var m = String(de).match(/@([a-z0-9.\-]+)>?\s*$/i); return m ? m[1].toLowerCase() : ''; }

function autentico(cabecera, dom) {
  var r = String(cabecera || '').toLowerCase();
  if (!dom || !/\bdmarc=pass\b/.test(r)) return false;
  var m = r.match(/header\.from=([a-z0-9.\-]+)/);
  return !!m && (dom === m[1] || dom.slice(-m[1].length - 1) === '.' + m[1]);
}

function numero(t) {
  t = t.replace(/[.,]$/, '');
  if (/^\d{1,3}(\.\d{3})*,\d{2}$|^\d+,\d{2}$/.test(t)) return Number(t.replace(/\./g, '').replace(',', '.'));
  if (/^\d{1,3}(,\d{3})+\.\d{2}$/.test(t)) return Number(t.replace(/,/g, ''));
  if (/^\d{1,3}(\.\d{3})+$/.test(t)) return Number(t.replace(/\./g, ''));
  if (/^\d+(\.\d{2})?$/.test(t)) return Number(t);
  return null;
}

function unico(lista) {
  var u = lista.filter(function (x, i) { return x !== null && lista.indexOf(x) === i; });
  return u.length === 1 ? u[0] : null;
}

function todos(texto, re) { var r = [], m; while ((m = re.exec(texto))) r.push(m); return r; }

function extraer(texto, html) {
  var t = String(texto).replace(/[\u00a0\s]+/g, ' '), f = {};
  var etiquetas = [/total a pagar[^\d$]{0,40}\$?\s*([\d.,]+)/gi, /importe (?:total|a pagar)[^\d$]{0,40}\$?\s*([\d.,]+)/gi, /(?:importe|monto|total)[^\d$]{0,25}\$\s*([\d.,]+)/gi];
  for (var i = 0; i < etiquetas.length && f.importe === undefined; i++) {
    var v = todos(t, etiquetas[i]).map(function (m) { return numero(m[1]); }).filter(function (n) { return n; });
    if (v.length) f.importe = unico(v);
  }
  var fechas = todos(t, /venc[a-z]*[^\d]{0,40}(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4}|\d{2})\b/gi).map(function (m) {
    var a = m[3].length === 2 ? '20' + m[3] : m[3]; return a + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[1]).slice(-2);
  });
  f.vence = unico(fechas);
  // Texto de cada botón, o el de su imagen. Si hay varios medios de pago, el de la tarjeta.
  var botones = todos(String(html), /<a\b[^>]*?href\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi).map(function (m) {
    var alt = todos(m[2], /(?:alt|title)\s*=\s*["']([^"']*)["']/gi).map(function (x) { return x[1]; }).join(' ');
    var letras = (alt + ' ' + m[2].replace(/<[^>]+>/g, ' ')).replace(/&([a-z])acute;/gi, '$1').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/&nbsp;|\s+/g, ' ');
    return { url: m[1].replace(/&amp;/g, '&').trim(), texto: letras };
  }).filter(function (b) { return /\bpag(ar|a|o|ue)\b/i.test(b.texto); });
  var tarjeta = botones.filter(function (b) { return /\bpaga(r)? con (tu )?tarjeta/i.test(b.texto); });
  var enlaces = (tarjeta.length ? tarjeta : botones).map(function (b) { return b.url; });
  // Botones que son solo una imagen: la página de pago con los datos de esta factura.
  if (!enlaces.length) enlaces = todos(String(html), /href\s*=\s*["'](https:[^"']+\/ingreso\?[^"']+)["']/gi).map(function (m) { return m[1].replace(/&amp;/g, '&').trim(); });
  f.enlace = unico(enlaces);
  var c = todos(t, /([\d.,]+)\s*(kwh|m3|m³)(?![a-z0-9])/gi).map(function (m) { var n = numero(m[1]); return n ? n + '|' + (/kwh/i.test(m[2]) ? 'kWh' : 'm³') : null; });
  var u = unico(c); if (u) { f.consumo = u.split('|')[0]; f.unidad = u.split('|')[1]; }
  // Cuántos días cubre: "período 01/12/2026 al 31/12/2026".
  var dias = todos(t, /per[ií]odo[^\d]{0,30}(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})\s*(?:al?|hasta(?: el)?|-|–)\s*(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})/gi).map(function (m) {
    return Math.round((Date.UTC(m[6], m[5] - 1, m[4]) - Date.UTC(m[3], m[2] - 1, m[1])) / 864e5) + 1;
  }).filter(function (n) { return n >= 15 && n <= 100; });
  var d = unico(dias); if (d) f.dias = d;
  if (f.importe === undefined) f.importe = null;
  var cuenta = unico(todos(t, /(?:n[°ºo.]*|n[uú]mero) de cuenta:? ?(\d{6,10})\b/gi).map(function (m) { return m[1]; })); if (cuenta) f.nic = cuenta;
  // Comprobante: "Tu pago a … fue aprobado".
  if (!fechas.length && f.importe && /confirmamos tu pago|tu pago\b.{0,80}\baprobado/i.test(t)) {
    f.comprobante = true;
    f.fecha = unico(todos(t, /\bfecha\b[^\d]{0,20}(\d{2})\/(\d{2})\/(\d{4})/gi).map(function (m) { return m[3] + '-' + m[2] + '-' + m[1]; }));
  }
  // Recordatorio con una tabla (NIC, factura, vencimiento, período) y sin importe.
  var h = String(html).replace(/<(style|script)[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;|\s+/g, ' ');
  var filas = /\bNIC\b.{0,120}Vencimiento/i.test(h) ? todos(h, /\b(\d{6,9}) (?:[A-Z0-9\/-]+ )?\d{6,12} (\d{2})\/(\d{2})\/(\d{4}) \d{1,2} ?- ?\d{4}\b/gi) : [];
  if (filas.length) {
    var fechasFila = filas.map(function (m) { return m[4] + '-' + m[3] + '-' + m[2]; }).filter(function (x, i, l) { return l.indexOf(x) === i; }).sort();
    f.nic = unico(filas.map(function (m) { return m[1]; })) || undefined; f.vence = f.nic ? unico(fechasFila) : null;
    if (f.nic && fechasFila.length > 1) f.vencimientos = fechasFila;
    if (!f.nic) f.dudoso = true; else if (f.importe === null && !/\$\s*\d/.test(t + h)) f.sin_importe = true;
  } else if ((f.importe === null && v && v.length > 1) || (f.vence === null && fechas.length > 1)) f.dudoso = true; // hay datos, pero más de uno posible
  return f;
}
