import { Router, type IRouter } from "express";
import { pool } from "@workspace/db";

const router: IRouter = Router();

router.get("/healthz", async (_req, res): Promise<void> => {
  try {
    await pool.query("SELECT 1");
    res.status(200).json({ status: "ok", ok: true, db_ok: true });
  } catch (error) {
    res.status(503).json({
      status: "error",
      ok: false,
      db_ok: false,
      db_message: error instanceof Error ? error.message : "Database health check failed",
    });
  }
});

export default router;
