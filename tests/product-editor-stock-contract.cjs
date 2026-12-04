'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const ui = fs.readFileSync(path.join(root, 'pages/products.tsx'), 'utf8');
const api = fs.readFileSync(path.join(root, 'frontend/api-client.ts'), 'utf8');
const route = fs.readFileSync(path.join(root, 'src/routes/products.ts'), 'utf8');

assert.match(api, /useUpdateProduct=mutation\('\/api\/products\/\{id\}','PATCH'\)/, 'Product edit must call the ID-based PATCH route');
assert.match(ui, /Set Stock To \(physical count\)/, 'Edit form must expose a stock correction input');
assert.match(ui, /Opening Stock/, 'Create form must expose opening stock');
assert.match(ui, /adjustment_reason/, 'Edit form must collect a stock correction reason');
assert.match(ui, /onError:/, 'Create/edit errors must be shown to the user');
assert.match(route, /db\.transaction\(async \(tx\)/, 'Product creation/edit stock writes must be transactional');
assert.match(route, /type: "opening"/, 'Opening stock must create an opening movement');
assert.match(route, /type: "adjustment"/, 'Stock corrections must create adjustment movements');
assert.match(route, /A reason is required when correcting stock/, 'Stock corrections must require a reason');
assert.match(route, /\.for\("update"\)/, 'Stock correction must lock the branch stock row');

assert.match(route, /Select a single branch before changing stock/, 'All-branch view must not write a stock correction into a guessed branch');
const buildPatcher = fs.readFileSync(path.join(root, 'scripts/auto-product-code-ui.cjs'), 'utf8');
assert.match(buildPatcher, /delete payload\\.current_stock/, 'Unchanged stock must not be rewritten during metadata-only edits');
assert.match(buildPatcher, /delete payload\\.min_stock/, 'Unchanged minimum stock must not be rewritten during metadata-only edits');

console.log('[product-editor-stock-contract] PASS');
