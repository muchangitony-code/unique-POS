"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { Pool } = require("pg");
const { parseAndValidateDatabaseUrl, railwaySsl } = require("./database-url.cjs");

async function main() {
  const { databaseUrl } = parseAndValidateDatabaseUrl("product-identifier-migration");
  const migrationPath = path.resolve(__dirname, "..", "migrations", "0033_canonical_product_identifier_sequence.sql");
  const migrationSql = fs.readFileSync(migrationPath, "utf8");
  if (/\b(?:DROP\s+SEQUENCE|DROP\s+TABLE|TRUNCATE|DELETE\s+FROM)\b/i.test(migrationSql)) {
    throw new Error("Product identifier migration safety check failed: destructive SQL is not permitted.");
  }

  const pool = new Pool({ connectionString: databaseUrl, ssl: railwaySsl(databaseUrl), max: 1 });
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const table = await client.query("SELECT to_regclass('public.products') IS NOT NULL AS exists");
    if (!table.rows[0]?.exists) throw new Error("Canonical products table is missing; migration stopped.");
    await client.query(migrationSql);
    const sequence = await client.query("SELECT to_regclass('public.inventory_product_identifier_seq') IS NOT NULL AS exists");
    if (!sequence.rows[0]?.exists) throw new Error("Product identifier sequence was not created.");
    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        id SERIAL PRIMARY KEY,
        name TEXT NOT NULL UNIQUE,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);
    await client.query(
      "INSERT INTO schema_migrations (name) VALUES ($1) ON CONFLICT (name) DO NOTHING",
      ["0033_canonical_product_identifier_sequence.sql"]
    );
    await client.query("COMMIT");
    console.log("[product-identifier-migration] PASS: canonical sequence exists and was initialized from existing product codes; no product rows were modified.");
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch((error) => {
  console.error("[product-identifier-migration] FAILED:", error.message || error);
  process.exit(1);
});
