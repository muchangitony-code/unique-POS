'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { scanMigrations } = require('../scripts/migration-safety.cjs');

function read(file) { return fs.readFileSync(path.resolve(__dirname, '..', file), 'utf8'); }

const app = read('app.js');
const bootstrap = read('scripts/bootstrap-db.cjs');
const reset = read('scripts/production-reset.cjs');
const directRunner = read('scripts/run-migrations.cjs');
const migrationEngine = read('scripts/migration-engine.cjs');
const packageJson = JSON.parse(read('package.json'));
const policy = JSON.parse(read('migration-safety.json'));

if (/applyMigrations/.test(bootstrap)) throw new Error('Application bootstrap must not import or call applyMigrations.');
if (/if\s*\(\s*scope\s*===\s*['"]all['"]|RESET_SCOPE\s*===?\s*['"]all['"]/.test(reset)) throw new Error('Production reset all mode must remain removed.');
if (/TRUNCATE TABLE[\s\S]*CASCADE|CASCADE/.test(reset)) throw new Error('Production reset must not contain CASCADE.');
if (packageJson.scripts['db:migrate'] !== 'node scripts/deploy-migrations.cjs') throw new Error('db:migrate must use the explicit deployment gate.');
if (!packageJson.scripts['db:migration-audit']) throw new Error('db:migration-audit script is missing.');
const stagingWorkflow = read('.github/workflows/pos-regression.yml');
const buildScript = read('scripts/build.cjs');
if (!/UNIQUEPOS_DISABLE_INTERNAL_STARTUP_MIGRATIONS:\s*["']?1/.test(stagingWorkflow)) throw new Error('Staging startup safety proof must disable internal startup migrations.');
if (!buildScript.includes("entryPoints: [path.join(root, 'src', 'index.ts')]")) throw new Error('Production backend must be built from the TypeScript entrypoint.');
if (!/outfile: runtimeIndex/.test(buildScript)) throw new Error('Production backend build must write the bundle consumed by app.js.');
if (buildScript.includes('build-runtime-patch.cjs') || buildScript.includes('patch-pos-product-access.cjs')) throw new Error('Build must not hand-patch generated backend bundles.');
if (!/UNIQUEPOS_TYPESCRIPT_BUILD_SOURCE/.test(buildScript)) throw new Error('Generated backend must carry its TypeScript source marker.');
const sourceEntry = read('src/index.ts');
if (/runStartupMigrations/.test(sourceEntry)) throw new Error('TypeScript entrypoint must not execute startup migrations.');
if (!/require\(["']\.\/server\/index\.cjs["']\)/.test(app)) throw new Error('Application entrypoint must load the production runtime bundle.');
if (!/MIGRATION_DEPLOY_TOKEN/.test(directRunner) || !/MIGRATION_CONFIRMATION/.test(directRunner)) throw new Error('Direct migration runner is not credential-gated.');
if (!/policy\[file\]\?\.action === 'retired'/.test(migrationEngine) || !/Destructive migration blocked/.test(migrationEngine)) throw new Error('Migration engine must block retired migrations and require backup-backed destructive approval.');
if (!/classifyMigration\(migrationSql\)/.test(migrationEngine) || !/requireBackupFile\(process\.env\.MIGRATION_BACKUP_FILE\)/.test(migrationEngine)) throw new Error('Migration engine must use the shared destructive SQL classifier and backup validation gate.');
const backupScript = read('scripts/backup-before-migration.cjs');
if (!/pg_restore/.test(backupScript) || !/archiveValidated: true/.test(backupScript)) throw new Error('Pre-migration backup must validate the custom-format archive before approving it.');


const productIdentifierMigration = read('migrations/0033_canonical_product_identifier_sequence.sql');
if (!/CREATE SEQUENCE IF NOT EXISTS public\\.inventory_product_identifier_seq/i.test(productIdentifierMigration)) throw new Error('Product identifier sequence creation must be idempotent.');
if (!/regexp_match\\(product_code, '\\(\\[0-9\\]\\+\\)\\(path.resolve(__dirname, '..', 'migrations'));
const knownRetired = [
  '0021_replace_canonical_catalog_with_exact_source.sql',
  '0023_production_catalog_clean_slate.sql',
  '0023_production_catalog_wipe.sql',
  '0023_production_clean_slate_catalog.sql',
  '0028_initialize_clean_inventory_catalog.sql',
  '0031_destroy_legacy_inventory_subsystem.sql'
];
for (const name of knownRetired) {
  const row = scanned.find((item) => item.name === name);
  if (!row) throw new Error(`Known destructive migration missing from scan: ${name}`);
  if (!row.destructive) throw new Error(`Known destructive migration was not classified as destructive: ${name}`);
  if (policy[name]?.action !== 'retired') throw new Error(`Known historical destructive migration is not marked retired: ${name}`);
}

const unknownDestructive = scanned.filter((row) => row.destructive && !policy[row.name]);
console.log(JSON.stringify({
  checkedMigrations: scanned.length,
  knownRetired,
  unknownDestructive: unknownDestructive.map((row) => ({ name: row.name, findings: row.findings }))
}, null, 2));
console.log('Deployment safety regression checks passed.');
\\)/i.test(productIdentifierMigration)) throw new Error('Product identifier migration must inspect existing numeric product-code suffixes.');
if (!/FROM public\\.products[\\s\\S]*WHERE product_code ~ '\\[0-9\\]\\+\\(path.resolve(__dirname, '..', 'migrations'));
const knownRetired = [
  '0021_replace_canonical_catalog_with_exact_source.sql',
  '0023_production_catalog_clean_slate.sql',
  '0023_production_catalog_wipe.sql',
  '0023_production_clean_slate_catalog.sql',
  '0028_initialize_clean_inventory_catalog.sql',
  '0031_destroy_legacy_inventory_subsystem.sql'
];
for (const name of knownRetired) {
  const row = scanned.find((item) => item.name === name);
  if (!row) throw new Error(`Known destructive migration missing from scan: ${name}`);
  if (!row.destructive) throw new Error(`Known destructive migration was not classified as destructive: ${name}`);
  if (policy[name]?.action !== 'retired') throw new Error(`Known historical destructive migration is not marked retired: ${name}`);
}

const unknownDestructive = scanned.filter((row) => row.destructive && !policy[row.name]);
console.log(JSON.stringify({
  checkedMigrations: scanned.length,
  knownRetired,
  unknownDestructive: unknownDestructive.map((row) => ({ name: row.name, findings: row.findings }))
}, null, 2));
console.log('Deployment safety regression checks passed.');
/i.test(productIdentifierMigration)) throw new Error('Product identifier migration must calculate the existing product-code high-water mark.');
if (!/setval\\([\\s\\S]*inventory_product_identifier_seq[\\s\\S]*max_existing_code IS NOT NULL/i.test(productIdentifierMigration)) throw new Error('Product identifier sequence must be initialized above existing product codes before generation.');
if (/DROP\\s+SEQUENCE|TRUNCATE|DELETE\\s+FROM|DROP\\s+TABLE/i.test(productIdentifierMigration)) throw new Error('Product identifier migration must not delete or reset existing data.');

const scanned = scanMigrations(path.resolve(__dirname, '..', 'migrations'));
const knownRetired = [
  '0021_replace_canonical_catalog_with_exact_source.sql',
  '0023_production_catalog_clean_slate.sql',
  '0023_production_catalog_wipe.sql',
  '0023_production_clean_slate_catalog.sql',
  '0028_initialize_clean_inventory_catalog.sql',
  '0031_destroy_legacy_inventory_subsystem.sql'
];
for (const name of knownRetired) {
  const row = scanned.find((item) => item.name === name);
  if (!row) throw new Error(`Known destructive migration missing from scan: ${name}`);
  if (!row.destructive) throw new Error(`Known destructive migration was not classified as destructive: ${name}`);
  if (policy[name]?.action !== 'retired') throw new Error(`Known historical destructive migration is not marked retired: ${name}`);
}

const unknownDestructive = scanned.filter((row) => row.destructive && !policy[row.name]);
console.log(JSON.stringify({
  checkedMigrations: scanned.length,
  knownRetired,
  unknownDestructive: unknownDestructive.map((row) => ({ name: row.name, findings: row.findings }))
}, null, 2));
console.log('Deployment safety regression checks passed.');
