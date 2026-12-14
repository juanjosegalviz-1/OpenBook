#!/usr/bin/env node
/*
 * Comprobación de arranque real de OpenBook en Chrome/Edge con perfil aislado.
 * Uso: node smoke-navegador.js <carpeta-perfil> <ruta-index.html> [timeout-ms]
 *
 * Espera a DevToolsActivePort (el lanzador debe haberse iniciado con
 * --remote-debugging-port=0), se conecta por CDP, recarga la página file://
 * y comprueba que OpenBook carga sin excepciones, pinta la interfaz y dispondrá
 * de IndexedDB. Solo usa módulos integrados de Node (>=22, WebSocket global).
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { fileURLToPath } = require('url');

const perfil = process.argv[2];
const indexEsperado = process.argv[3];
const timeoutMs = Number(process.argv[4] || 30000);

if (!perfil || !indexEsperado) {
  console.error('Uso: node smoke-navegador.js <carpeta-perfil> <ruta-index.html> [timeout-ms]');
  process.exit(2);
}
if (typeof WebSocket === 'undefined') {
  console.error('Se necesita Node.js 22 o superior (WebSocket global) para esta prueba.');
  process.exit(2);
}

const dormir = ms => new Promise(resolve => setTimeout(resolve, ms));
const rutaIndex = path.resolve(indexEsperado);

async function esperarPuerto() {
  const archivo = path.join(perfil, 'DevToolsActivePort');
  const limite = Date.now() + timeoutMs;
  while (Date.now() < limite) {
    try {
      const lineas = fs.readFileSync(archivo, 'utf8').split(/\r?\n/);
      const puerto = Number(lineas[0]);
      if (Number.isInteger(puerto) && puerto > 0) return { puerto, rutaNavegador: (lineas[1] || '').trim() };
    } catch (e) { /* aún no existe */ }
    await dormir(100);
  }
  throw new Error('Chrome no creó DevToolsActivePort en ' + archivo);
}

async function esperarPagina(puerto) {
  const limite = Date.now() + timeoutMs;
  let ultimo = '';
  while (Date.now() < limite) {
    try {
      const respuesta = await fetch(`http://127.0.0.1:${puerto}/json/list`);
      const objetivos = await respuesta.json();
      const paginas = objetivos.filter(o => o.type === 'page' && o.webSocketDebuggerUrl);
      const objetivo = paginas.find(o => /index\.html(?:[?#]|$)/i.test(o.url || '')) || paginas[0];
      if (objetivo) return objetivo;
    } catch (e) { ultimo = e.message; }
    await dormir(150);
  }
  throw new Error('No apareció ninguna pestaña de Chrome para inspeccionar' + (ultimo ? ': ' + ultimo : ''));
}

function conectar(url) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    const pendientes = new Map();
    const eventos = [];
    let siguienteId = 0;
    ws.onopen = () => resolve({
      ws,
      eventos,
      enviar(method, params = {}) {
        return new Promise((res, rej) => {
          const id = ++siguienteId;
          pendientes.set(id, { res, rej, method });
          ws.send(JSON.stringify({ id, method, params }));
        });
      }
    });
    ws.onerror = e => reject(new Error('Error WebSocket CDP: ' + (e.message || 'desconocido')));
    ws.onmessage = ev => {
      let m;
      try { m = JSON.parse(ev.data); } catch (e) { return; }
      if (m.id && pendientes.has(m.id)) {
        const p = pendientes.get(m.id);
        pendientes.delete(m.id);
        if (m.error) p.rej(new Error(`${p.method}: ${m.error.message || JSON.stringify(m.error)}`));
        else p.res(m.result);
      } else if (m.method) {
        eventos.push(m);
      }
    };
  });
}

async function evaluar(cdp, expression, awaitPromise = false) {
  const r = await cdp.enviar('Runtime.evaluate', { expression, returnByValue: true, awaitPromise });
  if (r.exceptionDetails) {
    throw new Error('Excepción al evaluar en la página: ' + (r.exceptionDetails.text || JSON.stringify(r.exceptionDetails)));
  }
  return r.result ? r.result.value : undefined;
}

