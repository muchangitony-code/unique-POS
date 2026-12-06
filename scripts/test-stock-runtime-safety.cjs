'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

const runtimeLoader = read('server/pdf/bundle-loader.cjs');
const dbModule = read('packages/db/src/index.ts');
const dbSchema = read('packages/db/src/schema.ts');
assert.match(dbModule, /drizzle\(pool, \{ schema \}\)/,
  'The restored workspace database module must create a typed Drizzle connection.');
assert.match(dbSchema, /pgTable\("product_stock"/,
  'The workspace schema must use the existing product_stock table.');
assert.match(dbSchema, /pgTable\("stock_movements"/,
  'The workspace schema must use the existing stock_movements ledger.');
assert.doesNotMatch(runtimeLoader, /inventory-v3|mountInventoryV3|inventory_v3/i,
  'The generated runtime must not mount the parallel V3 inventory subsystem.');
assert.match(runtimeLoader, /inventory:\s*'product_stock'/,
  'The runtime health endpoint must identify the canonical product_stock inventory.');

const build = read('scripts/build.cjs');
assert.doesNotMatch(build, /inventory-v3/i,
  'The build must not require or syntax-check the retired V3 inventory runtime.');
assert.ok(build.includes("entryPoints: [path.join(root, 'src', 'index.ts')]"),
  'The production backend must be compiled from the TypeScript entrypoint.');
assert.ok(build.includes('outfile: runtimeIndex'),
  'The source build must generate the exact server/index.cjs loaded by app.js.');
assert.ok(!build.includes('build-runtime-patch.cjs') && !build.includes('patch-pos-product-access.cjs'),
  'The production build must not hand-patch generated backend bundles.');
assert.ok(build.includes('requiredRuntimeRoutes'),
  'The build must assert stock and product-code routes in the generated bundle.');

const sourceEntry = read('src/index.ts');
const productRoutes = read('src/routes/products.ts');
assert.ok(productRoutes.includes('const result = await db.execute(sql`SELECT nextval('),
  'Product code generation must read the PostgreSQL query result object.');
assert.ok(productRoutes.includes('const row = result.rows[0]'),
  'Product code generation must extract the sequence value from result.rows[0].');
assert.ok(!productRoutes.includes('const [row] = await db.execute'),
  'Do not destructure the Drizzle PostgreSQL QueryResult as an iterable.');
assert.ok(productRoutes.includes('Product creation failed') && productRoutes.includes('res.status(409)') && productRoutes.includes('res.status(500)'),
  'Product creation must log failures and return structured 4xx/5xx responses.');
assert.ok(productRoutes.includes('current.cause ?? current.originalError'),
  'Product creation must unwrap DrizzleQueryError causes to map PostgreSQL constraint codes.');
const appSource = read('src/app.ts');
assert.ok(appSource.includes('Internal server error') && appSource.includes('Unhandled request error'),
  'Global async route errors must be logged and returned as HTTP JSON errors.');
const appEntry = read('app.js');
assert.ok(!appEntry.includes('mountAdminTestSaleDeleteRuntime')
  && !appEntry.includes('mountUserPermissionsRuntime')
  && !appEntry.includes('mountProductBulkImportRuntime')
  && !appEntry.includes('writeFileSync')
  && !appEntry.includes('runtimeSource.replace'),
  'The startup loader must not patch or rewrite the generated production bundle.');
assert.ok(appEntry.includes('require("./server/index.cjs")'),
  'npm start must load the exact generated server/index.cjs bundle.');
assert.doesNotMatch(sourceEntry, /runStartupMigrations/,
  'The TypeScript entrypoint must not execute migrations at application startup.');

const workflow = read('.github/workflows/regression.yml');
assert.doesNotMatch(workflow, /MIGRATION_ALLOW_DESTRUCTIVE|MIGRATION_DESTRUCTIVE_APPROVAL|MIGRATION_APPROVED_FILES/,
  'CI must never pre-authorise destructive migrations.');

const destructiveMigration = read('migrations/0031_destroy_legacy_inventory_subsystem.sql');
const productCodeMigration = read('migrations/0033_canonical_product_identifier_sequence.sql');
assert.ok(productCodeMigration.includes('CREATE SEQUENCE IF NOT EXISTS public.inventory_product_identifier_seq'));
assert.doesNotMatch(productCodeMigration, /inventory_products_v2|inventory_stock_v3|inventory_movements_v3/);
assert.match(destructiveMigration, /DROP TABLE IF EXISTS public\.product_stock CASCADE/i);
assert.match(destructiveMigration, /DROP TABLE IF EXISTS public\.stock_movements CASCADE/i);
const policy = JSON.parse(read('migration-safety.json'));
assert.equal(policy['0030_inventory_v3_authoritative.sql']?.action, 'retired',
  'The unused V3 schema migration must remain retired and must not execute.');
assert.equal(policy['0030_auto_product_identifiers.sql']?.action, 'retired',
  'The V3-only product identifier migration must remain retired.');
assert.equal(policy['0031_destroy_legacy_inventory_subsystem.sql']?.action, 'retired',
  'The destructive V3 cutover must be retired so deployment is blocked if it remains pending.');

console.log('Stock runtime safety checks passed. Destructive migration 0031 remains blocked.');
