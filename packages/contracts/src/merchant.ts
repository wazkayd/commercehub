import { z } from "zod";
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from "./auth";
import { MAX_PRICE_MINOR } from "./money";
import { pageQuerySchema, paginatedSchema } from "./pagination";

// ---------------------------------------------------------------------------
// Customers
// ---------------------------------------------------------------------------

export const customerQuerySchema = pageQuerySchema.extend({
  /** Matches name or email, ignoring case. */
  q: z.string().trim().max(100).optional(),
});
export type CustomerQuery = z.infer<typeof customerQuerySchema>;

/** A registered customer with what they have bought. Guests are not listed: they have no account. */
export const customerSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  email: z.string(),
  joinedAt: z.iso.datetime(),
  /** Orders whose payment stands. */
  paidOrders: z.number().int(),
  /** Total of those orders. */
  spentMinor: z.number().int(),
  lastOrderAt: z.iso.datetime().nullable(),
});
export type Customer = z.infer<typeof customerSchema>;

export const customerListSchema = paginatedSchema(customerSchema).extend({ currency: z.string() });
export type CustomerList = z.infer<typeof customerListSchema>;

// ---------------------------------------------------------------------------
// Reports
// ---------------------------------------------------------------------------

export const MAX_REPORT_DAYS = 366;

const DAY_MS = 24 * 60 * 60 * 1000;

/** An inclusive range of calendar dates in the store's time zone. */
export const reportQuerySchema = z
  .object({ from: z.iso.date(), to: z.iso.date() })
  .refine((range) => range.from <= range.to, { path: ["to"], message: "The end date must not be before the start date" })
  .refine((range) => (Date.parse(range.to) - Date.parse(range.from)) / DAY_MS < MAX_REPORT_DAYS, {
    path: ["to"],
    message: `Choose a range of ${MAX_REPORT_DAYS} days or fewer`,
  });
export type ReportQuery = z.infer<typeof reportQuerySchema>;

const salesLine = z.object({ unitsSold: z.number().int(), revenueMinor: z.number().int() });

/**
 * Sales for a date range. As on the dashboard, only orders whose payment stands are counted,
 * on the day the payment was confirmed. Product and category revenue is the value of the
 * items themselves, before any order-level discount or delivery fee.
 */
export const salesReportSchema = z.object({
  from: z.iso.date(),
  to: z.iso.date(),
  currency: z.string(),
  timeZone: z.string(),
  totals: z.object({
    /** What customers paid: items, less discounts, plus delivery. */
    revenueMinor: z.number().int(),
    paidOrders: z.number().int(),
    unitsSold: z.number().int(),
    itemsMinor: z.number().int(),
    discountMinor: z.number().int(),
    deliveryMinor: z.number().int(),
  }),
  byDay: z.array(z.object({ date: z.iso.date(), revenueMinor: z.number().int(), paidOrders: z.number().int() })),
  byProduct: z.array(salesLine.extend({ productName: z.string() })),
  byCategory: z.array(salesLine.extend({ categoryName: z.string() })),
});
export type SalesReport = z.infer<typeof salesReportSchema>;

export const REPORT_EXPORTS = ["orders", "products", "inventory"] as const;
export type ReportExport = (typeof REPORT_EXPORTS)[number];

// ---------------------------------------------------------------------------
// Discount codes
// ---------------------------------------------------------------------------

export const discountTypeSchema = z.enum(["PERCENT", "FIXED"]);
export type DiscountType = z.infer<typeof discountTypeSchema>;

export const MAX_DISCOUNT_PERCENT = 90;
/** A discount never brings what the customer pays for items below this (₦100). */
export const MIN_ITEMS_PAYABLE_MINOR = 10_000;

/**
 * The amount a code takes off a subtotal: a percentage rounded down to a whole minor unit,
 * or a fixed amount, never leaving less than MIN_ITEMS_PAYABLE_MINOR to pay for the items.
 * The server and the browser both use this, but only the server's result is charged.
 */
export function computeDiscountMinor(type: DiscountType, value: number, subtotalMinor: number): number {
  const raw = type === "PERCENT" ? Math.floor((subtotalMinor * value) / 100) : value;
  return Math.max(0, Math.min(raw, subtotalMinor - MIN_ITEMS_PAYABLE_MINOR));
}

const optionalInstant = z.iso.datetime({ offset: true }).nullable().default(null);

