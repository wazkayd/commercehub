import { randomBytes, randomInt } from "node:crypto";
import {
  MAX_ORDER_TOTAL_MINOR,
  MAX_QUANTITY_PER_ITEM,
  PAYMENT_WINDOW_MINUTES,
  deliveryFeeMinor,
  type CheckoutRequest,
  type CheckoutResponse,
  type Order,
  type PaymentOutcome,
  type AppliedDiscount,
  type VerifyPaymentResponse,
} from "@commercehub/contracts";
import type { Prisma } from "../../generated/prisma/client";
import { HttpError } from "../../http/errors";
import type { Logger } from "../../lib/logger";
import type { PrismaClient } from "../../lib/prisma";
import { isUniqueViolation } from "../../lib/prisma-errors";
import { hashCartToken, type CartOwner } from "../cart/cart.service";
import type { DiscountService } from "../marketing/discount.service";
import type { PaymentProvider, ProviderPaymentState, ProviderWebhookEvent } from "../payments/payment-provider";

interface OrderServiceOptions {
  currency: string;
  provider: PaymentProvider;
  /** Page the provider returns the browser to after the payment attempt. */
  callbackUrl: string;
  logger: Logger;
  discounts: DiscountService;
  now?: () => Date;
}

type Tx = Prisma.TransactionClient;

export const orderInclude = {
  items: { orderBy: { id: "asc" } },
  history: { orderBy: [{ createdAt: "asc" }, { id: "asc" }] },
} satisfies Prisma.OrderInclude;
export type OrderRow = Prisma.OrderGetPayload<{ include: typeof orderInclude }>;

const paymentInclude = { order: { include: orderInclude } } satisfies Prisma.PaymentInclude;
type PaymentRow = Prisma.PaymentGetPayload<{ include: typeof paymentInclude }>;

const CART_CHANGED = "Some items in your cart have changed. Review your cart before paying.";

/** Unambiguous characters only: no 0/O or 1/I/L, so a reference survives being read aloud. */
const REFERENCE_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";

function newOrderReference(): string {
  let code = "";
  for (let i = 0; i < 8; i += 1) code += REFERENCE_ALPHABET[randomInt(REFERENCE_ALPHABET.length)];
  return `CH-${code}`;
}

export function toOrder(row: OrderRow): Order {
  return {
    reference: row.reference,
    status: row.status,
    email: row.email,
    currency: row.currency,
    subtotalMinor: row.subtotalMinor,
    discountMinor: row.discountMinor,
    discountCode: row.discountCode,
    deliveryMinor: row.deliveryMinor,
    totalMinor: row.totalMinor,
    deliveryMethod: row.deliveryMethod,
    shipping: {
      name: row.shippingName,
      phone: row.shippingPhone,
      line1: row.shippingLine1,
      line2: row.shippingLine2,
      city: row.shippingCity,
      state: row.shippingState,
    },
    items: row.items.map((item) => ({
      productName: item.productName,
      productSlug: item.productSlug,
      optionName: item.optionName,
      optionValue: item.optionValue,
      sku: item.sku,
      unitPriceMinor: item.unitPriceMinor,
      quantity: item.quantity,
      lineTotalMinor: item.lineTotalMinor,
    })),
    trackingNumber: row.trackingNumber,
    timeline: row.history.map((entry) => ({ status: entry.toStatus, at: entry.createdAt.toISOString() })),
    createdAt: row.createdAt.toISOString(),
    paidAt: row.paidAt?.toISOString() ?? null,
  };
}

function ownsOrder(owner: CartOwner | null, order: { userId: string | null; guestTokenHash: string | null }): boolean {
  if (!owner) return false;
  if (owner.kind === "user") return order.userId === owner.userId;
  return order.guestTokenHash !== null && order.guestTokenHash === hashCartToken(owner.token);
}

function outcomeOf(status: PaymentRow["status"]): PaymentOutcome {
  switch (status) {
    case "SUCCEEDED":
      return "paid";
    case "REFUND_DUE":
      return "review";
    case "FAILED":
      return "failed";
    case "INITIALIZED":
      return "pending";
  }
}

/** Thrown inside a transaction to abort it when the discount code's last use has just gone. */
class DiscountUnavailable extends Error {}

/** Thrown inside a transaction to abort it when reserved stock cannot be taken. */
class StockUnavailable extends Error {
  constructor(readonly productName: string) {
    super("Stock unavailable");
  }
}

