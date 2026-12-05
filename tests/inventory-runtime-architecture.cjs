'use strict';

const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const build = fs.readFileSync(path.join(root, 'scripts', 'build.cjs'), 'utf8');
const loader = fs.readFileSync(path.join(root, 'server', 'pdf', 'bundle-loader.cjs'), 'utf8');
const app = fs.readFileSync(path.join(root, 'app.js'), 'utf8');
const inventoryRoutes = fs.readFileSync(path.join(root, 'src', 'routes', 'inventory.ts'), 'utf8');
const productRoutes = fs.readFileSync(path.join(root, 'src', 'routes', 'products.ts'), 'utf8');

if (/inventory-v3|mountInventoryV3|inventory_v3/i.test(build)) {
  throw new Error('Stock architecture regression: build still depends on the parallel V3 inventory subsystem.');
}
if (/inventory-v3|mountInventoryV3|inventory_v3/i.test(loader)) {
  throw new Error('Stock architecture regression: runtime loader still exposes the parallel V3 inventory subsystem.');
}
if (!loader.includes('UNIQUEPOS_RUNTIME_MOUNTS_CANONICAL_STOCK_V1') || !loader.includes("inventory: 'product_stock'")) {
  throw new Error('Stock architecture regression: runtime loader does not identify the canonical product_stock model.');
}
if (!loader.includes('mountQuotationsV2')) {
  throw new Error('Stock architecture regression: removing V3 inventory must preserve the quotations runtime integration.');
}
if (/inventory-v3|\/api\/v3\/inventory/i.test(app)) {
  throw new Error('Stock architecture regression: application startup still references V3 inventory routes.');
}
for (const route of [
  'router.post("/inventory/receive"',
  'router.post("/inventory/set"',
  'router.post("/inventory/adjust"',
  'router.get("/inventory/movements"',
]) {
  if (!inventoryRoutes.includes(route)) {
    throw new Error(`Stock architecture regression: canonical inventory route missing: ${route}`);
  }
}
if (!inventoryRoutes.includes('productStockTable') || !productRoutes.includes('productStockTable')) {
  throw new Error('Stock architecture regression: inventory and product routes must share productStockTable.');
}

console.log('[stock-architecture] PASS: runtime no longer mounts V3; canonical product_stock routes and quotations integration remain present.');
