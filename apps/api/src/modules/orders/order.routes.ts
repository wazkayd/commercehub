import {
  applyDiscountRequestSchema,
  checkoutRequestSchema,
  simulatedOutcomeRequestSchema,
  verifyPaymentRequestSchema,
} from "@commercehub/contracts";
import express, { Router, type Request } from "express";
import { HttpError } from "../../http/errors";
import { parseBody } from "../../http/validate";
import type { CartOwner } from "../cart/cart.service";
import type { PaymentProvider } from "../payments/payment-provider";
import type { SimulatedProvider } from "../payments/simulated.provider";
import type { OrderService } from "./order.service";

const ORDER_REFERENCE = /^CH-[2-9A-HJKMNP-Z]{8}$/;
const PAYMENT_REFERENCE = /^[A-Za-z0-9_-]{8,64}$/;

/** Customer-facing checkout, order lookup and payment confirmation. */
export function createOrderRouter(orders: OrderService, ownerOf: (req: Request) => CartOwner | null): Router {
  const router = Router();

  router.post("/checkout", async (req, res) => {
    const input = parseBody(checkoutRequestSchema, req);
    res.status(201).json(await orders.placeOrder(ownerOf(req), input));
  });

  router.post("/checkout/discount", async (req, res) => {
    const { code } = parseBody(applyDiscountRequestSchema, req);
    res.json(await orders.previewDiscount(ownerOf(req), code));
  });

  router.get("/orders/:reference", async (req, res) => {
    const reference = req.params.reference ?? "";
    if (!ORDER_REFERENCE.test(reference)) throw HttpError.notFound("Order not found");
    res.json({ order: await orders.getOrder(ownerOf(req), reference) });
  });

  router.post("/payments/verify", async (req, res) => {
    const { reference } = parseBody(verifyPaymentRequestSchema, req);
    res.json(await orders.confirmPayment(ownerOf(req), reference));
  });

  return router;
}

/**
 * Webhook receiver. Mounted before the JSON body parser and the browser-origin check:
 * it needs the raw request bytes to verify the signature, and it is called by the payment
 * provider's servers, not by a browser. The signature is its only, and sufficient, credential.
 */
export function createWebhookRouter(orders: OrderService, provider: PaymentProvider): Router {
  const router = Router();

  router.post("/payments/:provider", express.raw({ type: "*/*", limit: "100kb" }), async (req, res) => {
    if (req.params.provider !== provider.name) throw HttpError.notFound();

    const signature = req.get("x-paystack-signature") ?? req.get("x-simulated-signature");
    const event = Buffer.isBuffer(req.body) ? provider.parseWebhook(req.body, signature) : null;
    if (!event) {
      req.log.warn("Rejected a webhook with a missing or invalid signature");
      throw new HttpError("UNAUTHENTICATED", "Invalid webhook signature");
    }

    const outcome = await orders.handleWebhook(event);
    req.log.info({ type: event.type, reference: event.reference, outcome }, "Processed payment webhook");
    // Always 200 for an authentic event, including duplicates, so the provider stops retrying.
    res.json({ received: true });
  });

  return router;
}

/**
 * Backs the stand-in payment page. Mounted only when the simulated provider is active,
 * which configuration forbids in production.
 */
export function createSimulatedPaymentRouter(provider: SimulatedProvider): Router {
  const router = Router();

  router.get("/:reference", (req, res) => {
    const reference = req.params.reference ?? "";
    const payment = PAYMENT_REFERENCE.test(reference) ? provider.describe(reference) : undefined;
    if (!payment) throw HttpError.notFound("Payment not found");
    res.json({ reference: payment.reference, amountMinor: payment.amountMinor, currency: payment.currency, email: payment.email });
  });

  router.post("/:reference", (req, res) => {
    const reference = req.params.reference ?? "";
    const { outcome } = parseBody(simulatedOutcomeRequestSchema, req);
    const redirectUrl = PAYMENT_REFERENCE.test(reference) ? provider.decide(reference, outcome) : undefined;
    if (!redirectUrl) throw HttpError.notFound("Payment not found");
    res.json({ redirectUrl });
  });

  return router;
}
