import { drizzle } from "drizzle-orm/node-postgres";
import * as schema from "./schema";

const { Pool } = require("pg") as { Pool: new (options: Record<string, unknown>) => import("pg").Pool };

if (!process.env.DATABASE_URL) {
  throw new Error("DATABASE_URL must be set before the database package is loaded.");
}

export const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.PGSSL === "true" ? { rejectUnauthorized: false } : undefined,
});

export const db = drizzle(pool, { schema });

export * from "./schema";
