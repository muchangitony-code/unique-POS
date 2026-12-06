"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { Pool } = require("pg");
const { parseAndValidateDatabaseUrl, railwaySsl } = require("./database-url.cjs");

async function main() {
  if (process.env.RAILWAY_ENVIRONMENT_NAME !== "staging" || process.env.UNIQUEPOS_STAGING_MIGRATION_BOOTSTRAP !== "YES") {
    throw new Error("Staging bootstrap refused: this command is restricted to the explicitly enabled Railway staging environment.");
  }
  const { databaseUrl } = parseAndValidateDatabaseUrl("staging-migration-bootstrap");
  const pool = new Pool({ connectionString: databaseUrl, ssl: railwaySsl(databaseUrl), max: 1 });
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        id SERIAL PRIMARY KEY,
        name TEXT NOT NULL UNIQUE,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);
    await client.query(`
      CREATE TABLE IF NOT EXISTS product_import_jobs (
        id SERIAL PRIMARY KEY, source_type TEXT NOT NULL, file_name TEXT,
        source_name TEXT, object_path TEXT, status TEXT NOT NULL DEFAULT 'draft',
        column_mapping JSONB, options JSONB, summary JSONB,
        total_rows INTEGER NOT NULL DEFAULT 0, processed_rows INTEGER NOT NULL DEFAULT 0,
        valid_rows INTEGER NOT NULL DEFAULT 0, invalid_rows INTEGER NOT NULL DEFAULT 0,
        skipped_rows INTEGER NOT NULL DEFAULT 0, created_count INTEGER NOT NULL DEFAULT 0,
        updated_count INTEGER NOT NULL DEFAULT 0, duplicate_count INTEGER NOT NULL DEFAULT 0,
        error_count INTEGER NOT NULL DEFAULT 0, undo_data JSONB, last_error TEXT,
        created_by_id INTEGER, created_by_name TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        started_at TIMESTAMPTZ, completed_at TIMESTAMPTZ, undone_at TIMESTAMPTZ
      )
    `);
    await client.query(`
      CREATE TABLE IF NOT EXISTS product_import_rows (
        id SERIAL PRIMARY KEY,
        job_id INTEGER NOT NULL REFERENCES product_import_jobs(id) ON DELETE CASCADE,
        row_number INTEGER NOT NULL, raw_data JSONB NOT NULL, normalized_data JSONB,
        validation_errors JSONB, action TEXT, status TEXT NOT NULL DEFAULT 'pending',
        product_id INTEGER, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);
    await client.query("CREATE INDEX IF NOT EXISTS product_import_jobs_created_at_idx ON product_import_jobs (created_at DESC)");
    await client.query("CREATE INDEX IF NOT EXISTS product_import_jobs_status_idx ON product_import_jobs (status)");
    await client.query("CREATE INDEX IF NOT EXISTS product_import_rows_job_id_idx ON product_import_rows (job_id, row_number)");

    const policy = JSON.parse(fs.readFileSync(path.resolve(__dirname, "..", "migration-safety.json"), "utf8"));
    const retired = Object.entries(policy).filter(([, rule]) => rule?.action === "retired").map(([name]) => name);
    for (const name of retired) {
      await client.query("INSERT INTO schema_migrations (name) VALUES ($1) ON CONFLICT (name) DO NOTHING", [name]);
    }
    await client.query("COMMIT");
    console.log("[staging-migration-bootstrap] Prepared import prerequisites and recorded retired historical migrations only.");
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
    await pool.end();
  }

  const result = spawnSync(process.execPath, [path.resolve(__dirname, "deploy-migrations.cjs")], {
    cwd: path.resolve(__dirname, ".."),
    env: process.env,
    stdio: "inherit",
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error("Explicit staging migration deployment failed with exit code " + result.status);
  console.log("[staging-migration-bootstrap] PASS: staging schema migrations and bootstrap completed.");
}

main().catch((error) => {
  console.error("[staging-migration-bootstrap] FAILED:", error.message || error);
  process.exit(1);
});
