import { z } from "zod";

// ---------------------------------------------------------------------------
// Delivery
// ---------------------------------------------------------------------------

export const deliveryMethodSchema = z.enum(["STANDARD", "EXPRESS"]);
export type DeliveryMethod = z.infer<typeof deliveryMethodSchema>;

interface DeliveryOption {
  label: string;
  estimate: string;
  feeMinor: number;
  /** Subtotal at or above which this method is free; null when it is never free. */
  freeFromMinor: number | null;
}

/** Flat delivery rates, in kobo. One place to change them; the API and the UI both read this. */
export const DELIVERY_OPTIONS: Record<DeliveryMethod, DeliveryOption> = {
  STANDARD: { label: "Standard delivery", estimate: "3–5 business days", feeMinor: 250_000, freeFromMinor: 10_000_000 },
  EXPRESS: { label: "Express delivery", estimate: "1–2 business days", feeMinor: 500_000, freeFromMinor: null },
};

export function deliveryFeeMinor(method: DeliveryMethod, subtotalMinor: number): number {
  const option = DELIVERY_OPTIONS[method];
  return option.freeFromMinor !== null && subtotalMinor >= option.freeFromMinor ? 0 : option.feeMinor;
}

/** Largest order total the store accepts: 20,000,000.00. Keeps totals inside a 32-bit column. */
export const MAX_ORDER_TOTAL_MINOR = 2_000_000_000;

/** How long stock stays reserved for an order that has not been paid. */
export const PAYMENT_WINDOW_MINUTES = 15;

// ---------------------------------------------------------------------------
// Checkout request
// ---------------------------------------------------------------------------

export const NIGERIAN_STATES = [
  "Abia", "Adamawa", "Akwa Ibom", "Anambra", "Bauchi", "Bayelsa", "Benue", "Borno", "Cross River", "Delta",
  "Ebonyi", "Edo", "Ekiti", "Enugu", "Federal Capital Territory", "Gombe", "Imo", "Jigawa", "Kaduna", "Kano",
  "Katsina", "Kebbi", "Kogi", "Kwara", "Lagos", "Nasarawa", "Niger", "Ogun", "Ondo", "Osun", "Oyo", "Plateau",
  "Rivers", "Sokoto", "Taraba", "Yobe", "Zamfara",
] as const;

const requiredText = (label: string, max: number) =>
  z.string().trim().min(1, `Enter ${label}`).max(max, `Must be ${max} characters or fewer`);

/**
 * What the browser sends to place an order. Note what is absent: no items, prices or totals.
 * The order is built from the caller's server-side cart and the catalogue.
 */
export const checkoutRequestSchema = z.object({
  /** Generated once per checkout attempt, so a repeated or double submit yields one order. */
  idempotencyKey: z.uuid(),
  /** A discount code, if the customer entered one. The server decides whether and how much it takes off. */
  discountCode: z
    .string()
    .trim()
    .max(32, "That code is not valid")
    .nullish()
    .transform((value) => (value ? value.toUpperCase() : null)),
  email: z.string().trim().toLowerCase().pipe(z.email("Enter a valid email address").max(254)),
  fullName: requiredText("your full name", 80),
  phone: z
    .string()
    .trim()
    .regex(/^\+?[0-9][0-9 ()-]{6,19}$/, "Enter a valid phone number"),
  addressLine1: requiredText("your street address", 120),
  addressLine2: z
    .string()
    .trim()
    .max(120, "Must be 120 characters or fewer")
    .nullish()
    .transform((value) => (value ? value : null)),
  city: requiredText("your city", 60),
  state: z.enum(NIGERIAN_STATES, "Choose a state"),
  deliveryMethod: deliveryMethodSchema,
});
export type CheckoutRequest = z.infer<typeof checkoutRequestSchema>;
export type CheckoutRequestRaw = z.input<typeof checkoutRequestSchema>;

