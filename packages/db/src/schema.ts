import {
  boolean,
  date,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  serial,
  text,
  timestamp,
  unique,
} from "drizzle-orm/pg-core";

export const userRoleEnum = pgEnum("user_role", [
  "super_admin",
  "business_owner",
  "branch_manager",
  "cashier",
  "storekeeper",
  "accountant",
  "sales_rep",
  "technician"
]);
export const usersTable = pgTable("users", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  role: userRoleEnum("role").notNull().default("cashier"),
  branch: text("branch"),
  branchId: integer("branch_id"),
  phone: text("phone"),
  isActive: boolean("is_active").notNull().default(true),
  // Security: two-factor auth (TOTP) + brute-force lockout tracking.
  totpSecret: text("totp_secret"),
  totpEnabled: boolean("totp_enabled").notNull().default(false),
  failedLoginAttempts: integer("failed_login_attempts").notNull().default(0),
  lockedUntil: timestamp("locked_until", { withTimezone: true }),
  passwordChangedAt: timestamp("password_changed_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
});
export const branchesTable = pgTable("branches", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  code: text("code").notNull().unique(),
  address: text("address"),
  county: text("county"),
  phone: text("phone"),
  phone2: text("phone2"),
  email: text("email"),
  manager: text("manager"),
  kraPin: text("kra_pin"),
  paybillNumber: text("paybill_number"),
  paybillAccount: text("paybill_account"),
  tillNumber: text("till_number"),
  bankName: text("bank_name"),
  bankAccountName: text("bank_account_name"),
  bankAccountNumber: text("bank_account_number"),
  logoUrl: text("logo_url"),
  receiptFooter: text("receipt_footer"),
  invoiceFooter: text("invoice_footer"),
  quotationFooter: text("quotation_footer"),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
});
export const categoriesTable = pgTable("categories", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  description: text("description"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
});
export const brandsTable = pgTable("brands", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  description: text("description"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
});
export const suppliersTable = pgTable("suppliers", {
  id: serial("id").primaryKey(),
  branchId: integer("branch_id").notNull(),
  name: text("name").notNull(),
  contactPerson: text("contact_person"),
  email: text("email"),
  phone: text("phone"),
  address: text("address"),
  city: text("city"),
  taxNumber: text("tax_number"),
  balance: numeric("balance", { precision: 15, scale: 2 }).notNull().default("0"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
});
export const customersTable = pgTable("customers", {
  id: serial("id").primaryKey(),
  branchId: integer("branch_id").notNull(),
  name: text("name").notNull(),
  company: text("company"),
  contactPerson: text("contact_person"),
  email: text("email"),
  phone: text("phone"),
  address: text("address"),
  city: text("city"),
  taxNumber: text("tax_number"),
  creditLimit: numeric("credit_limit", { precision: 15, scale: 2 }).notNull().default("0"),
  balance: numeric("balance", { precision: 15, scale: 2 }).notNull().default("0"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
});
export const productsTable = pgTable("products", {
  id: serial("id").primaryKey(),
  productCode: text("product_code").notNull().unique(),
  barcode: text("barcode"),
  productName: text("product_name").notNull(),
  description: text("description"),
  categoryId: integer("category_id"),
  brandId: integer("brand_id"),
  supplierId: integer("supplier_id"),
  costPrice: numeric("cost_price", { precision: 15, scale: 2 }).notNull().default("0"),
  sellingPrice: numeric("selling_price", { precision: 15, scale: 2 }).notNull().default("0"),
  vatRate: numeric("vat_rate", { precision: 5, scale: 2 }).notNull().default("16"),
  currentStock: integer("current_stock").notNull().default(0),
  minStock: integer("min_stock").notNull().default(0),
  imageUrl: text("image_url"),
  unit: text("unit"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
});
export const movementTypeEnum = pgEnum("movement_type", [
  "receive",
  "adjustment",
  "transfer_in",
  "transfer_out",
  "sale",
  "purchase_return",
  "opening",
  "return"
]);
export const stockMovementsTable = pgTable("stock_movements", {
  id: serial("id").primaryKey(),
  branchId: integer("branch_id").notNull(),
  productId: integer("product_id").notNull(),
  type: movementTypeEnum("type").notNull(),
  quantity: integer("quantity").notNull(),
  quantityBefore: integer("quantity_before").notNull(),
  quantityAfter: integer("quantity_after").notNull(),
  reference: text("reference").notNull(),
  notes: text("notes"),
  createdBy: text("created_by"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
});
export const productStockTable = pgTable("product_stock", {
  id: serial("id").primaryKey(),
  branchId: integer("branch_id").notNull(),
  productId: integer("product_id").notNull(),
  currentStock: integer("current_stock").notNull().default(0),
  minStock: integer("min_stock").notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
}, (t) => ({
  branchProductUnique: unique("product_stock_branch_product_unique").on(t.branchId, t.productId)
}));
export const stockTransfersTable = pgTable("stock_transfers", {
  id: serial("id").primaryKey(),
  transferNumber: text("transfer_number").notNull(),
  sourceBranchId: integer("source_branch_id").notNull(),
  destinationBranchId: integer("destination_branch_id").notNull(),
  productId: integer("product_id").notNull(),
  quantity: integer("quantity").notNull(),
  status: text("status").notNull().default("pending"),
  notes: text("notes"),
  transferDate: timestamp("transfer_date", { withTimezone: true }).notNull().defaultNow(),
  initiatedById: integer("initiated_by_id"),
  initiatedByName: text("initiated_by_name"),
  decidedById: integer("decided_by_id"),
  decidedByName: text("decided_by_name"),
  decidedAt: timestamp("decided_at", { withTimezone: true }),
  decisionNotes: text("decision_notes"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
});
export const purchaseStatusEnum = pgEnum("purchase_status", [
  "draft",
  "ordered",
  "received",
  "partial",
  "cancelled"
]);
export const purchasesTable = pgTable("purchases", {
  id: serial("id").primaryKey(),
  purchaseNumber: text("purchase_number").notNull().unique(),
  branchId: integer("branch_id").notNull(),
  supplierId: integer("supplier_id").notNull(),
  subtotal: numeric("subtotal", { precision: 15, scale: 2 }).notNull().default("0"),
  taxAmount: numeric("tax_amount", { precision: 15, scale: 2 }).notNull().default("0"),
  total: numeric("total", { precision: 15, scale: 2 }).notNull().default("0"),
  status: purchaseStatusEnum("status").notNull().default("draft"),
  notes: text("notes"),
  expectedDate: date("expected_date", { mode: "string" }),
  receivedDate: date("received_date", { mode: "string" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
});
export const purchaseItemsTable = pgTable("purchase_items", {
  id: serial("id").primaryKey(),
  purchaseId: integer("purchase_id").notNull(),
  productId: integer("product_id").notNull(),
  quantity: integer("quantity").notNull(),
  unitCost: numeric("unit_cost", { precision: 15, scale: 2 }).notNull(),
  total: numeric("total", { precision: 15, scale: 2 }).notNull()
});
export const quotationStatusEnum = pgEnum("quotation_status", [
  "draft",
  "sent",
  "accepted",
  "rejected",
  "expired",
  "converted"
]);
export const quotationsTable = pgTable("quotations", {
  id: serial("id").primaryKey(),
  quotationNumber: text("quotation_number").notNull().unique(),
  branchId: integer("branch_id").notNull(),
  customerId: integer("customer_id"),
  subtotal: numeric("subtotal", { precision: 15, scale: 2 }).notNull().default("0"),
  discountAmount: numeric("discount_amount", { precision: 15, scale: 2 }).notNull().default("0"),
  taxAmount: numeric("tax_amount", { precision: 15, scale: 2 }).notNull().default("0"),
  total: numeric("total", { precision: 15, scale: 2 }).notNull().default("0"),
  status: quotationStatusEnum("status").notNull().default("draft"),
  notes: text("notes"),
  deliveryTime: text("delivery_time"),
  warranty: text("warranty"),
  paymentTerms: text("payment_terms"),
  validUntil: date("valid_until", { mode: "string" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
});
export const quotationItemsTable = pgTable("quotation_items", {
  id: serial("id").primaryKey(),
  quotationId: integer("quotation_id").notNull(),
  productId: integer("product_id").notNull(),
  description: text("description"),
  unit: text("unit"),
  quantity: integer("quantity").notNull(),
  unitPrice: numeric("unit_price", { precision: 15, scale: 2 }).notNull(),
  discount: numeric("discount", { precision: 5, scale: 2 }).notNull().default("0"),
  vatRate: numeric("vat_rate", { precision: 5, scale: 2 }).notNull().default("16"),
  total: numeric("total", { precision: 15, scale: 2 }).notNull()
});
export const invoiceStatusEnum = pgEnum("invoice_status", [
  "draft",
  "sent",
  "partial",
  "paid",
  "overdue",
  "cancelled"
]);
export const paymentMethodEnum = pgEnum("payment_method", [
  "cash",
  "mpesa",
  "bank_transfer",
  "card",
  "credit",
  "split"
]);
export const invoicesTable = pgTable("invoices", {
  id: serial("id").primaryKey(),
  invoiceNumber: text("invoice_number").notNull().unique(),
  branchId: integer("branch_id").notNull(),
  customerId: integer("customer_id"),
  subtotal: numeric("subtotal", { precision: 15, scale: 2 }).notNull().default("0"),
  discountAmount: numeric("discount_amount", { precision: 15, scale: 2 }).notNull().default("0"),
  taxAmount: numeric("tax_amount", { precision: 15, scale: 2 }).notNull().default("0"),
  total: numeric("total", { precision: 15, scale: 2 }).notNull().default("0"),
  amountPaid: numeric("amount_paid", { precision: 15, scale: 2 }).notNull().default("0"),
  balanceDue: numeric("balance_due", { precision: 15, scale: 2 }).notNull().default("0"),
  status: invoiceStatusEnum("status").notNull().default("draft"),
  dueDate: date("due_date", { mode: "string" }),
  notes: text("notes"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
});
export const invoiceItemsTable = pgTable("invoice_items", {
  id: serial("id").primaryKey(),
  invoiceId: integer("invoice_id").notNull(),
  productId: integer("product_id").notNull(),
  description: text("description"),
  unit: text("unit"),
  quantity: integer("quantity").notNull(),
  unitPrice: numeric("unit_price", { precision: 15, scale: 2 }).notNull(),
  discount: numeric("discount", { precision: 5, scale: 2 }).notNull().default("0"),
  vatRate: numeric("vat_rate", { precision: 5, scale: 2 }).notNull().default("16"),
  total: numeric("total", { precision: 15, scale: 2 }).notNull()
});
export const invoicePaymentsTable = pgTable("invoice_payments", {
  id: serial("id").primaryKey(),
  invoiceId: integer("invoice_id").notNull(),
  amount: numeric("amount", { precision: 15, scale: 2 }).notNull(),
  method: paymentMethodEnum("method").notNull(),
  reference: text("reference"),
  notes: text("notes"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
});
export const expensePaymentMethodEnum = pgEnum("expense_payment_method", [
  "cash",
  "mpesa",
  "bank_transfer",
  "card"
]);
export const expensesTable = pgTable("expenses", {
  id: serial("id").primaryKey(),
  branchId: integer("branch_id").notNull(),
  description: text("description").notNull(),
  amount: numeric("amount", { precision: 15, scale: 2 }).notNull(),
  category: text("category").notNull(),
  paymentMethod: expensePaymentMethodEnum("payment_method").notNull().default("cash"),
  reference: text("reference"),
  notes: text("notes"),
  date: date("date", { mode: "string" }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
});
export const saleStatusEnum = pgEnum("sale_status", ["completed", "refunded", "void"]);
export const salesTable = pgTable("sales", {
  id: serial("id").primaryKey(),
  receiptNumber: text("receipt_number").notNull().unique(),
  branchId: integer("branch_id").notNull(),
  customerId: integer("customer_id"),
  subtotal: numeric("subtotal", { precision: 15, scale: 2 }).notNull().default("0"),
  discountAmount: numeric("discount_amount", { precision: 15, scale: 2 }).notNull().default("0"),
  taxAmount: numeric("tax_amount", { precision: 15, scale: 2 }).notNull().default("0"),
  total: numeric("total", { precision: 15, scale: 2 }).notNull().default("0"),
  amountPaid: numeric("amount_paid", { precision: 15, scale: 2 }).notNull().default("0"),
  change: numeric("change", { precision: 15, scale: 2 }).notNull().default("0"),
  paymentMethod: text("payment_method").notNull().default("cash"),
  cashierName: text("cashier_name"),
  status: saleStatusEnum("status").notNull().default("completed"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
});
export const saleItemsTable = pgTable("sale_items", {
  id: serial("id").primaryKey(),
  saleId: integer("sale_id").notNull(),
  productId: integer("product_id").notNull(),
  quantity: integer("quantity").notNull(),
  unitPrice: numeric("unit_price", { precision: 15, scale: 2 }).notNull(),
  discount: numeric("discount", { precision: 5, scale: 2 }).notNull().default("0"),
  vatRate: numeric("vat_rate", { precision: 5, scale: 2 }).notNull().default("16"),
  total: numeric("total", { precision: 15, scale: 2 }).notNull()
});
export const partyPaymentsTable = pgTable("party_payments", {
  id: serial("id").primaryKey(),
  partyType: text("party_type").notNull(),
  // 'customer' | 'supplier'
  partyId: integer("party_id").notNull(),
  branchId: integer("branch_id"),
  amount: numeric("amount", { precision: 15, scale: 2 }).notNull(),
  method: text("method").notNull().default("cash"),
  reference: text("reference"),
  notes: text("notes"),
  createdBy: text("created_by"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
});
export const saleReturnsTable = pgTable("sale_returns", {
  id: serial("id").primaryKey(),
  returnNumber: text("return_number").notNull().unique(),
  saleId: integer("sale_id").notNull(),
  branchId: integer("branch_id").notNull(),
  total: numeric("total", { precision: 15, scale: 2 }).notNull().default("0"),
  refundMethod: text("refund_method").notNull().default("cash"),
  reason: text("reason"),
  createdBy: text("created_by"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
});
export const saleReturnItemsTable = pgTable("sale_return_items", {
  id: serial("id").primaryKey(),
  returnId: integer("return_id").notNull(),
  saleItemId: integer("sale_item_id").notNull(),
  productId: integer("product_id").notNull(),
  quantity: integer("quantity").notNull(),
  unitPrice: numeric("unit_price", { precision: 15, scale: 2 }).notNull(),
  total: numeric("total", { precision: 15, scale: 2 }).notNull()
});
export const businessSettingsTable = pgTable("business_settings", {
  id: serial("id").primaryKey(),
  businessName: text("business_name").notNull().default("UniquePOS Business"),
  businessAddress: text("business_address"),
  businessPhone: text("business_phone"),
  businessEmail: text("business_email"),
  taxNumber: text("tax_number"),
  currency: text("currency").notNull().default("KES"),
  currencySymbol: text("currency_symbol").notNull().default("KES"),
  vatRate: numeric("vat_rate", { precision: 5, scale: 2 }).notNull().default("16"),
  logoUrl: text("logo_url"),
  receiptFooter: text("receipt_footer"),
  fiscalYearStart: text("fiscal_year_start").notNull().default("01-01"),
  // Company branding & document settings — surfaced on every branded document.
  // Editable by super administrators only; readable by all so documents render.
  tagline: text("tagline"),
  website: text("website"),
  vatNumber: text("vat_number"),
  businessPhone2: text("business_phone2"),
  primaryColor: text("primary_color"),
  secondaryColor: text("secondary_color"),
  stampUrl: text("stamp_url"),
  signatureUrl: text("signature_url"),
  documentFooter: text("document_footer"),
  warrantyText: text("warranty_text"),
  returnPolicy: text("return_policy"),
  quotationValidityDays: integer("quotation_validity_days"),
  invoicePaymentTerms: text("invoice_payment_terms"),
  country: text("country").notNull().default("Kenya"),
  timezone: text("timezone").notNull().default("Africa/Nairobi"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  // SMTP / notification settings
  smtpHost: text("smtp_host"),
  smtpPort: integer("smtp_port").default(587),
  smtpUser: text("smtp_user"),
  smtpFrom: text("smtp_from"),
  backupAlertEnabled: boolean("backup_alert_enabled").notNull().default(true),
  backupSuccessNotify: boolean("backup_success_notify").notNull().default(false),
  // Security alert rule engine
  securityAlertEnabled: boolean("security_alert_enabled").notNull().default(true),
  alertRules: jsonb("alert_rules"),
  // Payment settings — surfaced on quotations, invoices, receipts & PDF exports.
  // Editable by super administrators only; readable by all so documents render.
  mpesaPaybill: text("mpesa_paybill"),
  mpesaPaybillAccount: text("mpesa_paybill_account"),
  mpesaTill: text("mpesa_till"),
  mpesaBuyGoods: text("mpesa_buy_goods"),
  bankName: text("bank_name"),
  bankBranch: text("bank_branch"),
  bankAccountName: text("bank_account_name"),
  bankAccountNumber: text("bank_account_number"),
  bankSwiftCode: text("bank_swift_code"),
  otherPaymentMethods: text("other_payment_methods"),
  paymentInstructions: text("payment_instructions"),
  // Branding fonts — applied app-wide and on printed documents.
  bodyFont: text("body_font"),
  headingFont: text("heading_font"),
  // Security policy & session settings (org-wide). Editable by super admins.
  sessionTimeoutMinutes: integer("session_timeout_minutes").notNull().default(10080),
  passwordMinLength: integer("password_min_length").notNull().default(8),
  passwordRequireUppercase: boolean("password_require_uppercase").notNull().default(true),
  passwordRequireNumber: boolean("password_require_number").notNull().default(true),
  passwordRequireSymbol: boolean("password_require_symbol").notNull().default(false),
  maxFailedLogins: integer("max_failed_logins").notNull().default(5),
  lockoutMinutes: integer("lockout_minutes").notNull().default(15)
});
export const dataMigrationsTable = pgTable("data_migrations", {
  id: serial("id").primaryKey(),
  name: text("name").notNull().unique(),
  appliedAt: timestamp("applied_at", { withTimezone: true }).notNull().defaultNow()
});
export const auditLogTable = pgTable("audit_log", {
  id: serial("id").primaryKey(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  branchId: integer("branch_id"),
  actorId: integer("actor_id"),
  actorName: text("actor_name"),
  actorRole: text("actor_role"),
  ipAddress: text("ip_address"),
  action: text("action").notNull(),
  // e.g. "sale.created", "product.updated"
  entityType: text("entity_type"),
  // "sale", "product", "user", …
  entityId: text("entity_id"),
  description: text("description").notNull(),
  metadata: jsonb("metadata")
});
export const adminNotificationsTable = pgTable("admin_notifications", {
  id: serial("id").primaryKey(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  title: text("title").notNull(),
  body: text("body").notNull(),
  severity: text("severity").notNull().default("warning"),
  // 'info' | 'warning' | 'critical'
  ruleId: text("rule_id").notNull(),
  auditLogId: integer("audit_log_id"),
  metadata: jsonb("metadata"),
  readAt: timestamp("read_at", { withTimezone: true })
});
export const loginHistoryTable = pgTable("login_history", {
  id: serial("id").primaryKey(),
  userId: integer("user_id"),
  email: text("email").notNull(),
  success: boolean("success").notNull(),
  reason: text("reason"),
  ipAddress: text("ip_address"),
  userAgent: text("user_agent"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
});