(async () => {
  const { puerto, rutaNavegador } = await esperarPuerto();
  const objetivo = await esperarPagina(puerto);
  const cdp = await conectar(objetivo.webSocketDebuggerUrl);
  try {
    await cdp.enviar('Runtime.enable');
    await cdp.enviar('Page.enable');
    await cdp.enviar('Log.enable');
    cdp.eventos.length = 0;

    // Recargar para observar la carga completa desde el principio.
    await cdp.enviar('Page.reload', { ignoreCache: true });
    const limite = Date.now() + timeoutMs;
    let estado = null;
    while (Date.now() < limite) {
      await dormir(200);
      try {
        estado = await evaluar(cdp, `(() => {
          const listo = document.readyState === 'complete';
          const filtros = document.getElementById('filters');
          return {
            listo,
            href: location.href,
            title: document.title,
            header: (document.querySelector('header strong')?.textContent || '').trim(),
            theme: document.body ? document.body.dataset.theme : '',
            hasLibrary: !!document.getElementById('library'),
            hasStudio: !!document.getElementById('studio'),
            filtrosHijos: filtros ? filtros.children.length : -1,
            hojasEstilo: document.styleSheets.length,
            scripts: document.scripts.length
          };
        })()`);
        if (estado.listo && estado.filtrosHijos > 0) break;
      } catch (e) { /* la recarga puede destruir el contexto un instante */ }
    }
    await dormir(600);

    const final = await evaluar(cdp, `(() => ({
      listo: document.readyState === 'complete',
      href: location.href,
      title: document.title,
      header: (document.querySelector('header strong')?.textContent || '').trim(),
      theme: document.body ? document.body.dataset.theme : '',
      hasLibrary: !!document.getElementById('library'),
      hasStudio: !!document.getElementById('studio'),
      filtrosHijos: document.getElementById('filters') ? document.getElementById('filters').children.length : -1,
      hojasEstilo: document.styleSheets.length,
      scripts: document.scripts.length,
      bodyHeight: document.body ? document.body.getBoundingClientRect().height : 0,
      idioma: document.documentElement.lang
    }))()`);

    const basesDatos = await evaluar(cdp, `indexedDB.databases().then(d => d.map(x => x.name))`, true).catch(() => []);
    const excepciones = cdp.eventos
      .filter(e => e.method === 'Runtime.exceptionThrown')
      .map(e => e.params?.exceptionDetails?.exception?.description || e.params?.exceptionDetails?.text || 'excepción');
    const erroresLog = cdp.eventos
      .filter(e => e.method === 'Log.entryAdded' && e.params?.entry?.level === 'error')
      .map(e => e.params.entry.text || e.params.entry.url || 'error');
    const erroresConsola = cdp.eventos
      .filter(e => e.method === 'Runtime.consoleAPICalled' && e.params?.type === 'error')
      .map(e => (e.params.args || []).map(a => a.value || a.description || '').join(' '));

    const problemas = [];
    if (!final.listo) problemas.push('la página no terminó de cargar');
    if (!/OpenBook/i.test(final.title)) problemas.push('título inesperado: ' + final.title);
    if (final.header !== 'OpenBook') problemas.push('cabecera inesperada: ' + final.header);
    if (!final.hasLibrary || !final.hasStudio) problemas.push('faltan contenedores principales de la interfaz');
    if (!(final.filtrosHijos > 0)) problemas.push('la barra de estantes/categorías no se pintó');
    if (!(final.hojasEstilo >= 5)) problemas.push('no se cargaron todas las hojas de estilo');
    if (!(final.scripts >= 12)) problemas.push('no se cargaron todos los scripts locales');
    if (!/^\d+$/.test(String(final.theme)) || Number(final.theme) < 1) problemas.push('tema no inicializado');
    if (!basesDatos.includes('OpenBook')) problemas.push('IndexedDB "OpenBook" no se creó: ' + JSON.stringify(basesDatos));
    if (!final.href.startsWith('file://')) problemas.push('la página no usa file://: ' + final.href);
    else {
      let rutaReal = '';
      try { rutaReal = path.resolve(fileURLToPath(final.href.split('#')[0].split('?')[0])); } catch (e) { problemas.push('URL file:// no válida: ' + final.href); }
      const normalizar = p => process.platform === 'win32' ? p.toLowerCase() : p;
      if (rutaReal && normalizar(rutaReal) !== normalizar(rutaIndex)) problemas.push(`la página abierta (${rutaReal}) no es el index.html esperado (${rutaIndex})`);
    }
    if (excepciones.length) problemas.push('excepciones JS: ' + excepciones.join(' | '));
    if (erroresLog.length) problemas.push('errores de registro: ' + erroresLog.join(' | '));
    if (erroresConsola.length) problemas.push('errores de consola: ' + erroresConsola.join(' | '));

    if (problemas.length) {
      console.error('FALLO EN NAVEGADOR: ' + problemas.join('; '));
      console.error(JSON.stringify({ estado: final, basesDatos, excepciones, erroresLog, erroresConsola }, null, 2));
      process.exitCode = 1;
    } else {
      console.log(JSON.stringify({
        ok: true, href: final.href, title: final.title, theme: final.theme, filtros: final.filtrosHijos,
        hojasEstilo: final.hojasEstilo, scripts: final.scripts, basesDatos, navegador: rutaNavegador || ''
      }));
    }
  } finally {
    try { await Promise.race([cdp.enviar('Browser.close'), dormir(1500)]); } catch (e) { /* se cierra igualmente */ }
    try { cdp.ws.close(); } catch (e) { }
  }
})().catch(e => {
  console.error('FALLO EN NAVEGADOR: ' + (e && e.stack || e));
  process.exit(1);
});
