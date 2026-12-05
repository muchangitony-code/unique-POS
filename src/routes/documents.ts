import { Router, type IRouter } from "express";
import { and, eq, inArray } from "drizzle-orm";
import {
  db,
  salesTable, saleItemsTable,
  quotationsTable, quotationItemsTable,
  invoicesTable, invoiceItemsTable,
  customersTable, productsTable, branchesTable, businessSettingsTable,
} from "@workspace/db";
import { isBranchInScope } from "../lib/branch-scope";

type DocumentKind = "receipt" | "invoice" | "quotation";
type DocumentPayload = {
  number: string;
  date: string;
  dueDate?: string;
  validUntil?: string;
  currency: string;
  customer: { name: string; address?: string; phone?: string; email?: string; taxId?: string };
  items: Array<{ description: string; qty: number; unitPrice: string | number; taxRate: number; discount: string | number }>;
  notes?: string;
  terms?: string;
  warranty?: string;
  servedBy?: string;
  paymentMethod?: string;
  status?: string;
  paymentDetails?: Record<string, string>;
};

const router: IRouter = Router();
const { renderPdfBuffer } = require("../../server/pdf/index.cjs") as {
  renderPdfBuffer: (payload: { type: "invoice" | "quotation"; doc: DocumentPayload; company: Record<string, unknown> }, paper?: string) => Promise<Buffer>;
};
const { renderReceiptDocument } = require("../../server/pdf/receipt.cjs") as {
  renderReceiptDocument: (options: { doc: DocumentPayload; company: Record<string, unknown>; paper?: string }) => Promise<Buffer>;
};

function dateOnly(value: Date | string | null | undefined): string {
  if (!value) return new Date().toISOString().slice(0, 10);
  const parsed = value instanceof Date ? value : new Date(value);
  return Number.isNaN(parsed.getTime()) ? new Date().toISOString().slice(0, 10) : parsed.toISOString().slice(0, 10);
}

function escapeHtml(value: unknown): string {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[char] as string);
}

async function customerDetails(customerId: number | null | undefined) {
  if (!customerId) return { name: "Walk-in Customer" };
  const [customer] = await db.select().from(customersTable).where(eq(customersTable.id, customerId));
  return customer
    ? { name: customer.name, address: customer.address || "", phone: customer.phone || "", email: customer.email || "", taxId: customer.taxNumber || "" }
    : { name: "Customer" };
}

async function companyDetails(branchId: number) {
  const [settings] = await db.select().from(businessSettingsTable).limit(1);
  const [branch] = await db.select().from(branchesTable).where(eq(branchesTable.id, branchId));
  return {
    name: settings?.businessName || "Unique Solar & General Supplies Limited",
    address: branch?.address || settings?.businessAddress || "",
    phone: branch?.phone || settings?.businessPhone || "",
    email: branch?.email || settings?.businessEmail || "",
    taxId: branch?.kraPin || settings?.taxNumber || settings?.vatNumber || "",
    website: settings?.website || "",
    tagline: settings?.tagline || "",
    logoUrl: branch?.logoUrl || settings?.logoUrl || "",
    stampUrl: settings?.stampUrl || "",
    signatureUrl: settings?.signatureUrl || "",
    documentFooter: settings?.documentFooter || "",
    warrantyText: settings?.warrantyText || "",
    returnPolicy: settings?.returnPolicy || "",
    invoicePaymentTerms: settings?.invoicePaymentTerms || "",
    paymentDetails: {
      paybill: settings?.mpesaPaybill || "",
      till: settings?.mpesaTill || settings?.mpesaBuyGoods || "",
      account: settings?.mpesaPaybillAccount || "",
      bank: [settings?.bankName, settings?.bankBranch, settings?.bankAccountName, settings?.bankAccountNumber].filter(Boolean).join(" "),
    },
  };
}

async function itemRows(items: Array<{ productId: number; description?: string | null; quantity: number; unitPrice: string | number; vatRate: string | number; discount: string | number }>) {
  const productIds = [...new Set(items.map((item) => item.productId))];
  const products = productIds.length
    ? await db.select({ id: productsTable.id, name: productsTable.productName }).from(productsTable).where(inArray(productsTable.id, productIds))
    : [];
  const names = new Map(products.map((product) => [product.id, product.name]));
  return items.map((item) => ({
    description: item.description || names.get(item.productId) || "Item",
    qty: Number(item.quantity),
    unitPrice: String(item.unitPrice),
    taxRate: Number(item.vatRate || 0),
    discount: String(item.discount || 0),
  }));
}

