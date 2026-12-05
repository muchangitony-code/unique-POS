import { Router } from "express";
import { requireRole, requireModuleAccess } from "../lib/permissions";
import healthRouter from "./health";
import authRouter from "./auth";
import dashboardRouter from "./dashboard";
import categoriesRouter from "./categories";
import brandsRouter from "./brands";
import productsRouter from "./products";
import productBulkRouter from "./product-bulk";
import inventoryRouter from "./inventory";
import purchasesRouter from "./purchases";
import customersRouter from "./customers";
import suppliersRouter from "./suppliers";
import quotationsRouter from "./quotations";
import invoicesRouter from "./invoices";
import expensesRouter from "./expenses";
import posRouter from "./pos";
import usersRouter from "./users";
import settingsRouter from "./settings";
import reportsRouter from "./reports";
import adminRouter from "./admin";
import backupsRouter from "./backups";
import auditLogRouter from "./audit-log";
import notificationsRouter from "./notifications";
import storageRouter from "./storage";
import branchesRouter from "./branches";
import securityRouter from "./security";
import documentsRouter from "./documents";

const router = Router();

// ─── Public / auth ───────────────────────────────────────────────────────────
router.use(healthRouter);
router.use(authRouter);
// Storage: object serving is public (branding images on login/print), the
// upload URL route is gated per-route by requireSuperAdmin inside the router.
router.use(storageRouter);

// ─── Role guards (path-prefixed so they only run for matching routes) ─────────
// Administrator only
router.use("/admin",     requireRole("administrator"));
router.use("/users",     requireModuleAccess("users"));
// NOTE: /settings is intentionally NOT blanket-guarded here — GET /settings must
// be readable by all authenticated users so documents (receipts/invoices) can
// render the latest payment details. Write guards are applied per-route in settings.ts.
router.use("/expenses",  requireModuleAccess("expenses"));
router.use("/audit-log", requireModuleAccess("audit_log"));
router.use("/security",  requireModuleAccess("security"));

// Administrator + Manager
router.use("/reports", requireModuleAccess("reports"));

// Administrator + Manager + Storekeeper + Sales/Cashier (read catalog for POS)
// Product mutations remain protected by their own per-route administrator/manager/storekeeper guards.
router.use("/products",   requireModuleAccess("products"));
router.use("/inventory",  requireModuleAccess("inventory"));
router.use("/purchases",  requireModuleAccess("purchases"));
router.use("/suppliers",  requireModuleAccess("suppliers"));
router.use("/brands",     requireRole("administrator", "manager", "storekeeper", "sales_cashier"));
router.use("/categories", requireRole("administrator", "manager", "storekeeper", "sales_cashier"));

// Administrator + Manager + Sales/Cashier
router.use("/customers",  requireModuleAccess("customers"));
router.use("/quotations", requireModuleAccess("quotations"));
router.use("/invoices",   requireModuleAccess("invoices"));

// Administrator + Sales/Cashier
router.use("/pos", requireModuleAccess("pos"));

// ─── Route routers ────────────────────────────────────────────────────────────
router.use("/notifications", requireRole("administrator"));
router.use(auditLogRouter);
router.use(notificationsRouter);
router.use(adminRouter);
router.use(backupsRouter);
router.use(dashboardRouter);
router.use(categoriesRouter);
router.use(brandsRouter);
router.use(productBulkRouter);
router.use(productsRouter);
router.use(inventoryRouter);
router.use(purchasesRouter);
router.use(customersRouter);
router.use(suppliersRouter);
router.use(quotationsRouter);
router.use(invoicesRouter);
router.use(expensesRouter);
router.use(posRouter);
router.use(usersRouter);
router.use(settingsRouter);
router.use(reportsRouter);
// Branches: readable by any authenticated user (to know their own branch);
// create/update/delete are gated by requireSuperAdmin inside the router.
router.use(branchesRouter);
router.use(securityRouter);
router.use(documentsRouter);

export default router;
