import { z } from "zod";

/** Reporting periods the Overview offers, in days ending today. */
export const ANALYTICS_RANGES = [7, 30, 90] as const;
export type AnalyticsRange = (typeof ANALYTICS_RANGES)[number];
export const DEFAULT_ANALYTICS_RANGE: AnalyticsRange = 30;

export const analyticsQuerySchema = z.object({
  days: z.coerce
    .number()
    .refine((value): value is AnalyticsRange => (ANALYTICS_RANGES as readonly number[]).includes(value), "Choose 7, 30 or 90 days")
    .default(DEFAULT_ANALYTICS_RANGE),
});

/**
 * Totals for one period. "Paid" means the provider confirmed payment and the order was not
 * later cancelled, so these figures are money the store has actually kept.
 */
export const periodTotalsSchema = z.object({
  revenueMinor: z.number().int(),
  paidOrders: z.number().int(),
  unitsSold: z.number().int(),
  /** Revenue divided by paid orders; null when there were none. */
  averageOrderMinor: z.number().int().nullable(),
  /** Checkouts started in the period, whatever became of them. */
  checkoutsStarted: z.number().int(),
  /** Share of those checkouts whose payment completed, 0 to 1; null when none were started. */
  checkoutCompletion: z.number().min(0).max(1).nullable(),
  /** Storefront visits: one per browser session, counted without identifying anyone. */
  visits: z.number().int(),
  /** Paid orders divided by visits, 0 to 1; null when there were no visits to divide by. */
  conversion: z.number().min(0).nullable(),
});
export type PeriodTotals = z.infer<typeof periodTotalsSchema>;

/** Work waiting on the merchant right now. Also drives the count beside "Orders" in the sidebar. */
export const attentionSchema = z.object({
  toProcess: z.number().int(),
  toShip: z.number().int(),
  refundsDue: z.number().int(),
  lowStock: z.number().int(),
});
export type Attention = z.infer<typeof attentionSchema>;

export const analyticsSummarySchema = z.object({
  days: z.number().int(),
  currency: z.string(),
  /** IANA time zone the days are cut in. */
  timeZone: z.string(),
  current: periodTotalsSchema,
  /** The same number of days immediately before, for comparison. */
  previous: periodTotalsSchema,
  /** One entry per calendar day of the current period, oldest first, with zero-revenue days included. */
  daily: z.array(
    z.object({
      /** Calendar date in the store's time zone, YYYY-MM-DD. */
      date: z.iso.date(),
      revenueMinor: z.number().int(),
      paidOrders: z.number().int(),
    }),
  ),
  /** The same days of the previous period, oldest first, for drawing the comparison line. */
  previousDaily: z.array(z.object({ date: z.iso.date(), revenueMinor: z.number().int() })),
  topProducts: z.array(
    z.object({
      productName: z.string(),
      unitsSold: z.number().int(),
      revenueMinor: z.number().int(),
    }),
  ),
  /** Work waiting on the merchant right now, independent of the reporting period. */
  attention: attentionSchema,
});
export type AnalyticsSummary = z.infer<typeof analyticsSummarySchema>;

/** Fractional change from `previous` to `current`; null when there is no baseline to compare with. */
export function relativeChange(current: number, previous: number): number | null {
  if (previous === 0) return null;
  return (current - previous) / previous;
}
