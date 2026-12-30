import {
  MERCHANT_TRANSITIONS,
  canTransition,
  type AdminOrder,
  type AdminOrderQuery,
  type AdminOrderSummary,
  type OrderSummary,
  type OrderTransition,
} from "@commercehub/contracts";
import type { Prisma } from "../../generated/prisma/client";
import { HttpError } from "../../http/errors";
import type { PrismaClient } from "../../lib/prisma";
import { orderInclude, toOrder } from "./order.service";

const summarySelect = {
  reference: true,
  status: true,
  totalMinor: true,
  currency: true,
  email: true,
  shippingName: true,
  createdAt: true,
  items: { orderBy: { id: "asc" }, select: { productName: true, quantity: true } },
} satisfies Prisma.OrderSelect;

type SummaryRow = Prisma.OrderGetPayload<{ select: typeof summarySelect }>;

function toSummary(row: SummaryRow): OrderSummary {
  return {
    reference: row.reference,
    status: row.status,
    totalMinor: row.totalMinor,
    currency: row.currency,
    itemCount: row.items.reduce((sum, item) => sum + item.quantity, 0),
    firstItemName: row.items[0]?.productName ?? "",
    createdAt: row.createdAt.toISOString(),
  };
}

const adminInclude = {
  ...orderInclude,
  history: { orderBy: [{ createdAt: "asc" }, { id: "asc" }], include: { actor: { select: { name: true } } } },
  payment: true,
} satisfies Prisma.OrderInclude;

export function createFulfilmentService(db: PrismaClient, options: { now?: () => Date } = {}) {
  const now = options.now ?? (() => new Date());

  async function loadAdmin(reference: string): Promise<AdminOrder> {
    const row = await db.order.findUnique({ where: { reference }, include: adminInclude });
    if (!row) throw HttpError.notFound("Order not found");

    const events = row.payment
      ? await db.paymentEvent.findMany({ where: { reference: row.payment.reference }, orderBy: { receivedAt: "asc" } })
      : [];
    const { timeline: _timeline, ...order } = toOrder(row);

    return {
      ...order,
      hasAccount: row.userId !== null,
      payment: row.payment
        ? {
            provider: row.payment.provider,
            reference: row.payment.reference,
            status: row.payment.status,
            amountMinor: row.payment.amountMinor,
            failureReason: row.payment.failureReason,
            settledAt: row.payment.settledAt?.toISOString() ?? null,
          }
        : null,
      paymentEvents: events.map((event) => ({
        type: event.type,
        outcome: event.outcome,
        receivedAt: event.receivedAt.toISOString(),
      })),
      history: row.history.map((entry) => ({
        fromStatus: entry.fromStatus,
        toStatus: entry.toStatus,
        actorName: entry.actor?.name ?? null,
        note: entry.note,
        at: entry.createdAt.toISOString(),
      })),
      allowedTransitions: [...MERCHANT_TRANSITIONS[row.status]],
    };
  }

  return {
    /** A signed-in customer's own orders, newest first, including cancelled ones. */
    async listForUser(userId: string, page: number, pageSize: number) {
      const where: Prisma.OrderWhereInput = { userId };
      const [rows, total] = await db.$transaction([
        db.order.findMany({
          where,
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          skip: (page - 1) * pageSize,
          take: pageSize,
          select: summarySelect,
        }),
        db.order.count({ where }),
      ]);
      return { items: rows.map(toSummary), page, pageSize, total };
    },

    /**
     * `referenceOnly` limits the search to order references. It is used for a viewer who sees
     * personal details masked, so that searching cannot be used to test for a name or email.
     */
    async adminList(query: AdminOrderQuery, options: { referenceOnly?: boolean } = {}) {
      const where: Prisma.OrderWhereInput = {};
      if (query.status) where.status = query.status;
      if (query.q) {
        const byReference = { reference: { contains: query.q.toUpperCase() } };
        where.OR = options.referenceOnly
          ? [byReference]
          : [byReference, { email: { contains: query.q.toLowerCase() } }, { shippingName: { contains: query.q, mode: "insensitive" } }];
      }

      const [rows, total] = await db.$transaction([
        db.order.findMany({
          where,
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          skip: (query.page - 1) * query.pageSize,
          take: query.pageSize,
          select: summarySelect,
        }),
        db.order.count({ where }),
      ]);
      const items: AdminOrderSummary[] = rows.map((row) => ({ ...toSummary(row), email: row.email, customerName: row.shippingName }));
      return { items, page: query.page, pageSize: query.pageSize, total };
    },

    adminGet: loadAdmin,

    /**
     * Moves an order to its next fulfilment status. The update is conditional on the status
     * the merchant was looking at, so if two people act on one order, or one person
     * double-clicks, exactly one change is applied and the other is told the order moved on.
     */
    async transition(reference: string, input: OrderTransition, actorId: string): Promise<AdminOrder> {
      const order = await db.order.findUnique({ where: { reference }, include: { items: true, payment: true } });
      if (!order) throw HttpError.notFound("Order not found");
      const from = order.status;

      if (!canTransition(from, input.status)) {
        throw new HttpError("CONFLICT", `An order that is ${from.replace("_", " ").toLowerCase()} cannot be moved to ${input.status.toLowerCase()}.`);
      }

      await db.$transaction(async (tx) => {
        const moved = await tx.order.updateMany({
          where: { id: order.id, status: from },
          data: {
            status: input.status,
            ...(input.status === "SHIPPED" && input.trackingNumber ? { trackingNumber: input.trackingNumber } : {}),
          },
        });
        if (moved.count !== 1) {
          throw new HttpError("CONFLICT", "This order was just updated by someone else. Reload to see its current status.");
        }

        await tx.orderStatusHistory.create({
          data: { orderId: order.id, fromStatus: from, toStatus: input.status, actorId, note: input.note },
        });

        if (input.status === "CANCELLED") {
          // The goods never left, so they go back on sale, each with a ledger entry.
          for (const item of [...order.items].sort((a, b) => a.variantId.localeCompare(b.variantId))) {
            await tx.productVariant.update({ where: { id: item.variantId }, data: { stockOnHand: { increment: item.quantity } } });
            await tx.inventoryMovement.create({
              data: { variantId: item.variantId, quantityDelta: item.quantity, reason: "RELEASE", orderId: order.id, actorId },
            });
          }
          // The customer has paid, so cancelling creates a debt to them. Record it; a person issues the refund.
          await tx.payment.updateMany({
            where: { orderId: order.id, status: "SUCCEEDED" },
            data: { status: "REFUND_DUE", failureReason: "cancelled_by_merchant", settledAt: now() },
          });
        }
      });

      return loadAdmin(reference);
    },
  };
}

export type FulfilmentService = ReturnType<typeof createFulfilmentService>;
