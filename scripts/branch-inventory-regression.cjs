'use strict';

const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const inventory = fs.readFileSync(path.join(root, 'src', 'routes', 'inventory.ts'), 'utf8');
const loader = fs.readFileSync(path.join(root, 'server', 'pdf', 'bundle-loader.cjs'), 'utf8');

function assertIncludes(source, text, message) {
  if (!source.includes(text)) throw new Error(message);
}

assertIncludes(inventory, 'branchCondition(stockMovementsTable.branchId, req)', 'Movement history must be restricted to the actor branch scope.');
assertIncludes(inventory, 'const scope = getBranchScope(req)', 'Stock count must resolve the actor branch scope.');
assertIncludes(inventory, 'eq(productStockTable.branchId, scope.branchId as number)', 'Single-branch stock count must query product_stock for the active branch.');
assertIncludes(inventory, 'productStockTable', 'Stock count must use the canonical product_stock table.');
assertIncludes(loader, 'inventory: \'product_stock\'', 'Runtime health must identify canonical product_stock.');
if (/inventory-v3|mountInventoryV3|inventory_v3/i.test(loader)) {
  throw new Error('Runtime loader must not expose the parallel V3 inventory architecture.');
}

console.log('[branch-inventory-regression] canonical product_stock branch-scope contract verified.');
