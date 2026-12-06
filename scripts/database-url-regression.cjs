"use strict";

const assert = require("node:assert/strict");
const { railwaySsl } = require("./database-url.cjs");

assert.equal(railwaySsl("postgres://user:pass@localhost:5432/pos"), false);
assert.equal(railwaySsl("postgres://user:pass@127.0.0.1:5432/pos"), false);
assert.equal(railwaySsl("postgres://user:pass@postgres-a5uu.railway.internal:5432/pos"), false);
assert.deepEqual(railwaySsl("postgres://user:pass@db.example.com:5432/pos"), { rejectUnauthorized: false });

console.log("[database-url-regression] PASS: local and Railway private Postgres use non-TLS; external Postgres uses TLS.");
