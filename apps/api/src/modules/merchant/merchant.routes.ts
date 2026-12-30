import {
  REPORT_EXPORTS,
  accountUpdateSchema,
  changePasswordSchema,
  customerQuerySchema,
  discountInputSchema,
  reportQuerySchema,
  type ReportExport,
} from "@commercehub/contracts";
import { Router, type RequestHandler } from "express";
import { HttpError } from "../../http/errors";
import { parseBody, parseQuery, uuidParam } from "../../http/validate";
import { getAuth } from "../identity/auth.middleware";
import { isDemoViewer, maskCustomer } from "../identity/demo-viewer";
import type { DiscountService } from "../marketing/discount.service";
import type { MerchantService } from "./merchant.service";

interface MerchantRouterDeps {
  merchant: MerchantService;
  discounts: DiscountService;
  currency: string;
  /** Slows down guessing of the current password. */
  credentialLimiter: RequestHandler;
}

/** Customers, reports, discount codes and settings. Mounted inside /admin, behind the ADMIN guard. */
export function createMerchantAdminRouter({ merchant, discounts, currency, credentialLimiter }: MerchantRouterDeps): Router {
  const router = Router();

  router.get("/customers", async (req, res) => {
    const query = parseQuery(customerQuerySchema, req);
    if (!isDemoViewer(req)) {
      res.json(await merchant.customers(query));
      return;
    }
    // Masked, and not searchable: a search would reveal whether a name or email is a customer.
    const list = await merchant.customers({ ...query, q: undefined });
    res.json({ ...list, items: list.items.map(maskCustomer) });
  });

  // ---- Reports ----

  router.get("/reports/sales", async (req, res) => {
    res.json(await merchant.salesReport(parseQuery(reportQuerySchema, req)));
  });

  router.get("/reports/export/:kind", async (req, res) => {
    const kind = String(req.params.kind).replace(/\.csv$/, "");
    if (!(REPORT_EXPORTS as readonly string[]).includes(kind)) throw HttpError.notFound("Report not found");

    const file = await merchant.exportCsv(kind as ReportExport, parseQuery(reportQuerySchema, req), { maskPersonal: isDemoViewer(req) });
    res
      .status(200)
      .set({
        "Content-Type": "text/csv; charset=utf-8",
        // The name is built by the server from validated dates, never from request text.
        "Content-Disposition": `attachment; filename="${file.filename}"`,
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      })
      .send(file.body);
  });

  // ---- Discount codes ----

  router.get("/discounts", async (_req, res) => {
    res.json({ items: await discounts.list(), currency });
  });

  router.post("/discounts", async (req, res) => {
    res.status(201).json({ discount: await discounts.create(parseBody(discountInputSchema, req)) });
  });

  router.put("/discounts/:id", async (req, res) => {
    res.json({ discount: await discounts.update(uuidParam(req, "id"), parseBody(discountInputSchema, req)) });
  });

  router.delete("/discounts/:id", async (req, res) => {
    await discounts.remove(uuidParam(req, "id"));
    res.status(204).end();
  });

  // ---- Settings ----

  router.get("/settings/store", (_req, res) => {
    res.json(merchant.storeInfo());
  });

  router.patch("/settings/account", async (req, res) => {
    const { name } = parseBody(accountUpdateSchema, req);
    res.json({ user: await merchant.renameAccount(getAuth(req).user.id, name) });
  });

  router.post("/settings/password", credentialLimiter, async (req, res) => {
    const { currentPassword, newPassword } = parseBody(changePasswordSchema, req);
    const auth = getAuth(req);
    await merchant.changePassword(auth.user.id, auth.sessionId, currentPassword, newPassword);
    res.status(204).end();
  });

  return router;
}
