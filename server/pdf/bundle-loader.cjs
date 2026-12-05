'use strict';
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');

const RUNTIME_MOUNT_MARKER = 'UNIQUEPOS_RUNTIME_MOUNTS_CANONICAL_STOCK_V1';

function findExpressAppDeclaration(source) {
  for (const pattern of [
    /^\s*(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*express\(\)\s*;?/m,
    /^\s*(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*\(0,\s*[A-Za-z_$][\w$]*\.default\)\(\)\s*;?/m,
  ]) {
    const match = pattern.exec(source);
    if (match) return { appVar: match[1], end: match.index + match[0].length };
  }
  return null;
}

function prepareRuntimeSource(filename) {
  const source = fs.readFileSync(filename, 'utf8');
  if (source.includes(RUNTIME_MOUNT_MARKER)) return source;

  const declaration = findExpressAppDeclaration(source);
  if (!declaration) throw new Error('Runtime integration: Express application declaration not found.');

  const { appVar, end } = declaration;
  const code = `
/* ${RUNTIME_MOUNT_MARKER} */
(() => {
  const { mountQuotationsV2 } = require('./server/quotations-v2.cjs');
  const { page: quotationsPage } = require('./server/quotations-v2-ui.cjs');

  ${appVar}.use((req, res, next) => {
    if (req.body !== undefined || !['POST', 'PUT', 'PATCH'].includes(req.method)) return next();
    const type = String(req.headers['content-type'] || '').toLowerCase();
    if (!type.includes('application/json')) return next();

    let raw = '';
    req.setEncoding('utf8');
    req.on('data', chunk => {
      raw += chunk;
      if (raw.length > 10485760) {
        res.status(413).json({ error: 'Request too large' });
        req.destroy();
      }
    });
    req.on('end', () => {
      if (res.headersSent) return;
      try {
        req.body = raw ? JSON.parse(raw) : {};
        next();
      } catch (_err) {
        res.status(400).json({ error: 'Invalid JSON request body' });
      }
    });
    req.on('error', next);
  });

  ${appVar}.get('/api/healthz', (_req, res) =>
    res.status(200).json({ status: 'ok', ok: true, service: 'unique-pos', inventory: 'product_stock', quotations: 'v2' })
  );
  ${appVar}.get('/quotations', (_req, res) => res.type('html').send(quotationsPage()));
  ${appVar}.get('/api/navigation/quotations', (_req, res) =>
    res.json({ label: 'Quotations', href: '/quotations', module: 'quotations-v2' })
  );
  mountQuotationsV2(${appVar});
})();
`;

  return source.slice(0, end) + code + source.slice(end);
}

async function loadIndex() {
  const sourceFilename = path.join(__dirname, '..', '..', 'index.cjs');
  const runtimeFilename = path.join(__dirname, '..', '..', 'index.runtime.cjs');
  try {
    if (fs.existsSync(runtimeFilename)) fs.unlinkSync(runtimeFilename);
  } catch (_) {}

  const source = prepareRuntimeSource(sourceFilename);
  const runtimeModule = new Module(sourceFilename, module);
  runtimeModule.filename = sourceFilename;
  runtimeModule.paths = Module._nodeModulePaths(path.dirname(sourceFilename));
  runtimeModule._compile(source, sourceFilename);
  return runtimeModule.exports;
}

module.exports = { loadIndex, prepareRuntimeSource };
