#!/usr/bin/env node
/*
 * rebuild-classic.cjs — reconstruye vendor/pdfjs/pdf.min.js y pdf.worker.min.js
 * a partir del tarball oficial de pdfjs-dist 4.2.67 en npm.
 *
 * Requisitos: Node.js >= 18 (fetch y crypto nativos) y `tar` en PATH.
 * Sin dependencias npm adicionales. Uso:
 *   node vendor/pdfjs/rebuild-classic.cjs [--tarball <ruta.tgz>] [--out <directorio>]
 *
 * El script:
 *   1. descarga (o usa) el tarball oficial y verifica tamaño, SHA-256 e integridad SHA-512 de npm;
 *   2. extrae el paquete y verifica el SHA-256 de legacy/build/pdf.min.mjs, pdf.worker.min.mjs y LICENSE;
 *   3. convierte el límite de módulo ESM en un script clásico (IIFE) que expone
 *      globalThis.pdfjsLib y globalThis.pdfjsWorker.WorkerMessageHandler;
 *   4. comprueba que los SHA-256 de salida coinciden con los fijados.
 *
 * Solo se transforma el límite del módulo: se elimina `export{...};` final y se
 * asigna a globalThis; el build 4.2.67 usa top-level await de webpack, por lo que
 * el API se arranca en una IIFE async que expone pdfjsLibReady/pdfjsLibPromise.
 * No se modifica lógica de parseo, renderizado, fuentes ni el worker.
 */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const vm = require('vm');
const { execFileSync } = require('child_process');

const EXPECTED = Object.freeze({
  version: '4.2.67',
  tarballUrl: 'https://registry.npmjs.org/pdfjs-dist/-/pdfjs-dist-4.2.67.tgz',
  tarballBytes: 10050647,
  tarballSha256: 'c26bcf57ef942ba267cd7b3897a610d375428ed2e8cc223d659e6e5478b8c80c',
  tarballIntegrity: 'sha512-rJmuBDFpD7cqC8WIkQUEClyB4UAH05K4AsyewToMTp2gSy3Rrx8c1ydAVqlJlGv3yZSOrhEERQU/4ScQQFlLHA==',
  inputs: {
    'legacy/build/pdf.min.mjs': '410b149eae133506e6c3f2764e95d5d444fa706bbc450d6e63060ea7605c707d',
    'legacy/build/pdf.worker.min.mjs': '094d2c8f779f6bc19d81bca80711748a63b4a95ffa79a5b67f9fcc6cd8c85e3b',
    'LICENSE': '0d542e0c8804e39aa7f37eb00da5a762149dc682d7829451287e11b938e94594'
  },
  outputs: {
    'pdf.min.js': '54f7338cc1cb5d7d5e8e4d2b93539692d50ee2a9886d3943cb7b854e2a8a7da3',
    'pdf.worker.min.js': '0c2fb67407374d3aa263e514b27f3076c6d70e181bafd72a72e06983e23c54d1'
  }
});

function sha256(buf) { return crypto.createHash('sha256').update(buf).digest('hex'); }
function sha512Base64(buf) { return 'sha512-' + crypto.createHash('sha512').update(buf).digest('base64'); }
function checkHash(label, buf, expected) {
  const actual = expected.length === 64 ? sha256(buf) : sha512Base64(buf);
  if (actual !== expected) throw new Error(`${label}: hash inesperado ${actual} (esperado ${expected})`);
  return actual;
}

function parseExportList(list) {
  return list.split(',').map(entry => {
    const m = entry.trim().match(/^([A-Za-z_$][\w$]*)(?:\s+as\s+([A-Za-z_$][\w$]*))?$/);
    if (!m) throw new Error('Entrada de export no soportada: ' + JSON.stringify(entry));
    return { local: m[1], exported: m[2] || m[1] };
  });
}

