import {
  adminOrderQuerySchema,
  analyticsQuerySchema,
  inventoryQuerySchema,
  orderTransitionSchema,
  pageQuerySchema,
  stockAdjustmentSchema,
  thresholdUpdateSchema,
} from "@commercehub/contracts";
import { Router } from "express";
import { HttpError } from "../../http/errors";
import { parseBody, parseQuery, uuidParam } from "../../http/validate";
import type { AnalyticsService } from "../analytics/analytics.service";
import { getAuth, requireAuth } from "../identity/auth.middleware";
import { isDemoViewer, maskOrder, maskOrderSummary } from "../identity/demo-viewer";
import type { InventoryService } from "../inventory/inventory.service";
import type { FulfilmentService } from "./fulfilment.service";

const ORDER_REFERENCE = /^CH-[2-9A-HJKMNP-Z]{8}$/;

function referenceParam(value: string | undefined): string {
  if (!value || !ORDER_REFERENCE.test(value)) throw HttpError.notFound("Order not found");
  return value;
}

/** A signed-in customer's order history. Guests see individual orders by reference instead. */
export function createOrderHistoryRouter(fulfilment: FulfilmentService): Router {
  const router = Router();

  router.get("/orders", requireAuth, async (req, res) => {
    const { page, pageSize } = parseQuery(pageQuerySchema, req);
    res.json(await fulfilment.listForUser(getAuth(req).user.id, page, pageSize));
  });

  return router;
}

/** Merchant order queue and inventory. Mounted inside /admin, behind the ADMIN guard. */
export function createFulfilmentAdminRouter(
  fulfilment: FulfilmentService,
  inventory: InventoryService,
  analytics: AnalyticsService,
): Router {
  const router = Router();

  router.get("/attention", async (_req, res) => {
    res.json(await analytics.attention());
  });

  router.get("/analytics/summary", async (req, res) => {
    const { days } = parseQuery(analyticsQuerySchema, req);
    res.json(await analytics.summary(days));
  });

  router.get("/orders", async (req, res) => {
    const demo = isDemoViewer(req);
    const list = await fulfilment.adminList(parseQuery(adminOrderQuerySchema, req), { referenceOnly: demo });
    res.json(demo ? { ...list, items: list.items.map(maskOrderSummary) } : list);
  });

  router.get("/orders/:reference", async (req, res) => {
    const order = await fulfilment.adminGet(referenceParam(req.params.reference));
    res.json({ order: isDemoViewer(req) ? maskOrder(order) : order });
  });

  router.post("/orders/:reference/status", async (req, res) => {
    const input = parseBody(orderTransitionSchema, req);
    const order = await fulfilment.transition(referenceParam(req.params.reference), input, getAuth(req).user.id);
    res.json({ order });
  });

  router.get("/inventory", async (req, res) => {
    res.json(await inventory.list(parseQuery(inventoryQuerySchema, req)));
  });

  router.post("/inventory/adjustments", async (req, res) => {
    const item = await inventory.adjust(parseBody(stockAdjustmentSchema, req), getAuth(req).user.id);
    res.status(201).json({ item });
  });

  router.get("/inventory/:variantId/movements", async (req, res) => {
    const { page, pageSize } = parseQuery(pageQuerySchema, req);
    res.json(await inventory.history(uuidParam(req, "variantId"), page, pageSize));
  });

  router.patch("/inventory/:variantId", async (req, res) => {
    const { lowStockThreshold } = parseBody(thresholdUpdateSchema, req);
    res.json({ item: await inventory.setThreshold(uuidParam(req, "variantId"), lowStockThreshold) });
  });

  return router;
}
