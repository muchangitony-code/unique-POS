"use strict";

const fs = require("node:fs");
const path = require("node:path");

const migrationPath = path.join(__dirname, "..", "migrations", "0012_smart_product_categories_and_stock_sync.sql");
const sql = fs.readFileSync(migrationPath, "utf8");

const requiredCategories = [
  "Inverters",
  "Batteries",
  "Solar Panels",
  "Breakers",
  "Contactors",
  "Isolators",
  "Bulbs",
  "Lighting",
  "Switches & Sockets",
  "Cables",
  "Conduit",
  "Plugs & Adapters",
  "Fittings",
  "Networking"
];

const examples = [
  ["30W LED Bulbs", "Bulbs"],
  ["30W Rechargeable Bulbs", "Bulbs"],
  ["300W Solar Floodlight", "Lighting"],
  ["2 gang Switch Cacher", "Switches & Sockets"],
  ["63A MCB 2P", "Breakers"],
  ["10kW Hybrid Inverter", "Inverters"],
  ["5kWh Lithium Battery", "Batteries"],
  ["550W Solar Panel", "Solar Panels"],
  ["4mm Twin and Earth Cable", "Cables"],
  ["25mm PVC Conduit", "Conduit"]
];

function normalize(value) {
  return String(value || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim().replace(/\s+/g, " ");
}

const failures = [];

for (const category of requiredCategories) {
  if (!sql.includes(`('${category}'`)) failures.push(`Missing seeded category rule: ${category}`);
}

for (const [name, expected] of examples) {
  const normalized = normalize(name);
  const ruleRows = sql
    .split("\n")
    .filter((line) => line.includes(`'${expected}'`));
  if (!ruleRows.length) {
    failures.push(`Missing rule for ${expected}: ${name}`);
    continue;
  }
  const categoryMentionedInMigration = ruleRows.some((line) => normalize(line).includes(normalize(name.split(" ")[1] || "")) || normalized.split(" ").some((token) => normalize(line).includes(token)));
  if (!categoryMentionedInMigration) failures.push(`Rule does not visibly cover example ${name} -> ${expected}`);
}

for (const requiredFragment of [
  "CREATE TABLE IF NOT EXISTS product_category_rules",
  "CREATE OR REPLACE FUNCTION infer_product_category_id",
  "CREATE TRIGGER products_auto_infer_category_trigger",
  "UPDATE products\nSET category_id = infer_product_category_id(product_name)",
  "CREATE TRIGGER product_stock_sync_legacy_total_trigger",
  "UPDATE products p\nSET current_stock = COALESCE"
]) {
  if (!sql.includes(requiredFragment)) failures.push(`Missing migration safety feature: ${requiredFragment}`);
}


const categoryRoutes = fs.readFileSync(path.join(__dirname, "..", "src", "routes", "categories.ts"), "utf8");
const productRoutes = fs.readFileSync(path.join(__dirname, "..", "src", "routes", "products.ts"), "utf8");
const categoryUi = fs.readFileSync(path.join(__dirname, "..", "scripts", "product-category-free-entry-ui.cjs"), "utf8");
const appUi = fs.readFileSync(path.join(__dirname, "..", "public", "app.js"), "utf8");
const reactProductsUi = fs.readFileSync(path.join(__dirname, "..", "pages", "products.tsx"), "utf8");
for (const [label, source, fragment] of [
  ["category create endpoint", categoryRoutes, 'router.post("/categories"'],
  ["category edit endpoint", categoryRoutes, 'router.patch("/categories/:id"'],
  ["category merge endpoint", categoryRoutes, 'router.post("/categories/:id/merge"'],
  ["safe product reassignment on category merge", categoryRoutes, "tx.update(productsTable).set({ categoryId: target.id })"],
  ["typed category create on product", productRoutes, "requestedCategoryName"],
  ["typed category edit on product", productRoutes, "category_name !== undefined"],
  ["category input submits backend field", categoryUi, 'name="category_name"'],
  ["category suggestion targets free-entry input", appUi, 'getElementById("productCategoryInput")'],
  ["quick-create category updates free-entry input", appUi, "getElementById('productCategoryInput')"],
  ["React product form supports typed categories", reactProductsUi, 'name="category_name"'],
  ["React product form can select existing categories", reactProductsUi, 'name="category_id"'],
  ["React product screen has category management", reactProductsUi, "Manage Product Categories"],
  ["React product screen can create categories", reactProductsUi, "Add Category"],
  ["React product screen can edit categories", reactProductsUi, "Edit Name"]
]) {
  if (!source.includes(fragment)) failures.push("Missing " + label);
}


const identifierMigrationRunner = fs.readFileSync(path.join(__dirname, "apply-product-identifier-sequence.cjs"), "utf8");
const stagingMigrationBootstrap = fs.readFileSync(path.join(__dirname, "prepare-staging-migrations.cjs"), "utf8");
for (const required of ['RAILWAY_ENVIRONMENT_NAME !== "staging"', 'UNIQUEPOS_STAGING_MIGRATION_BOOTSTRAP !== "YES"', "schema_migrations", "deploy-migrations.cjs"]) {
  if (!stagingMigrationBootstrap.includes(required)) failures.push("Staging migration bootstrap missing safety gate: " + required);
}

for (const required of ["0033_canonical_product_identifier_sequence.sql", "BEGIN", "COMMIT", "to_regclass('public.inventory_product_identifier_seq')", "no product rows were modified", "INSERT INTO schema_migrations (name) VALUES ($1) ON CONFLICT (name) DO NOTHING"]) {
  if (!identifierMigrationRunner.includes(required)) failures.push("Product identifier migration runner missing safety assertion: " + required);
}
const identifierMigrationSql = fs.readFileSync(path.join(__dirname, "..", "migrations", "0033_canonical_product_identifier_sequence.sql"), "utf8");
if (/DROP\s+SEQUENCE|DROP\s+TABLE|TRUNCATE|DELETE\s+FROM/i.test(identifierMigrationSql)) failures.push("Product identifier migration contains destructive SQL.");

if (failures.length) {
  console.error("Product category regression checks FAILED:");
  failures.forEach((failure) => console.error(`- ${failure}`));
  process.exit(1);
}

console.log(`Product category regression checks passed: ${requiredCategories.length} category rules, ${examples.length} representative product names, and stock/category triggers verified.`);