function convertModule(src, filename) {
  let code = src.replace(/\n?\/\/# sourceMappingURL=[^\r\n]*\s*$/, '\n');
  const idx = code.lastIndexOf('export{');
  if (idx < 0) throw new Error(filename + ': no se encontró la sentencia export{...} final');
  const close = code.indexOf('};', idx);
  if (close < 0 || code.slice(close + 2).trim() !== '') throw new Error(filename + ': código inesperado tras export{...}');
  if (/\bimport\.meta\b/.test(code)) throw new Error(filename + ': import.meta requiere revisión manual');
  const exports = parseExportList(code.slice(idx + 'export{'.length, close));
  return { body: code.slice(0, idx), exports };
}

function buildClassic(packageDir, key) {
  const job = key === 'lib'
    ? {
        input: 'legacy/build/pdf.min.mjs',
        output: 'pdf.min.js',
        globalName: 'pdfjsLib',
        banner: `/*! pdfjs-dist ${EXPECTED.version} (legacy) - classic-script wrapper generated from the official legacy/build/pdf.min.mjs. See NOTICE.md. */\n`
      }
    : {
        input: 'legacy/build/pdf.worker.min.mjs',
        output: 'pdf.worker.min.js',
        globalName: 'pdfjsWorker',
        banner: `/*! pdfjs-dist ${EXPECTED.version} (legacy worker) - classic-script wrapper generated from the official legacy/build/pdf.worker.min.mjs. See NOTICE.md. */\n`
      };
  const src = fs.readFileSync(path.join(packageDir, job.input), 'utf8');
  const { body, exports } = convertModule(src, job.input);
  const props = exports.map(e => `  ${JSON.stringify(e.exported)}: ${e.local}`).join(',\n');
  const needsAsync = key === 'lib' && body.includes('globalThis.pdfjsLibPromise');
  let out;
  if (needsAsync) {
    out = `${job.banner}(function () {\n"use strict";\nvar ready = (async function () {\n${body}\nglobalThis.${job.globalName} = {\n${props}\n};\n})();\nglobalThis.pdfjsLibReady = ready;\nready.catch(function (error) { globalThis.pdfjsLibError = error; });\n})();\n`;
  } else {
    out = `${job.banner}(function () {\n"use strict";\n${body}\nglobalThis.${job.globalName} = {\n${props}\n};\n})();\n`;
  }
  // El resultado debe ser JavaScript clásico válido (sin import/export ni TLA).
  new vm.Script(out, { filename: job.output });
  return { output: job.output, content: out, asyncWrapper: needsAsync, exportCount: exports.length };
}

async function main() {
  const args = process.argv.slice(2);
  const opt = name => {
    const i = args.indexOf(name);
    return i >= 0 && args[i + 1] ? args[i + 1] : null;
  };
  const outDir = path.resolve(opt('--out') || __dirname);
  const localTarball = opt('--tarball');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'openbook-pdfjs-rebuild-'));

  try {
    let tarballPath = localTarball;
    if (tarballPath) {
      tarballPath = path.resolve(tarballPath);
    } else {
      console.log(`Descargando ${EXPECTED.tarballUrl} ...`);
      const response = await fetch(EXPECTED.tarballUrl);
      if (!response.ok) throw new Error(`HTTP ${response.status} al descargar el tarball oficial`);
      tarballPath = path.join(tmp, `pdfjs-dist-${EXPECTED.version}.tgz`);
      fs.writeFileSync(tarballPath, Buffer.from(await response.arrayBuffer()));
    }
    const tgz = fs.readFileSync(tarballPath);
    if (tgz.length !== EXPECTED.tarballBytes) throw new Error(`Tamaño de tarball inesperado: ${tgz.length}`);
    checkHash('tarball SHA-256', tgz, EXPECTED.tarballSha256);
    checkHash('tarball integridad npm', tgz, EXPECTED.tarballIntegrity);

    const extractDir = path.join(tmp, 'extract');
    fs.mkdirSync(extractDir, { recursive: true });
    execFileSync(process.platform === 'win32' ? 'tar.exe' : 'tar', ['-xf', tarballPath, '-C', extractDir], { stdio: 'pipe' });
    const packageDir = path.join(extractDir, 'package');
    const pkg = JSON.parse(fs.readFileSync(path.join(packageDir, 'package.json'), 'utf8'));
    if (pkg.version !== EXPECTED.version || pkg.license !== 'Apache-2.0') {
      throw new Error(`package.json inesperado: ${pkg.version} / ${pkg.license}`);
    }
    for (const [rel, expected] of Object.entries(EXPECTED.inputs)) {
      checkHash(rel, fs.readFileSync(path.join(packageDir, rel)), expected);
    }

    fs.mkdirSync(outDir, { recursive: true });
    const outputs = {};
    for (const key of ['lib', 'worker']) {
      const built = buildClassic(packageDir, key);
      const expected = EXPECTED.outputs[built.output];
      const actual = checkHash(built.output, Buffer.from(built.content, 'utf8'), expected);
      fs.writeFileSync(path.join(outDir, built.output), built.content);
      outputs[built.output] = { bytes: Buffer.byteLength(built.content), sha256: actual, asyncWrapper: built.asyncWrapper, exportCount: built.exportCount };
    }
    const license = fs.readFileSync(path.join(packageDir, 'LICENSE'));
    checkHash('LICENSE', license, EXPECTED.inputs.LICENSE);
    fs.writeFileSync(path.join(outDir, 'LICENSE'), license);

    console.log(JSON.stringify({
      pdfjsDist: EXPECTED.version,
      source: EXPECTED.tarballUrl,
      tarball: { bytes: tgz.length, sha256: EXPECTED.tarballSha256, integrity: EXPECTED.tarballIntegrity },
      inputs: EXPECTED.inputs,
      outputs,
      license: { file: 'LICENSE', sha256: EXPECTED.inputs.LICENSE }
    }, null, 2));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

main().catch(error => {
  console.error('rebuild-classic: ' + error.message);
  process.exit(1);
});
