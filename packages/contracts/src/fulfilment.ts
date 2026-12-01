import { z } from "zod";
import { orderItemSchema, orderSchema, orderStatusSchema, type OrderStatus } from "./checkout";
import { pageQuerySchema, paginatedSchema } from "./pagination";

// ---------------------------------------------------------------------------
// Order status rules
// ---------------------------------------------------------------------------

/**
 * The only moves a merchant may make. Payment-driven changes (PENDING_PAYMENT to PAID or
 * CANCELLED) are made by the system and are deliberately absent: nobody can mark an order
 * paid by hand. An order cannot move backwards, and a shipped order cannot be cancelled.
 */
export const MERCHANT_TRANSITIONS: Record<OrderStatus, readonly OrderStatus[]> = {
  PENDING_PAYMENT: [],
  PAID: ["PROCESSING", "CANCELLED"],
  PROCESSING: ["SHIPPED", "CANCELLED"],
  SHIPPED: ["DELIVERED"],
  DELIVERED: [],
  CANCELLED: [],
};

export function canTransition(from: OrderStatus, to: OrderStatus): boolean {
  return MERCHANT_TRANSITIONS[from].includes(to);
}

/** What the button for each move says. */
export const TRANSITION_ACTION_LABEL: Partial<Record<OrderStatus, string>> = {
  PROCESSING: "Start processing",
  SHIPPED: "Mark as shipped",
  DELIVERED: "Mark as delivered",
  CANCELLED: "Cancel order",
};

const optionalNote = z
  .string()
  .trim()
  .max(500, "Must be 500 characters or fewer")
  .nullish()
  .transform((value) => (value ? value : null));

export const orderTransitionSchema = z
  .object({
    status: orderStatusSchema,
    note: optionalNote,
    trackingNumber: z
      .string()
      .trim()
      .max(60, "Must be 60 characters or fewer")
      .regex(/^[A-Za-z0-9 -]*$/, "Use letters, numbers, spaces and hyphens only")
      .nullish()
      .transform((value) => (value ? value : null)),
  })
  .superRefine((input, ctx) => {
    // Cancelling a paid order means refunding someone; the reason must be on record.
    if (input.status === "CANCELLED" && !input.note) {
      ctx.addIssue({ code: "custom", path: ["note"], message: "Give a reason for cancelling" });
    }
    if (input.trackingNumber && input.status !== "SHIPPED") {
      ctx.addIssue({ code: "custom", path: ["trackingNumber"], message: "A tracking number can only be set when shipping" });
    }
  });
export type OrderTransition = z.infer<typeof orderTransitionSchema>;
export type OrderTransitionRaw = z.input<typeof orderTransitionSchema>;

// ---------------------------------------------------------------------------
// Customer order history
// ---------------------------------------------------------------------------

export const orderSummarySchema = z.object({
  reference: z.string(),
  status: orderStatusSchema,
  totalMinor: z.number().int(),
  currency: z.string(),
  itemCount: z.number().int(),
  /** The first item's name, to help recognise the order in a list. */
  firstItemName: z.string(),
  createdAt: z.iso.datetime(),
});
export type OrderSummary = z.infer<typeof orderSummarySchema>;

export const orderListSchema = paginatedSchema(orderSummarySchema);

// ---------------------------------------------------------------------------
// Merchant order queue
// ---------------------------------------------------------------------------

export const adminOrderQuerySchema = pageQuerySchema.extend({
  status: orderStatusSchema.optional(),
  /** Matches the order reference, customer email or recipient name. */
  q: z.string().trim().max(100).optional(),
});
export type AdminOrderQuery = z.infer<typeof adminOrderQuerySchema>;

export const adminOrderSummarySchema = orderSummarySchema.extend({
  email: z.string(),
  customerName: z.string(),
});
export type AdminOrderSummary = z.infer<typeof adminOrderSummarySchema>;

export const adminOrderListSchema = paginatedSchema(adminOrderSummarySchema);

export const paymentStatusSchema = z.enum(["INITIALIZED", "SUCCEEDED", "FAILED", "REFUND_DUE"]);
export type PaymentStatus = z.infer<typeof paymentStatusSchema>;

export const PAYMENT_STATUS_LABEL: Record<PaymentStatus, string> = {
  INITIALIZED: "Awaiting payment",
  SUCCEEDED: "Paid",
  FAILED: "Not paid",
  REFUND_DUE: "Refund due",
};