export function createOrderService(db: PrismaClient, options: OrderServiceOptions) {
  const now = options.now ?? (() => new Date());
  const { provider, logger, discounts } = options;

  /**
   * Takes stock for every line, or throws. Each decrement is a single conditional UPDATE
   * ("... WHERE stock_on_hand >= quantity"), so the database decides atomically whether the
   * units exist: two simultaneous buyers of the last unit cannot both succeed. Lines are
   * processed in a fixed order so concurrent orders cannot deadlock each other.
   */
  async function reserveStock(tx: Tx, order: { id: string; items: Array<{ variantId: string; quantity: number; productName: string }> }) {
    const lines = [...order.items].sort((a, b) => a.variantId.localeCompare(b.variantId));
    for (const line of lines) {
      const taken = await tx.productVariant.updateMany({
        where: { id: line.variantId, isActive: true, stockOnHand: { gte: line.quantity }, product: { status: "ACTIVE" } },
        data: { stockOnHand: { decrement: line.quantity } },
      });
      if (taken.count !== 1) throw new StockUnavailable(line.productName);
      await tx.inventoryMovement.create({
        data: { variantId: line.variantId, quantityDelta: -line.quantity, reason: "RESERVATION", orderId: order.id },
      });
    }
  }

  /**
   * Cancels a pending order and returns its stock. The status change is conditional, so if
   * two paths try to cancel the same order only one of them releases the stock.
   */
  async function cancelPendingOrder(tx: Tx, order: OrderRow, note: string): Promise<boolean> {
    const cancelled = await tx.order.updateMany({
      where: { id: order.id, status: "PENDING_PAYMENT" },
      data: { status: "CANCELLED" },
    });
    if (cancelled.count !== 1) return false;

    for (const item of [...order.items].sort((a, b) => a.variantId.localeCompare(b.variantId))) {
      await tx.productVariant.update({ where: { id: item.variantId }, data: { stockOnHand: { increment: item.quantity } } });
      await tx.inventoryMovement.create({
        data: { variantId: item.variantId, quantityDelta: item.quantity, reason: "RELEASE", orderId: order.id },
      });
    }
    await tx.orderStatusHistory.create({
      data: { orderId: order.id, fromStatus: "PENDING_PAYMENT", toStatus: "CANCELLED", note },
    });
    // The order never completed, so its use of the code goes back for someone else.
    if (order.discountCodeId) await discounts.release(tx, order.discountCodeId);
    return true;
  }

  /** Removes what was just bought from the buyer's cart. Anything added since stays. */
  async function clearPurchasedFromCart(tx: Tx, order: OrderRow) {
    const cartWhere: Prisma.CartWhereInput | null = order.userId
      ? { userId: order.userId }
      : order.guestTokenHash
        ? { tokenHash: order.guestTokenHash }
        : null;
    if (!cartWhere) return;
    await tx.cartItem.deleteMany({
      where: { cart: cartWhere, variantId: { in: order.items.map((item) => item.variantId) } },
    });
  }

  async function markPaid(tx: Tx, order: OrderRow, from: "PENDING_PAYMENT" | "CANCELLED", note: string) {
    await tx.order.update({ where: { id: order.id }, data: { status: "PAID", paidAt: now() } });
    await tx.orderStatusHistory.create({ data: { orderId: order.id, fromStatus: from, toStatus: "PAID", note } });
    await clearPurchasedFromCart(tx, order);
  }

  /**
   * Applies what the provider says happened to a payment. This is the only code path that
   * can mark an order paid, and it is safe to call any number of times, from the webhook
   * and from verification at once: the first statement claims the payment row with a
   * conditional update, and a caller that fails to claim it changes nothing.
   */
  async function settle(reference: string, state: ProviderPaymentState): Promise<PaymentOutcome | null> {
    const payment = await db.payment.findUnique({ where: { reference }, include: paymentInclude });
    if (!payment) return null;
    if (state.status === "pending") return outcomeOf(payment.status);

    const { order } = payment;

    if (state.status === "failed") {
      await db.$transaction(async (tx) => {
        const claimed = await tx.payment.updateMany({
          where: { id: payment.id, status: "INITIALIZED" },
          data: { status: "FAILED", failureReason: state.reason.slice(0, 200), settledAt: now() },
        });
        if (claimed.count === 1) await cancelPendingOrder(tx, order, "Payment was not completed");
      });
      return outcomeOf((await db.payment.findUniqueOrThrow({ where: { id: payment.id } })).status);
    }

    // The provider reports success. A payment that expired on our side may still have gone
    // through on theirs, so FAILED is claimable here too; SUCCEEDED and REFUND_DUE are final.
    const claimable = { id: payment.id, status: { in: ["INITIALIZED", "FAILED"] as Array<"INITIALIZED" | "FAILED"> } };
    const amountMatches = state.amountMinor === payment.amountMinor && state.currency === payment.currency;

    const refundDue = (tx: Tx, reason: string) =>
      tx.payment.updateMany({
        where: claimable,
        data: { status: "REFUND_DUE", failureReason: reason, providerTransactionId: state.transactionId, settledAt: now() },
      });

    if (!amountMatches) {
      // Never ship against a payment for the wrong amount, even if it is larger.
      logger.error({ reference, expected: payment.amountMinor, received: state.amountMinor }, "Payment amount mismatch");
      await db.$transaction(async (tx) => {
        const claimed = await refundDue(tx, "amount_mismatch");
        if (claimed.count === 1) await cancelPendingOrder(tx, order, "Payment amount did not match the order");
      });
      return "review";
    }

    try {
      await db.$transaction(async (tx) => {
        const claimed = await tx.payment.updateMany({
          where: claimable,
          data: { status: "SUCCEEDED", failureReason: null, providerTransactionId: state.transactionId, settledAt: now() },
        });
        if (claimed.count !== 1) return; // already settled by a concurrent or earlier call

        const current = await tx.order.findUniqueOrThrow({ where: { id: order.id }, select: { status: true } });
        if (current.status === "PENDING_PAYMENT") {
          await markPaid(tx, order, "PENDING_PAYMENT", "Payment confirmed by the provider");
        } else if (current.status === "CANCELLED") {
          // Paid after the reservation lapsed: honour the order only if the stock is still there.
          await reserveStock(tx, order);
          if (order.discountCodeId) await discounts.reclaim(tx, order.discountCodeId);
          await markPaid(tx, order, "CANCELLED", "Payment arrived after the reservation expired; stock was still available");
        }
      });
    } catch (error) {
      if (!(error instanceof StockUnavailable)) throw error;
      // The transaction rolled back, so the payment is still claimable; record that money is owed back.
      logger.error({ reference }, "Payment received for an expired order whose stock is gone; refund required");
      await db.$transaction((tx) => refundDue(tx, "paid_after_expiry_stock_gone"));
    }
    return outcomeOf((await db.payment.findUniqueOrThrow({ where: { id: payment.id } })).status);
  }

  async function findByIdempotencyKey(key: string) {
    return db.order.findUnique({ where: { idempotencyKey: key }, include: { ...orderInclude, payment: true } });
  }

  /** The response for a checkout request whose order already exists (a repeated submit). */
  async function replayCheckout(owner: CartOwner, key: string): Promise<CheckoutResponse | null> {
    // A first submit may still be talking to the provider; give it a moment to finish.
    for (let attempt = 0; attempt < 15; attempt += 1) {
      const existing = await findByIdempotencyKey(key);
      if (!existing) return null;
      if (!ownsOrder(owner, existing)) throw new HttpError("CONFLICT", "This checkout cannot be reused. Please start again.");
      if (existing.status !== "PENDING_PAYMENT") {
        throw new HttpError("CONFLICT", "This checkout is no longer active. Please start again from your cart.");
      }
      if (existing.payment?.authorizationUrl) {
        return { order: toOrder(existing), paymentUrl: existing.payment.authorizationUrl };
      }
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
    throw new HttpError("CONFLICT", "Your order is still being prepared. Please wait a moment and try again.");
  }

  return {
    /**
     * Turns the caller's cart into an order awaiting payment. Everything the order says
     * (items, prices, delivery fee, total) is computed here from the cart and catalogue.
     */
    async placeOrder(owner: CartOwner | null, input: CheckoutRequest): Promise<CheckoutResponse> {
      if (!owner) throw new HttpError("CONFLICT", "Your cart is empty.");

      const replay = await replayCheckout(owner, input.idempotencyKey);
      if (replay) return replay;

      const cart = await db.cart.findUnique({
        where: owner.kind === "user" ? { userId: owner.userId } : { tokenHash: hashCartToken(owner.token) },
        include: { items: { orderBy: { createdAt: "asc" }, include: { variant: { include: { product: true } } } } },
      });
      if (!cart || cart.items.length === 0) throw new HttpError("CONFLICT", "Your cart is empty.");

      // Refuse to charge for anything the customer has not seen in its current state.
      for (const item of cart.items) {
        const { variant } = item;
        const sellable = variant.isActive && variant.product.status === "ACTIVE";
        const withinLimits = item.quantity <= Math.min(variant.stockOnHand, MAX_QUANTITY_PER_ITEM);
        if (!sellable || !withinLimits || item.seenPriceMinor !== variant.priceMinor) {
          throw new HttpError("CONFLICT", CART_CHANGED);
        }
      }

      const items = cart.items.map((item) => ({
        variantId: item.variantId,
        productName: item.variant.product.name,
        productSlug: item.variant.product.slug,
        optionName: item.variant.product.optionName,
        optionValue: item.variant.optionValue,
        sku: item.variant.sku,
        unitPriceMinor: item.variant.priceMinor,
        quantity: item.quantity,
        lineTotalMinor: item.variant.priceMinor * item.quantity,
      }));
      const subtotalMinor = items.reduce((sum, item) => sum + item.lineTotalMinor, 0);
      // Free delivery is judged on the value of the items, before any discount.
      const deliveryMinor = deliveryFeeMinor(input.deliveryMethod, subtotalMinor);
      const discount = input.discountCode ? await discounts.evaluate(input.discountCode, subtotalMinor) : null;
      const discountMinor = discount?.discountMinor ?? 0;
      const totalMinor = subtotalMinor - discountMinor + deliveryMinor;
      if (totalMinor > MAX_ORDER_TOTAL_MINOR) {
        throw new HttpError("CONFLICT", "This order is too large to pay for online. Please reduce your cart.");
      }

      const paymentReference = `chp_${randomBytes(12).toString("hex")}`;
      let order: OrderRow;
      try {
        order = await db.$transaction(async (tx) => {
          const created = await tx.order.create({
            data: {
              reference: newOrderReference(),
              idempotencyKey: input.idempotencyKey,
              userId: owner.kind === "user" ? owner.userId : null,
              guestTokenHash: owner.kind === "guest" ? hashCartToken(owner.token) : null,
              email: input.email,
              currency: options.currency,
              subtotalMinor,
              discountMinor,
              discountCode: discount?.code ?? null,
              discountCodeId: discount?.id ?? null,
              deliveryMinor,
              totalMinor,
              deliveryMethod: input.deliveryMethod,
              shippingName: input.fullName,
              shippingPhone: input.phone,
              shippingLine1: input.addressLine1,
              shippingLine2: input.addressLine2,
              shippingCity: input.city,
              shippingState: input.state,
              expiresAt: new Date(now().getTime() + PAYMENT_WINDOW_MINUTES * 60_000),
              items: { create: items },
              history: { create: { toStatus: "PENDING_PAYMENT", note: "Order placed" } },
              payment: {
                create: { provider: provider.name, reference: paymentReference, amountMinor: totalMinor, currency: options.currency },
              },
            },
            include: orderInclude,
          });
          await reserveStock(tx, created);
          if (discount && !(await discounts.claim(tx, discount.id))) throw new DiscountUnavailable();
          return created;
        });
      } catch (error) {
        if (error instanceof StockUnavailable) {
          throw new HttpError("CONFLICT", `${error.productName} is no longer available in the quantity you asked for. Review your cart.`);
        }
        if (error instanceof DiscountUnavailable) {
          throw HttpError.validation([{ path: "discountCode", message: "That code has just reached its usage limit." }]);
        }
        if (isUniqueViolation(error)) {
          // A simultaneous submit with the same key won the race; answer with its order.
          const winner = await replayCheckout(owner, input.idempotencyKey);
          if (winner) return winner;
        }
        throw error;
      }

      let paymentUrl: string;
      try {
        ({ paymentUrl } = await provider.initialize({
          reference: paymentReference,
          email: input.email,
          amountMinor: totalMinor,
          currency: options.currency,
          callbackUrl: options.callbackUrl,
        }));
      } catch (error) {
        logger.error({ err: error, orderReference: order.reference }, "Could not start payment; cancelling the order");
        await db.$transaction(async (tx) => {
          await tx.payment.updateMany({
            where: { orderId: order.id, status: "INITIALIZED" },
            data: { status: "FAILED", failureReason: "provider_unavailable", settledAt: now() },
          });
          await cancelPendingOrder(tx, order, "Payment could not be started");
        });
        throw new HttpError("SERVICE_UNAVAILABLE", "We could not start your payment. You have not been charged. Please try again.");
      }

      await db.payment.update({ where: { reference: paymentReference }, data: { authorizationUrl: paymentUrl } });
      return { order: toOrder(order), paymentUrl };
    },

    /**
     * Checks a discount code against the customer's cart as it stands, so checkout can show
     * what it would take off. Nothing is reserved: the code is checked again, and a use
     * taken, only when the order is placed.
     */
    async previewDiscount(owner: CartOwner | null, code: string): Promise<AppliedDiscount> {
      const cart = owner
        ? await db.cart.findUnique({
            where: owner.kind === "user" ? { userId: owner.userId } : { tokenHash: hashCartToken(owner.token) },
            include: { items: { include: { variant: true } } },
          })
        : null;
      if (!cart || cart.items.length === 0) throw new HttpError("CONFLICT", "Your cart is empty.");

      const subtotalMinor = cart.items.reduce((sum, item) => sum + item.variant.priceMinor * item.quantity, 0);
      const applied = await discounts.evaluate(code, subtotalMinor);
      return { code: applied.code, type: applied.type, value: applied.value, discountMinor: applied.discountMinor };
    },

    async getOrder(owner: CartOwner | null, reference: string): Promise<Order> {
      const order = await db.order.findUnique({ where: { reference }, include: orderInclude });
      // "Not yours" and "does not exist" look the same, so references cannot be probed.
      if (!order || !ownsOrder(owner, order)) throw HttpError.notFound("Order not found");
      return toOrder(order);
    },

    /**
     * Called when the customer returns from the payment page. The browser's arrival proves
     * nothing, so the provider is asked directly and its answer is what gets applied.
     */
    async confirmPayment(owner: CartOwner | null, reference: string): Promise<VerifyPaymentResponse> {
      const payment = await db.payment.findUnique({ where: { reference }, include: { order: true } });
      if (!payment || !ownsOrder(owner, payment.order)) throw HttpError.notFound("Payment not found");

      let outcome = outcomeOf(payment.status);
      if (payment.status === "INITIALIZED") {
        try {
          outcome = (await settle(reference, await provider.verify(reference))) ?? outcome;
        } catch (error) {
          // Provider unreachable: say "pending". The webhook or the expiry sweep will settle it.
          logger.warn({ err: error, reference }, "Could not verify payment with the provider");
        }
      }
      return { outcome, orderReference: payment.order.reference };
    },

    /** Handles an authenticated webhook event. Returns a short label for the response and logs. */
    async handleWebhook(event: ProviderWebhookEvent): Promise<string> {
      const seen = await db.paymentEvent.findUnique({ where: { dedupeKey: event.dedupeKey }, select: { id: true } });
      if (seen) return "duplicate";

      // Settle first, then write the receipt: if settling fails the provider's retry is
      // processed again rather than being mistaken for a duplicate. Settling is itself idempotent.
      let outcome = "ignored";
      if (event.state && event.reference) {
        outcome = (await settle(event.reference, event.state)) ?? "unknown_reference";
      }
      try {
        await db.paymentEvent.create({
          data: {
            provider: provider.name,
            dedupeKey: event.dedupeKey,
            type: event.type,
            reference: event.reference,
            summary: event.summary,
            outcome,
          },
        });
      } catch (error) {
        if (!isUniqueViolation(error)) throw error; // a concurrent delivery already recorded it
        return "duplicate";
      }
      return outcome;
    },

    /**
     * Releases stock held by orders whose payment window has passed. The provider is asked
     * first, so a payment that succeeded but whose webhook never arrived is honoured, not cancelled.
     */
    async expireStaleOrders(limit = 50): Promise<number> {
      const stale = await db.order.findMany({
        where: { status: "PENDING_PAYMENT", expiresAt: { lte: now() } },
        include: { payment: true },
        orderBy: { expiresAt: "asc" },
        take: limit,
      });

      let handled = 0;
      for (const order of stale) {
        if (!order.payment) continue;
        try {
          const state = await provider.verify(order.payment.reference);
          await settle(order.payment.reference, state.status === "pending" ? { status: "failed", reason: "expired" } : state);
          handled += 1;
        } catch (error) {
          // Leave it reserved and try again on the next sweep rather than guess.
          logger.warn({ err: error, orderReference: order.reference }, "Could not check an expired order with the provider");
        }
      }
      return handled;
    },

    /** On sign-in: orders placed from this browser as a guest become part of the account. */
    async adoptGuestOrders(guestToken: string, userId: string): Promise<void> {
      await db.order.updateMany({ where: { guestTokenHash: hashCartToken(guestToken), userId: null }, data: { userId } });
    },
  };
}

export type OrderService = ReturnType<typeof createOrderService>;
