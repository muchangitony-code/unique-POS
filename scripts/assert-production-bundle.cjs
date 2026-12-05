'use strict';

const fs = require('node:fs');
const path = require('node:path');

const bundlePath = path.resolve(__dirname, '..', 'server', 'index.cjs');
if (!fs.existsSync(bundlePath)) throw new Error('Production backend bundle is missing; run npm run build first.');
const bundle = fs.readFileSync(bundlePath, 'utf8');
const required = [
  'UNIQUEPOS_TYPESCRIPT_BUILD_SOURCE',
  '/inventory/set',
  '/inventory/receive',
  '/products',
  '/products/generate-barcodes',
  'inventory_product_identifier_seq',
];
for (const token of required) {
  if (!bundle.includes(token)) {
    throw new Error('Refusing to start an outdated backend bundle; missing: ' + token);
  }
  console.log('[prestart] verified production bundle contains ' + token);
}
