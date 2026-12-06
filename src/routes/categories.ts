import { Router, type IRouter } from "express";
import { requireRole } from "../lib/permissions";
import { eq, sql } from "drizzle-orm";
import { db, categoriesTable, productsTable } from "@workspace/db";

const router: IRouter = Router();

function categoryPayload(category: typeof categoriesTable.$inferSelect, productCount = 0) {
  return { id: category.id, name: category.name, description: category.description, created_at: category.createdAt, product_count: productCount };
}

router.get("/categories", async (_req, res): Promise<void> => {
  const [cats, counts] = await Promise.all([
    db.select().from(categoriesTable).orderBy(categoriesTable.name),
    db.select({ categoryId: productsTable.categoryId, count: sql<number>`count(*)::int` }).from(productsTable).groupBy(productsTable.categoryId),
  ]);
  const countById = new Map(counts.filter((row) => row.categoryId != null).map((row) => [Number(row.categoryId), Number(row.count)]));
  res.json(cats.map((category) => categoryPayload(category, countById.get(category.id) ?? 0)));
});

router.post("/categories", requireRole("administrator", "manager", "storekeeper"), async (req, res): Promise<void> => {
  const name = String(req.body?.name ?? "").trim();
  const description = req.body?.description == null ? null : String(req.body.description).trim();
  if (!name) { res.status(400).json({ error: "Category name is required" }); return; }
  const [cat] = await db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${name.toLowerCase()}))`);
    const [existing] = await tx.select().from(categoriesTable).where(sql`lower(${categoriesTable.name}) = lower(${name})`).limit(1);
    if (existing) throw Object.assign(new Error("A category with this name already exists"), { statusCode: 409 });
    return tx.insert(categoriesTable).values({ name, description }).returning();
  }).catch((error) => {
    if ((error as { statusCode?: number }).statusCode === 409) { res.status(409).json({ error: (error as Error).message }); return []; }
    throw error;
  });
  if (!cat) return;
  res.status(201).json(categoryPayload(cat));
});

router.get("/categories/:id", async (req, res): Promise<void> => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) { res.status(400).json({ error: "Invalid category ID" }); return; }
  const [cat] = await db.select().from(categoriesTable).where(eq(categoriesTable.id, id));
  if (!cat) { res.status(404).json({ error: "Category not found" }); return; }
  const [count] = await db.select({ count: sql<number>`count(*)::int` }).from(productsTable).where(eq(productsTable.categoryId, id));
  res.json(categoryPayload(cat, Number(count?.count ?? 0)));
});

router.patch("/categories/:id", requireRole("administrator", "manager", "storekeeper"), async (req, res): Promise<void> => {
  const id = Number(req.params.id);
  const name = req.body?.name === undefined ? undefined : String(req.body.name).trim();
  const description = req.body?.description === undefined ? undefined : (req.body.description == null ? null : String(req.body.description).trim());
  if (!Number.isInteger(id) || id <= 0) { res.status(400).json({ error: "Invalid category ID" }); return; }
  if (name !== undefined && !name) { res.status(400).json({ error: "Category name is required" }); return; }
  const [cat] = await db.transaction(async (tx) => {
    if (name !== undefined) {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${name.toLowerCase()}))`);
      const [existing] = await tx.select().from(categoriesTable).where(sql`lower(${categoriesTable.name}) = lower(${name}) AND ${categoriesTable.id} <> ${id}`).limit(1);
      if (existing) throw Object.assign(new Error("A category with this name already exists"), { statusCode: 409 });
    }
    const update: { name?: string; description?: string | null } = {};
    if (name !== undefined) update.name = name;
    if (description !== undefined) update.description = description;
    if (!Object.keys(update).length) return tx.select().from(categoriesTable).where(eq(categoriesTable.id, id));
    return tx.update(categoriesTable).set(update).where(eq(categoriesTable.id, id)).returning();
  }).catch((error) => {
    if ((error as { statusCode?: number }).statusCode === 409) { res.status(409).json({ error: error.message }); return []; }
    throw error;
  });
  if (!cat) { if (!res.headersSent) res.status(404).json({ error: "Category not found" }); return; }
  res.json(categoryPayload(cat));
});

router.post("/categories/:id/merge", requireRole("administrator", "manager", "storekeeper"), async (req, res): Promise<void> => {
  const sourceId = Number(req.params.id);
  const targetId = req.body?.target_category_id == null ? null : Number(req.body.target_category_id);
  const targetName = String(req.body?.target_name ?? "").trim();
  if (!Number.isInteger(sourceId) || sourceId <= 0 || (!targetName && (!Number.isInteger(targetId) || Number(targetId) <= 0))) {
    res.status(400).json({ error: "A valid target category ID or name is required" }); return;
  }
  const result = await db.transaction(async (tx) => {
    const [source] = await tx.select().from(categoriesTable).where(eq(categoriesTable.id, sourceId)).for("update");
    if (!source) throw Object.assign(new Error("Source category not found"), { statusCode: 404 });
    let target: typeof categoriesTable.$inferSelect | undefined;
    if (targetId != null) {
      [target] = await tx.select().from(categoriesTable).where(eq(categoriesTable.id, targetId)).for("update");
    } else {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${targetName.toLowerCase()}))`);
      [target] = await tx.select().from(categoriesTable).where(sql`lower(${categoriesTable.name}) = lower(${targetName})`).limit(1);
      if (!target) [target] = await tx.insert(categoriesTable).values({ name: targetName }).returning();
    }
    if (!target) throw Object.assign(new Error("Target category not found"), { statusCode: 404 });
    if (target.id === source.id) throw Object.assign(new Error("Choose a different target category"), { statusCode: 400 });
    const moved = await tx.update(productsTable).set({ categoryId: target.id }).where(eq(productsTable.categoryId, source.id)).returning({ id: productsTable.id });
    await tx.delete(categoriesTable).where(eq(categoriesTable.id, source.id));
    return { source: source.name, target: target.name, products_moved: moved.length };
  }).catch((error) => {
    const status = (error as { statusCode?: number }).statusCode;
    if (status) { res.status(status).json({ error: (error as Error).message }); return null; }
    throw error;
  });
  if (result) res.json(result);
});

router.delete("/categories/:id", requireRole("administrator", "manager", "storekeeper"), async (req, res): Promise<void> => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) { res.status(400).json({ error: "Invalid category ID" }); return; }
  await db.transaction(async (tx) => {
    await tx.update(productsTable).set({ categoryId: null }).where(eq(productsTable.categoryId, id));
    await tx.delete(categoriesTable).where(eq(categoriesTable.id, id));
  });
  res.sendStatus(204);
});

export default router;
