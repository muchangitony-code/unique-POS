import { Router, type IRouter } from "express";
import { requireRole } from "../lib/permissions";
import { eq, sql, and, ilike, inArray } from "drizzle-orm";
import { db, productsTable, categoriesTable, brandsTable, suppliersTable, productStockTable, stockMovementsTable } from "@workspace/db";
import { logAudit } from "../lib/audit";
import { logger } from "../lib/logger";
import { getBranchScope, resolveWriteBranchId } from "../lib/branch-scope";
import { loadStockMap, getBranchStockRow } from "../lib/stock";

const router: IRouter = Router();

function formatProduct(p: typeof productsTable.$inferSelect, catName?: string | null, brandName?: string | null, supplierName?: string | null, stock?: { current: number; min: number }) {
  return {
    id: p.id, product_code: p.productCode, barcode: p.barcode, product_name: p.productName,
    description: p.description, category_id: p.categoryId, category_name: catName ?? null,
    brand_id: p.brandId, brand_name: brandName ?? null, supplier_id: p.supplierId,
    supplier_name: supplierName ?? null, cost_price: Number(p.costPrice), selling_price: Number(p.sellingPrice),
    vat_rate: Number(p.vatRate), current_stock: stock ? stock.current : p.currentStock,
    min_stock: stock ? stock.min : p.minStock, image_url: p.imageUrl, unit: p.unit, created_at: p.createdAt,
  };
}

function stockFor(map: Map<number, { cur: number; min: number | null }>, p: typeof productsTable.$inferSelect): { current: number; min: number } {
  const v = map.get(p.id);
  return { current: v?.cur ?? 0, min: v && v.min != null ? v.min : p.minStock };
}