async function loadDocument(kind: DocumentKind, id: number) {
  if (kind === "receipt") {
    const [sale] = await db.select().from(salesTable).where(eq(salesTable.id, id));
    if (!sale || !isBranchInScope({ user: { role: "super_admin" } } as never, sale.branchId)) return null;
    const items = await db.select().from(saleItemsTable).where(eq(saleItemsTable.saleId, id));
    const doc: DocumentPayload = {
      number: sale.receiptNumber,
      date: dateOnly(sale.createdAt),
      currency: "KES",
      customer: await customerDetails(sale.customerId),
      items: await itemRows(items),
      notes: "",
      servedBy: sale.cashierName || "",
      paymentMethod: sale.paymentMethod,
      status: sale.status,
    };
    return { doc, company: await companyDetails(sale.branchId), branchId: sale.branchId };
  }
  if (kind === "quotation") {
    const [quotation] = await db.select().from(quotationsTable).where(eq(quotationsTable.id, id));
    if (!quotation) return null;
    const items = await db.select().from(quotationItemsTable).where(eq(quotationItemsTable.quotationId, id));
    const doc: DocumentPayload = {
      number: quotation.quotationNumber,
      date: dateOnly(quotation.createdAt),
      validUntil: quotation.validUntil || "",
      currency: "KES",
      customer: await customerDetails(quotation.customerId),
      items: await itemRows(items),
      notes: quotation.notes || "",
      terms: quotation.paymentTerms || "",
      warranty: quotation.warranty || "",
    };
    return { doc, company: await companyDetails(quotation.branchId), branchId: quotation.branchId };
  }
  const [invoice] = await db.select().from(invoicesTable).where(eq(invoicesTable.id, id));
  if (!invoice) return null;
  const items = await db.select().from(invoiceItemsTable).where(eq(invoiceItemsTable.invoiceId, id));
  const doc: DocumentPayload = {
    number: invoice.invoiceNumber,
    date: dateOnly(invoice.createdAt),
    dueDate: invoice.dueDate || "",
    currency: "KES",
    customer: await customerDetails(invoice.customerId),
    items: await itemRows(items),
    notes: invoice.notes || "",
  };
  return { doc, company: await companyDetails(invoice.branchId), branchId: invoice.branchId };
}

function previewHtml(kind: DocumentKind, doc: DocumentPayload, company: Record<string, unknown>): string {
  const rows = doc.items.map((item) => '<tr><td>' + escapeHtml(item.description) + '</td><td>' + escapeHtml(item.qty) + '</td><td>' + escapeHtml(item.unitPrice) + '</td></tr>').join("");
  return '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>' + escapeHtml(kind) +
    ' ' + escapeHtml(doc.number) + '</title></head><body><main><h1>' + escapeHtml(company.name) +
    '</h1><h2>' + escapeHtml(kind.toUpperCase()) + ' ' + escapeHtml(doc.number) +
    '</h2><p>Customer: ' + escapeHtml(doc.customer.name) + '</p><table><thead><tr><th>Item</th><th>Qty</th><th>Unit price</th></tr></thead><tbody>' +
    rows + '</tbody></table><p>' + escapeHtml(doc.notes || "") + '</p></main></body></html>';
}

router.get("/documents/:type/:id/preview", async (req, res): Promise<void> => {
  const kind = String(req.params.type) as DocumentKind;
  const id = Number(req.params.id);
  if (!["receipt", "invoice", "quotation"].includes(kind) || !Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: "Invalid document type or id" });
    return;
  }
  const loaded = await loadDocument(kind, id);
  if (!loaded || !isBranchInScope(req, loaded.branchId)) {
    res.status(404).json({ error: "Document not found" });
    return;
  }
  const html = previewHtml(kind, loaded.doc, loaded.company);
  res.json({ html });
});

router.get("/documents/:type/:id/pdf", async (req, res): Promise<void> => {
  const kind = String(req.params.type) as DocumentKind;
  const id = Number(req.params.id);
  if (!["receipt", "invoice", "quotation"].includes(kind) || !Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: "Invalid document type or id" });
    return;
  }
  const loaded = await loadDocument(kind, id);
  if (!loaded || !isBranchInScope(req, loaded.branchId)) {
    res.status(404).json({ error: "Document not found" });
    return;
  }
  const paper = String(req.query.paper || (kind === "receipt" ? "80mm" : "a4"));
  const pdf = kind === "receipt"
    ? await renderReceiptDocument({ doc: loaded.doc, company: loaded.company, paper })
    : await renderPdfBuffer({ type: kind, doc: loaded.doc, company: loaded.company }, paper);
  res.status(200).type("application/pdf").set("Content-Disposition", 'inline; filename="' + kind + '-' + id + '.pdf"').send(pdf);
});

export default router;