export const discountInputSchema = z
  .object({
    code: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z0-9][A-Z0-9_-]{2,31}$/, "Use 3 to 32 letters, digits, hyphens or underscores"),
    description: z.string().trim().max(200, "Must be 200 characters or fewer").nullable().default(null),
    type: discountTypeSchema,
    /** A whole percentage (1 to 90), or an amount in minor units. */
    value: z.number().int().positive("Enter an amount above zero"),
    minSubtotalMinor: z.number().int().min(0).max(MAX_PRICE_MINOR).default(0),
    startsAt: optionalInstant,
    endsAt: optionalInstant,
    usageLimit: z.number().int().positive("Enter a limit above zero").max(1_000_000).nullable().default(null),
    isActive: z.boolean().default(true),
  })
  .superRefine((input, context) => {
    if (input.type === "PERCENT" && input.value > MAX_DISCOUNT_PERCENT) {
      context.addIssue({ code: "custom", path: ["value"], message: `A percentage discount can be at most ${MAX_DISCOUNT_PERCENT}%` });
    }
    if (input.type === "FIXED" && input.value > MAX_PRICE_MINOR) {
      context.addIssue({ code: "custom", path: ["value"], message: "That amount is too large" });
    }
    if (input.startsAt && input.endsAt && Date.parse(input.endsAt) <= Date.parse(input.startsAt)) {
      context.addIssue({ code: "custom", path: ["endsAt"], message: "The end must be after the start" });
    }
  });
export type DiscountInput = z.infer<typeof discountInputSchema>;

/** Why a code can or cannot be used right now. */
export const discountStateSchema = z.enum(["active", "scheduled", "expired", "used_up", "paused"]);
export type DiscountState = z.infer<typeof discountStateSchema>;

export const DISCOUNT_STATE_LABEL: Record<DiscountState, string> = {
  active: "Active",
  scheduled: "Scheduled",
  expired: "Expired",
  used_up: "Used up",
  paused: "Paused",
};

export const discountSchema = z.object({
  id: z.uuid(),
  code: z.string(),
  description: z.string().nullable(),
  type: discountTypeSchema,
  value: z.number().int(),
  minSubtotalMinor: z.number().int(),
  startsAt: z.iso.datetime().nullable(),
  endsAt: z.iso.datetime().nullable(),
  usageLimit: z.number().int().nullable(),
  /** Orders holding a use of the code: placed and not abandoned. */
  timesUsed: z.number().int(),
  isActive: z.boolean(),
  state: discountStateSchema,
  createdAt: z.iso.datetime(),
});
export type Discount = z.infer<typeof discountSchema>;

export const discountListSchema = z.object({ items: z.array(discountSchema), currency: z.string() });
export const discountResponseSchema = z.object({ discount: discountSchema });

/** "10% off" or "₦2,000 off": the same wording wherever a code is shown. */
export function describeDiscount(type: DiscountType, value: number, formatAmount: (minor: number) => string): string {
  return type === "PERCENT" ? `${value}% off` : `${formatAmount(value)} off`;
}

// ---- At checkout ----

export const applyDiscountRequestSchema = z.object({
  code: z.string().trim().min(1, "Enter a code").max(32, "That code is not valid"),
});

/** A code checked against the customer's current cart. The amount is confirmed again when the order is placed. */
export const appliedDiscountSchema = z.object({
  code: z.string(),
  type: discountTypeSchema,
  value: z.number().int(),
  discountMinor: z.number().int(),
});
export type AppliedDiscount = z.infer<typeof appliedDiscountSchema>;

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

export const accountUpdateSchema = z.object({
  name: z.string().trim().min(1, "Enter your name").max(80, "Name must be 80 characters or fewer"),
});

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, "Enter your current password").max(PASSWORD_MAX_LENGTH),
    newPassword: z
      .string()
      .min(PASSWORD_MIN_LENGTH, `Password must be at least ${PASSWORD_MIN_LENGTH} characters`)
      .max(PASSWORD_MAX_LENGTH, `Password must be ${PASSWORD_MAX_LENGTH} characters or fewer`),
  })
  .refine((input) => input.newPassword !== input.currentPassword, {
    path: ["newPassword"],
    message: "Choose a password different from your current one",
  });

/** How the store is configured. Read-only: these come from the deployment's settings, not the database. */
export const storeInfoSchema = z.object({
  currency: z.string(),
  timeZone: z.string(),
  /** "simulated" takes no money at all; "paystack_test" uses Paystack's test mode. Live payments are refused. */
  paymentMode: z.enum(["simulated", "paystack_test"]),
  paymentWindowMinutes: z.number().int(),
  delivery: z.array(
    z.object({ label: z.string(), estimate: z.string(), feeMinor: z.number().int(), freeFromMinor: z.number().int().nullable() }),
  ),
});
export type StoreInfo = z.infer<typeof storeInfoSchema>;