// ---------------------------------------------------------------------------
// Orders
// ---------------------------------------------------------------------------

export const orderStatusSchema = z.enum(["PENDING_PAYMENT", "PAID", "PROCESSING", "SHIPPED", "DELIVERED", "CANCELLED"]);
export type OrderStatus = z.infer<typeof orderStatusSchema>;

export const ORDER_STATUS_LABEL: Record<OrderStatus, string> = {
  PENDING_PAYMENT: "Awaiting payment",
  PAID: "Paid",
  PROCESSING: "Processing",
  SHIPPED: "Shipped",
  DELIVERED: "Delivered",
  CANCELLED: "Cancelled",
};

export const orderItemSchema = z.object({
  productName: z.string(),
  productSlug: z.string(),
  optionName: z.string().nullable(),
  optionValue: z.string().nullable(),
  sku: z.string(),
  unitPriceMinor: z.number().int(),
  quantity: z.number().int(),
  lineTotalMinor: z.number().int(),
});
export type OrderItem = z.infer<typeof orderItemSchema>;

export const orderSchema = z.object({
  reference: z.string(),
  status: orderStatusSchema,
  email: z.string(),
  currency: z.string(),
  subtotalMinor: z.number().int(),
  /** Taken off by a discount code; 0 when none was used. */
  discountMinor: z.number().int(),
  discountCode: z.string().nullable(),
  deliveryMinor: z.number().int(),
  /** subtotal - discount + delivery. */
  totalMinor: z.number().int(),
  deliveryMethod: deliveryMethodSchema,
  shipping: z.object({
    name: z.string(),
    phone: z.string(),
    line1: z.string(),
    line2: z.string().nullable(),
    city: z.string(),
    state: z.string(),
  }),
  items: z.array(orderItemSchema),
  /** Set once the order has shipped. */
  trackingNumber: z.string().nullable(),
  /** Each status the order has reached, oldest first. Internal notes and staff names are not included. */
  timeline: z.array(z.object({ status: orderStatusSchema, at: z.iso.datetime() })),
  createdAt: z.iso.datetime(),
  paidAt: z.iso.datetime().nullable(),
});
export type Order = z.infer<typeof orderSchema>;

export const orderResponseSchema = z.object({ order: orderSchema });

/** Response to placing an order: the order, and where to send the browser to pay. */
export const checkoutResponseSchema = z.object({
  order: orderSchema,
  paymentUrl: z.string(),
});
export type CheckoutResponse = z.infer<typeof checkoutResponseSchema>;

// ---------------------------------------------------------------------------
// Payment confirmation
// ---------------------------------------------------------------------------

export const verifyPaymentRequestSchema = z.object({
  reference: z.string().trim().min(8).max(64).regex(/^[A-Za-z0-9_-]+$/),
});

/**
 * What the customer is told after returning from the payment page:
 *   paid     - the provider confirmed the payment
 *   pending  - no final answer yet; ask again shortly
 *   failed   - not completed; the order was cancelled and nothing is owed
 *   review   - money was received but the order could not be completed; support will refund it
 */
export const paymentOutcomeSchema = z.enum(["paid", "pending", "failed", "review"]);
export type PaymentOutcome = z.infer<typeof paymentOutcomeSchema>;

export const verifyPaymentResponseSchema = z.object({
  outcome: paymentOutcomeSchema,
  orderReference: z.string(),
});
export type VerifyPaymentResponse = z.infer<typeof verifyPaymentResponseSchema>;

// ---------------------------------------------------------------------------
// Simulated payment page (development and demo only)
// ---------------------------------------------------------------------------

export const simulatedPaymentSchema = z.object({
  reference: z.string(),
  amountMinor: z.number().int(),
  currency: z.string(),
  email: z.string(),
});
export const simulatedOutcomeRequestSchema = z.object({ outcome: z.enum(["success", "failure"]) });
export const simulatedOutcomeResponseSchema = z.object({ redirectUrl: z.string() });
