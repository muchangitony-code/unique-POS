import { Router } from "express";
import { pool } from "@workspace/db";
import { logAudit } from "../lib/audit";
import { resolveWriteBranchId } from "../lib/branch-scope";
import { makeBarcode } from "./products";

type ProductBulkDependencies = {
  Router: typeof Router;
  pool: typeof pool;
  logAudit: typeof logAudit;
  makeBarcode: typeof makeBarcode;
  resolveWriteBranchId: typeof resolveWriteBranchId;
  detectProductCategorySuggestion: (value: unknown) => Promise<null>;
};

const { createProductBulkRouter } = require("../../product-bulk.cjs") as {
  createProductBulkRouter: (dependencies: ProductBulkDependencies) => ReturnType<typeof Router>;
};

const router = createProductBulkRouter({
  Router,
  pool,
  logAudit,
  makeBarcode,
  resolveWriteBranchId,
  detectProductCategorySuggestion: async () => null,
});

export default router;