export const adminOrderSchema = orderSchema.omit({ timeline: true, items: true }).extend({
  /** True when the customer has an account; false for a guest checkout. */
  hasAccount: z.boolean(),
  items: z.array(orderItemSchema),
  payment: z
    .object({
      provider: z.string(),
      reference: z.string(),
      status: paymentStatusSchema,
      amountMinor: z.number().int(),
      /** Internal reason code when a payment failed or needs refunding. */
      failureReason: z.string().nullable(),
      settledAt: z.iso.datetime().nullable(),
    })
    .nullable(),
  /** Verified webhook deliveries received for this order's payment. */
  paymentEvents: z.array(z.object({ type: z.string(), outcome: z.string(), receivedAt: z.iso.datetime() })),
  history: z.array(
    z.object({
      fromStatus: orderStatusSchema.nullable(),
      toStatus: orderStatusSchema,
      /** Who made the change; null when the system did (payment confirmation, expiry). */
      actorName: z.string().nullable(),
      note: z.string().nullable(),
      at: z.iso.datetime(),
    }),
  ),
  /** The moves currently open to a merchant, computed by the server. */
  allowedTransitions: z.array(orderStatusSchema),
});
export type AdminOrder = z.infer<typeof adminOrderSchema>;

export const adminOrderResponseSchema = z.object({ order: adminOrderSchema });

// ---------------------------------------------------------------------------
// Inventory
// ---------------------------------------------------------------------------

/** Reasons a person may give for changing stock by hand. System reasons are not selectable. */
export const adjustmentReasonSchema = z.enum(["RESTOCK", "CORRECTION", "DAMAGE"]);
export type AdjustmentReason = z.infer<typeof adjustmentReasonSchema>;

export const inventoryReasonSchema = z.enum(["INITIAL", "RESTOCK", "CORRECTION", "DAMAGE", "RESERVATION", "RELEASE"]);
export type InventoryReason = z.infer<typeof inventoryReasonSchema>;

export const INVENTORY_REASON_LABEL: Record<InventoryReason, string> = {
  INITIAL: "Opening stock",
  RESTOCK: "Restock",
  CORRECTION: "Stock count correction",
  DAMAGE: "Damaged or lost",
  RESERVATION: "Sold (order placed)",
  RELEASE: "Returned to stock (order cancelled)",
};

export const stockAdjustmentSchema = z
  .object({
    variantId: z.uuid(),
    /** Positive to add stock, negative to remove it. */
    quantityDelta: z
      .number("Enter a quantity")
      .int("Enter a whole number")
      .min(-100_000, "Too large")
      .max(100_000, "Too large")
      .refine((value) => value !== 0, "Enter a quantity other than zero"),
    reason: adjustmentReasonSchema,
    note: optionalNote,
  })
  .superRefine((input, ctx) => {
    if (input.reason === "RESTOCK" && input.quantityDelta < 0) {
      ctx.addIssue({ code: "custom", path: ["quantityDelta"], message: "A restock adds stock; enter a positive quantity" });
    }
    if (input.reason === "DAMAGE" && input.quantityDelta > 0) {
      ctx.addIssue({ code: "custom", path: ["quantityDelta"], message: "Damaged stock is removed; enter a negative quantity" });
    }
    // A correction overrides the count without a business event behind it, so say why.
    if (input.reason === "CORRECTION" && !input.note) {
      ctx.addIssue({ code: "custom", path: ["note"], message: "Explain the correction" });
    }
  });
export type StockAdjustment = z.infer<typeof stockAdjustmentSchema>;

export const thresholdUpdateSchema = z.object({
  lowStockThreshold: z.number("Enter a number").int("Enter a whole number").min(0, "Cannot be negative").max(100_000, "Too large"),
});

export const inventoryQuerySchema = pageQuerySchema.extend({
  q: z.string().trim().max(100).optional(),
  /** "true" limits the list to items at or below their low-stock threshold. */
  lowStock: z
    .enum(["true", "false"])
    .optional()
    .transform((value) => value === "true"),
});
export type InventoryQuery = z.infer<typeof inventoryQuerySchema>;

export const inventoryItemSchema = z.object({
  variantId: z.uuid(),
  productId: z.uuid(),
  productName: z.string(),
  optionValue: z.string().nullable(),
  sku: z.string(),
  stockOnHand: z.number().int(),
  lowStockThreshold: z.number().int(),
  isLow: z.boolean(),
  /** False for retired variants and for products that are not on sale. */
  isSellable: z.boolean(),
  /** The product's first image, for recognising the item at a glance. */
  imageUrl: z.string().nullable(),
});
export type InventoryItem = z.infer<typeof inventoryItemSchema>;

export const inventoryListSchema = paginatedSchema(inventoryItemSchema);
export const inventoryItemResponseSchema = z.object({ item: inventoryItemSchema });

export const inventoryMovementSchema = z.object({
  id: z.uuid(),
  quantityDelta: z.number().int(),
  /** Stock on hand immediately after this movement. */
  balanceAfter: z.number().int(),
  reason: inventoryReasonSchema,
  note: z.string().nullable(),
  actorName: z.string().nullable(),
  orderReference: z.string().nullable(),
  at: z.iso.datetime(),
});
export type InventoryMovement = z.infer<typeof inventoryMovementSchema>;

export const inventoryHistorySchema = z.object({
  item: inventoryItemSchema,
  movements: paginatedSchema(inventoryMovementSchema),
});