function categoryPrefix(category: string | null | undefined): string {
  const compact = String(category || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  return (compact.slice(0, 4) || "PROD");
}

async function generateProductCode(categoryName: string | null | undefined): Promise<string> {
  const result = await db.execute(sql`SELECT nextval('public.inventory_product_identifier_seq')::BIGINT AS sequence`);
  const row = result.rows[0] as { sequence: number | string } | undefined;
  if (!row) throw new Error("Product-code sequence returned no value");
  const sequence = Number(row.sequence);
  if (!Number.isSafeInteger(sequence) || sequence <= 0) throw new Error("Product-code sequence returned an invalid value");
  return `${categoryPrefix(categoryName)}-${String(sequence).padStart(6, "0")}`;
}

router.get("/products", requireRole("administrator", "manager", "storekeeper", "sales_cashier"), async (req, res): Promise<void> => {
  const { search, category_id, brand_id, low_stock, page = "1", limit = "50" } = req.query as Record<string, string>;
  const p = Math.max(1, parseInt(page, 10));
  const l = Math.min(200, parseInt(limit, 10));
  const conditions = [];
  if (search) conditions.push(ilike(productsTable.productName, `%${search}%`));
  if (category_id) conditions.push(eq(productsTable.categoryId, parseInt(category_id, 10)));
  if (brand_id) conditions.push(eq(productsTable.brandId, parseInt(brand_id, 10)));
  const where = conditions.length ? and(...conditions) : undefined;
  const allProducts = await db.select().from(productsTable).where(where).orderBy(productsTable.productName);
  const scope = getBranchScope(req);
  const stockMap = await loadStockMap({ branchId: scope.branchId, all: scope.mode === "all" });
  const [categories, brands, suppliers] = await Promise.all([
    db.select().from(categoriesTable), db.select().from(brandsTable), db.select().from(suppliersTable),
  ]);
  const catMap = Object.fromEntries(categories.map((c) => [c.id, c.name]));
  const brandMap = Object.fromEntries(brands.map((b) => [b.id, b.name]));
  const supplierMap = Object.fromEntries(suppliers.map((s) => [s.id, s.name]));
  let formatted = allProducts.map((prod) => formatProduct(prod, prod.categoryId ? catMap[prod.categoryId] : null, prod.brandId ? brandMap[prod.brandId] : null, prod.supplierId ? supplierMap[prod.supplierId] : null, stockFor(stockMap, prod)));
  if (low_stock === "true") formatted = formatted.filter((r) => r.current_stock <= r.min_stock);
  const total = formatted.length;
  const offset = (p - 1) * l;
  res.json({ data: formatted.slice(offset, offset + l), total, page: p, limit: l });
});

router.post("/products", requireRole("administrator", "manager", "storekeeper"), async (req, res): Promise<void> => {
  try {
  const { product_code, barcode, product_name, description, category_id, category_name, category, brand_id, supplier_id, cost_price, selling_price, vat_rate, current_stock, min_stock, image_url, unit } = req.body;
  if (!String(product_name ?? "").trim()) { res.status(400).json({ error: "Product name is required" }); return; }
  const requestedCategoryName = String(category_name ?? category ?? "").trim();
  const openingStock = Number(current_stock ?? 0);
  const minimumStock = Number(min_stock ?? 0);
  const costPrice = Number(cost_price ?? 0);
  const sellingPrice = Number(selling_price ?? 0);
  const vatRate = Number(vat_rate ?? 16);
  if (![openingStock, minimumStock, costPrice, sellingPrice, vatRate].every(Number.isFinite) || openingStock < 0 || minimumStock < 0 || costPrice < 0 || sellingPrice < 0 || vatRate < 0) {
    res.status(400).json({ error: "Stock, prices and tax rate must be valid non-negative numbers" }); return;
  }
  const [selectedCategory] = category_id ? await db.select({ id: categoriesTable.id, name: categoriesTable.name }).from(categoriesTable).where(eq(categoriesTable.id, Number(category_id))) : [];
  if (category_id && !selectedCategory) { res.status(400).json({ error: "Invalid category reference" }); return; }
  const requestedCode = typeof product_code === "string" ? product_code.trim() : "";
  const finalProductCode = (!requestedCode || requestedCode.toUpperCase() === "AUTO") ? await generateProductCode(selectedCategory?.name || requestedCategoryName) : requestedCode;
  const branchId = await resolveWriteBranchId(req);
  let resolvedCategoryName = selectedCategory?.name || requestedCategoryName || null;
  const p = await db.transaction(async (tx) => {
    let resolvedCategoryId = selectedCategory?.id ?? null;
    if (!resolvedCategoryId && requestedCategoryName) {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${requestedCategoryName.toLowerCase()}))`);
      const [existingCategory] = await tx.select().from(categoriesTable).where(sql`lower(${categoriesTable.name}) = lower(${requestedCategoryName})`).limit(1);
      if (existingCategory) {
        resolvedCategoryId = existingCategory.id;
        resolvedCategoryName = existingCategory.name;
      } else {
        const [createdCategory] = await tx.insert(categoriesTable).values({ name: requestedCategoryName }).returning();
        resolvedCategoryId = createdCategory.id;
        resolvedCategoryName = createdCategory.name;
      }
    }
    const [created] = await tx.insert(productsTable).values({
      productCode: finalProductCode, barcode: barcode || null, productName: String(product_name).trim(), description,
      categoryId: resolvedCategoryId, brandId: brand_id ? Number(brand_id) : null, supplierId: supplier_id ? Number(supplier_id) : null,
      costPrice: String(costPrice), sellingPrice: String(sellingPrice),
      vatRate: String(vatRate), currentStock: openingStock, minStock: minimumStock,
      imageUrl: image_url || null, unit: unit || "pcs",
    }).returning();
    await tx.insert(productStockTable).values({ branchId, productId: created.id, currentStock: openingStock, minStock: minimumStock });
    if (openingStock > 0) {
      await tx.insert(stockMovementsTable).values({
        branchId, productId: created.id, type: "opening", quantity: openingStock,
        quantityBefore: 0, quantityAfter: openingStock, reference: `OPEN-${created.productCode}`, notes: "Opening stock",
      });
    }
    return created;
  });
  await logAudit(req, { action: "product.created", entityType: "product", entityId: p.id, description: `Created product "${p.productName}" (${p.productCode})`, metadata: { branch_id: branchId, opening_stock: openingStock } });
  res.status(201).json(formatProduct(p, resolvedCategoryName, undefined, undefined, { current: openingStock, min: minimumStock }));
  } catch (error) {
    let databaseCode: string | undefined;
    let cause: unknown = error;
    for (let depth = 0; depth < 4 && cause; depth += 1) {
      const current = cause as { code?: unknown; cause?: unknown; originalError?: unknown };
      if (typeof current.code === "string") { databaseCode = current.code; break; }
      cause = current.cause ?? current.originalError;
    }
    logger.error({ err: error, databaseCode }, "Product creation failed");
    if (databaseCode === "23505") {
      res.status(409).json({ error: "Product code or barcode already exists" });
      return;
    }
    if (databaseCode === "23503") {
      res.status(400).json({ error: "Invalid category, brand or supplier reference" });
      return;
    }
    res.status(500).json({ error: "Unable to create product" });
  }
});

export function makeBarcode(productCode: string, productId: number): string {
  const prefix = productCode.replace(/[^A-Z0-9]/gi, '').toUpperCase().slice(0, 4).padEnd(4, 'X');
  const suffix = String(productId).padStart(8, '0');
  return `${prefix}${suffix}`;
}

router.patch("/products/generate-barcodes", requireRole("administrator", "manager", "storekeeper"), async (req, res): Promise<void> => {
  const { product_ids } = req.body as { product_ids?: unknown };
  if (!Array.isArray(product_ids)) { res.status(400).json({ error: "product_ids is required and must be a non-empty array of positive integers" }); return; }
  const parsed = (product_ids as unknown[]).map((id) => { const n = Number(id); return Number.isInteger(n) && n > 0 ? n : NaN; });
  if (parsed.some(isNaN)) { res.status(400).json({ error: "product_ids must be an array of positive integers" }); return; }
  if (parsed.length === 0) { res.json({ updated: 0, message: "No products selected." }); return; }
  const filterIds = [...new Set(parsed)];
  const noBarcode = sql`${productsTable.barcode} IS NULL OR ${productsTable.barcode} = ''`;
  const where = and(noBarcode, sql`${productsTable.id} = ANY(ARRAY[${sql.join(filterIds.map((id) => sql`${id}`), sql`, `)}]::int[])`);
  const untagged = await db.select({ id: productsTable.id, productCode: productsTable.productCode, productName: productsTable.productName }).from(productsTable).where(where);
  if (untagged.length === 0) { res.json({ updated: 0, message: "All selected products already have barcodes." }); return; }
  const updatedIds: number[] = [];
  for (const p of untagged) {
    const barcode = makeBarcode(p.productCode, p.id);
    const rows = await db.update(productsTable).set({ barcode }).where(and(eq(productsTable.id, p.id), sql`${productsTable.barcode} IS NULL OR ${productsTable.barcode} = ''`)).returning({ id: productsTable.id });
    if (rows.length > 0) updatedIds.push(p.id);
  }
  if (updatedIds.length === 0) { res.json({ updated: 0, message: "All selected products already have barcodes." }); return; }
  await logAudit(req, { action: "product.barcodes_generated", entityType: "product", entityId: 0, description: `Bulk-generated barcodes for ${updatedIds.length} selected product(s)`, metadata: { count: updatedIds.length, productIds: updatedIds } });
  const updatedIdSet = new Set(updatedIds);
  const updatedProducts = untagged.filter((p) => updatedIdSet.has(p.id)).map((p) => ({ id: p.id, product_code: p.productCode, product_name: p.productName, barcode: makeBarcode(p.productCode, p.id) }));
  res.json({ updated: updatedIds.length, message: `Generated barcodes for ${updatedIds.length} product(s).`, products: updatedProducts });
});

router.get("/products/barcode/:barcode", requireRole("administrator", "manager", "storekeeper", "sales_cashier"), async (req, res): Promise<void> => {
  const barcode = Array.isArray(req.params.barcode) ? req.params.barcode[0] : req.params.barcode;
  const [p] = await db.select().from(productsTable).where(eq(productsTable.barcode, barcode));
  if (!p) { res.status(404).json({ error: "Product not found" }); return; }
  const scope = getBranchScope(req);
  const map = await loadStockMap({ branchId: scope.branchId, all: scope.mode === "all" });
  res.json(formatProduct(p, undefined, undefined, undefined, stockFor(map, p)));
});

async function productExportRows(req: Parameters<typeof getBranchScope>[0]) {
  const products = await db.select().from(productsTable).orderBy(productsTable.productName);
  const scope = getBranchScope(req);
  const stockMap = await loadStockMap({ branchId: scope.branchId, all: scope.mode === "all" });
  return products.map((product) => {
    const stock = stockFor(stockMap, product);
    return {
      product_code: product.productCode || "",
      barcode: product.barcode || "",
      product_name: product.productName,
      description: product.description || "",
      cost_price: Number(product.costPrice),
      selling_price: Number(product.sellingPrice),
      vat_rate: Number(product.vatRate),
      current_stock: stock.current,
      min_stock: stock.min,
      unit: product.unit || "",
    };
  });
}

router.get("/products/export.xlsx", async (req, res): Promise<void> => {
  const rows = await productExportRows(req);
  const ExcelJS = require("exceljs");
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("Products");
  sheet.columns = [
    { header: "Product Code", key: "product_code", width: 20 },
    { header: "Barcode", key: "barcode", width: 20 },
    { header: "Product Name", key: "product_name", width: 36 },
    { header: "Description", key: "description", width: 40 },
    { header: "Cost Price", key: "cost_price", width: 14 },
    { header: "Selling Price", key: "selling_price", width: 14 },
    { header: "VAT Rate", key: "vat_rate", width: 12 },
    { header: "Current Stock", key: "current_stock", width: 14 },
    { header: "Minimum Stock", key: "min_stock", width: 14 },
    { header: "Unit", key: "unit", width: 12 },
  ];
  rows.forEach((row) => sheet.addRow(row));
  const buffer = await workbook.xlsx.writeBuffer();
  res.status(200).type("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
    .set("Content-Disposition", 'attachment; filename="products.xlsx"').send(Buffer.from(buffer));
});

router.get("/products/export.pdf", async (req, res): Promise<void> => {
  const rows = await productExportRows(req);
  const PDFDocument = require("pdfkit");
  const pdf = new PDFDocument({ size: "A4", margin: 36 });
  const chunks: Buffer[] = [];
  const finished = new Promise<Buffer>((resolve, reject) => {
    pdf.on("data", (chunk: Buffer) => chunks.push(chunk));
    pdf.on("end", () => resolve(Buffer.concat(chunks)));
    pdf.on("error", reject);
  });
  pdf.fontSize(18).text("Product Catalogue", { align: "center" });
  pdf.moveDown();
  pdf.fontSize(9);
  for (const row of rows) {
    pdf.text(row.product_code + " | " + row.product_name + " | Stock: " + row.current_stock
      + " | Selling: KES " + row.selling_price);
    if (pdf.y > 740) pdf.addPage();
  }
  pdf.end();
  const buffer = await finished;
  res.status(200).type("application/pdf")
    .set("Content-Disposition", 'attachment; filename="products.pdf"').send(buffer);
});

router.get("/products/barcode-labels.pdf", async (req, res): Promise<void> => {
  const ids = String(req.query.ids || "").split(",").map((value) => Number(value.trim()))
    .filter((value) => Number.isInteger(value) && value > 0);
  if (!ids.length) { res.status(400).json({ error: "Provide one or more product ids" }); return; }
  const products = await db.select().from(productsTable).where(inArray(productsTable.id, ids));
  if (products.length !== ids.length) { res.status(404).json({ error: "One or more products were not found" }); return; }
  const bwipjs = require("bwip-js");
  const PDFDocument = require("pdfkit");
  const pdf = new PDFDocument({ size: "A4", margin: 30 });
  const chunks: Buffer[] = [];
  const finished = new Promise<Buffer>((resolve, reject) => {
    pdf.on("data", (chunk: Buffer) => chunks.push(chunk));
    pdf.on("end", () => resolve(Buffer.concat(chunks)));
    pdf.on("error", reject);
  });
  for (const product of products) {
    const value = String(product.barcode || product.productCode || "");
    if (!value) continue;
    const image = await bwipjs.toBuffer({ bcid: "code128", text: value, scale: 2, height: 12, includetext: true });
    pdf.image(image, { fit: [220, 80], align: "center" });
    pdf.fontSize(10).text(product.productName, { align: "center" });
    pdf.moveDown(1.5);
  }
  pdf.end();
  const buffer = await finished;
  res.status(200).type("application/pdf")
    .set("Content-Disposition", 'attachment; filename="product-barcode-labels.pdf"').send(buffer);
});

router.get("/products/:id", requireRole("administrator", "manager", "storekeeper", "sales_cashier"), async (req, res): Promise<void> => {
  const id = parseInt(Array.isArray(req.params.id) ? req.params.id[0] : req.params.id, 10);
  const [p] = await db.select().from(productsTable).where(eq(productsTable.id, id));
  if (!p) { res.status(404).json({ error: "Product not found" }); return; }
  const scope = getBranchScope(req);
  const map = await loadStockMap({ branchId: scope.branchId, all: scope.mode === "all" });
  res.json(formatProduct(p, undefined, undefined, undefined, stockFor(map, p)));
});

router.patch("/products/:id", requireRole("administrator", "manager", "storekeeper"), async (req, res): Promise<void> => {
  const id = parseInt(Array.isArray(req.params.id) ? req.params.id[0] : req.params.id, 10);
  const { product_code, barcode, product_name, description, category_id, category_name, brand_id, supplier_id, cost_price, selling_price, vat_rate, current_stock, min_stock, image_url, unit, adjustment_reason } = req.body;
  const [before] = await db.select().from(productsTable).where(eq(productsTable.id, id));
  if (!before) { res.status(404).json({ error: "Product not found" }); return; }

  const updateData: Record<string, unknown> = {};
  // Product identifiers are generated by the server and immutable after creation.
  // Ignore any product_code supplied by clients during edits.
  if (barcode !== undefined) updateData.barcode = barcode || null;
  if (product_name !== undefined) updateData.productName = String(product_name).trim();
  if (description !== undefined) updateData.description = description;
  if (category_id !== undefined) updateData.categoryId = category_id === "" || category_id == null ? null : Number(category_id);
  if (brand_id !== undefined) updateData.brandId = brand_id === "" || brand_id == null ? null : Number(brand_id);
  if (supplier_id !== undefined) updateData.supplierId = supplier_id === "" || supplier_id == null ? null : Number(supplier_id);
  if (cost_price !== undefined) updateData.costPrice = String(cost_price);
  if (selling_price !== undefined) updateData.sellingPrice = String(selling_price);
  if (vat_rate !== undefined) updateData.vatRate = String(vat_rate);
  if (image_url !== undefined) updateData.imageUrl = image_url || null;
  if (unit !== undefined) updateData.unit = unit || "pcs";

  const targetStock = current_stock === undefined ? undefined : Number(current_stock);
  const minimumStock = min_stock === undefined ? undefined : Number(min_stock);
  if (targetStock !== undefined && (!Number.isFinite(targetStock) || targetStock < 0)) { res.status(400).json({ error: "Stock quantity must be a non-negative number" }); return; }
  if (minimumStock !== undefined && (!Number.isFinite(minimumStock) || minimumStock < 0)) { res.status(400).json({ error: "Minimum stock must be a non-negative number" }); return; }

  const stockChangeRequested = targetStock !== undefined || minimumStock !== undefined;
  const scope = getBranchScope(req);
  if (stockChangeRequested && scope.isSuper && scope.mode === "all") { res.status(400).json({ error: "Select a single branch before changing stock." }); return; }
  const branchId = stockChangeRequested ? await resolveWriteBranchId(req) : null;
  const reason = String(adjustment_reason ?? "").trim();
  const result = await db.transaction(async (tx) => {
    if (category_name !== undefined && category_id === undefined) {
      const requestedName = String(category_name ?? "").trim();
      if (!requestedName) {
        updateData.categoryId = null;
      } else {
        await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${requestedName.toLowerCase()}))`);
        const [existingCategory] = await tx.select().from(categoriesTable).where(sql`lower(${categoriesTable.name}) = lower(${requestedName})`).limit(1);
        if (existingCategory) updateData.categoryId = existingCategory.id;
        else {
          const [createdCategory] = await tx.insert(categoriesTable).values({ name: requestedName }).returning();
          updateData.categoryId = createdCategory.id;
        }
      }
    }
    const [p] = Object.keys(updateData).length
      ? await tx.update(productsTable).set(updateData).where(eq(productsTable.id, id)).returning()
      : [before];
    let stock: { current: number; min: number } | undefined;
    if (branchId != null) {
      await tx.insert(productStockTable).values({ branchId, productId: id, currentStock: 0, minStock: 0 }).onConflictDoNothing();
      const [row] = await tx.select().from(productStockTable)
        .where(and(eq(productStockTable.branchId, branchId), eq(productStockTable.productId, id))).for("update");
      const previous = Number(row?.currentStock ?? 0);
      const next = targetStock === undefined ? previous : targetStock;
      const nextMin = minimumStock === undefined ? Number(row?.minStock ?? 0) : minimumStock;
      const delta = next - previous;
      if (delta !== 0 && !reason) throw new Error("A reason is required when correcting stock");
      await tx.update(productStockTable).set({ currentStock: next, minStock: nextMin })
        .where(and(eq(productStockTable.branchId, branchId), eq(productStockTable.productId, id)));
      if (delta !== 0) {
        await tx.insert(stockMovementsTable).values({
          branchId, productId: id, type: "adjustment", quantity: delta,
          quantityBefore: previous, quantityAfter: next, reference: `EDIT-${id}-${Date.now()}`, notes: reason,
        });
      }
      stock = { current: next, min: nextMin };
    }
    return { product: p, stock };
  });
  // Profile edits in All Branches mode must not resolve an arbitrary write
  // branch. Return the aggregate stock view for that scope instead.
  const responseScope = getBranchScope(req);
  const responseStockMap = result.stock
    ? null
    : await loadStockMap({ branchId: responseScope.branchId, all: responseScope.mode === "all" });
  const stock = result.stock ?? stockFor(responseStockMap!, result.product);
  const [updatedCategory] = result.product.categoryId
    ? await db.select({ name: categoriesTable.name }).from(categoriesTable).where(eq(categoriesTable.id, result.product.categoryId))
    : [];
  const afterSnap = formatProduct(result.product, updatedCategory?.name, undefined, undefined, stock);
  const beforeSnap = formatProduct(before);
  await logAudit(req, {
    action: "product.updated", entityType: "product", entityId: result.product.id,
    description: `Updated product "${result.product.productName}" (${result.product.productCode})`,
    metadata: { before: beforeSnap, after: afterSnap, stock_adjustment_reason: reason || null },
  });
  res.json(afterSnap);
});

router.delete("/products/:id", requireRole("administrator", "manager", "storekeeper"), async (req, res): Promise<void> => {
  const id = parseInt(Array.isArray(req.params.id) ? req.params.id[0] : req.params.id, 10);
  const [p] = await db.select().from(productsTable).where(eq(productsTable.id, id));
  await db.delete(productsTable).where(eq(productsTable.id, id));
  await logAudit(req, { action: "product.deleted", entityType: "product", entityId: id, description: `Deleted product "${p?.productName ?? id}"` });
  res.sendStatus(204);
});

export default router;
