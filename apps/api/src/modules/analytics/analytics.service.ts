import type { AnalyticsRange, AnalyticsSummary, Attention, PeriodTotals } from "@commercehub/contracts";
import type { PrismaClient } from "../../lib/prisma";

interface AnalyticsOptions {
  currency: string;
  /** Days are cut at midnight in this zone, so "today" matches the merchant's calendar. */
  timeZone: string;
  now?: () => Date;
}

interface DailyRow {
  day: string;
  revenue: bigint;
  paid_orders: bigint;
  units: bigint;
  started: bigint;
  completed: bigint;
  visits: bigint;
}

function totals(rows: DailyRow[]): PeriodTotals {
  const sum = (pick: (row: DailyRow) => bigint) => rows.reduce((total, row) => total + Number(pick(row)), 0);
  const revenueMinor = sum((row) => row.revenue);
  const paidOrders = sum((row) => row.paid_orders);
  const checkoutsStarted = sum((row) => row.started);
  const visits = sum((row) => row.visits);
  return {
    revenueMinor,
    paidOrders,
    unitsSold: sum((row) => row.units),
    averageOrderMinor: paidOrders > 0 ? Math.round(revenueMinor / paidOrders) : null,
    checkoutsStarted,
    checkoutCompletion: checkoutsStarted > 0 ? sum((row) => row.completed) / checkoutsStarted : null,
    visits,
    conversion: visits > 0 ? paidOrders / visits : null,
  };
}

export function createAnalyticsService(db: PrismaClient, options: AnalyticsOptions) {
  const now = options.now ?? (() => new Date());
  const { timeZone } = options;

  /** Work waiting on the merchant right now, whatever period is being reported. */
  async function attention(): Promise<Attention> {
    const [toProcess, toShip, refundsDue, lowStock] = await Promise.all([
      db.order.count({ where: { status: "PAID" } }),
      db.order.count({ where: { status: "PROCESSING" } }),
      db.payment.count({ where: { status: "REFUND_DUE" } }),
      db.$queryRaw<Array<{ total: bigint }>>`
        SELECT COUNT(*) AS total
        FROM product_variants v JOIN products p ON p.id = v.product_id
        WHERE v.is_active AND p.status = 'ACTIVE' AND v.stock_on_hand <= v.low_stock_threshold
      `,
    ]);
    return { toProcess, toShip, refundsDue, lowStock: Number(lowStock[0]?.total ?? 0) };
  }

  return {
    attention,

    /** Counts one storefront visit. Nothing about the visitor is stored. */
    async recordVisit(): Promise<void> {
      await db.visit.create({ data: { createdAt: now() } });
    },

    /**
     * Sales figures for the last `days` days and the `days` before them.
     *
     * Revenue counts an order on the day its payment was confirmed, and only while that
     * payment still stands: an unpaid, failed or refunded order contributes nothing.
     * Every figure is computed from orders and payments on request; nothing is estimated.
     */
    async summary(days: AnalyticsRange): Promise<AnalyticsSummary> {
      const at = now();

      // One row per calendar day across both periods, so days without sales are present as zeros.
      const rows = await db.$queryRaw<DailyRow[]>`
        WITH bounds AS (
          SELECT (${at}::timestamptz AT TIME ZONE ${timeZone})::date AS today
        ),
        days AS (
          SELECT generate_series(today - ${days * 2 - 1}::int, today, interval '1 day')::date AS day FROM bounds
        ),
        paid AS (
          SELECT (o.paid_at AT TIME ZONE ${timeZone})::date AS day,
                 SUM(o.total_minor) AS revenue,
                 COUNT(*) AS paid_orders,
                 SUM((SELECT COALESCE(SUM(i.quantity), 0) FROM order_items i WHERE i.order_id = o.id)) AS units
          FROM orders o
          JOIN payments p ON p.order_id = o.id
          WHERE p.status = 'SUCCEEDED' AND o.paid_at IS NOT NULL
          GROUP BY 1
        ),
        started AS (
          SELECT (o.created_at AT TIME ZONE ${timeZone})::date AS day,
                 COUNT(*) AS started,
                 COUNT(*) FILTER (WHERE p.status IN ('SUCCEEDED', 'REFUND_DUE')) AS completed
          FROM orders o
          LEFT JOIN payments p ON p.order_id = o.id
          GROUP BY 1
        ),
        visited AS (
          SELECT (v.created_at AT TIME ZONE ${timeZone})::date AS day, COUNT(*) AS visits
          FROM visits v
          GROUP BY 1
        )
        SELECT d.day::text AS day,
               COALESCE(paid.revenue, 0)::bigint AS revenue,
               COALESCE(paid.paid_orders, 0)::bigint AS paid_orders,
               COALESCE(paid.units, 0)::bigint AS units,
               COALESCE(started.started, 0)::bigint AS started,
               COALESCE(started.completed, 0)::bigint AS completed,
               COALESCE(visited.visits, 0)::bigint AS visits
        FROM days d
        LEFT JOIN paid ON paid.day = d.day
        LEFT JOIN started ON started.day = d.day
        LEFT JOIN visited ON visited.day = d.day
        ORDER BY d.day
      `;

      const previousRows = rows.slice(0, days);
      const currentRows = rows.slice(days);
      const firstDay = currentRows[0]?.day;

      const [topProducts, waiting] = await Promise.all([
        firstDay
          ? db.$queryRaw<Array<{ product_name: string; units: bigint; revenue: bigint }>>`
              SELECT i.product_name, SUM(i.quantity) AS units, SUM(i.line_total_minor) AS revenue
              FROM order_items i
              JOIN orders o ON o.id = i.order_id
              JOIN payments p ON p.order_id = o.id
              WHERE p.status = 'SUCCEEDED'
                AND (o.paid_at AT TIME ZONE ${timeZone})::date >= ${firstDay}::date
              GROUP BY i.product_name
              ORDER BY units DESC, revenue DESC, i.product_name ASC
              LIMIT 5
            `
          : Promise.resolve([]),
        attention(),
      ]);

      return {
        days,
        currency: options.currency,
        timeZone,
        current: totals(currentRows),
        previous: totals(previousRows),
        daily: currentRows.map((row) => ({
          date: row.day,
          revenueMinor: Number(row.revenue),
          paidOrders: Number(row.paid_orders),
        })),
        previousDaily: previousRows.map((row) => ({ date: row.day, revenueMinor: Number(row.revenue) })),
        topProducts: topProducts.map((row) => ({
          productName: row.product_name,
          unitsSold: Number(row.units),
          revenueMinor: Number(row.revenue),
        })),
        attention: waiting,
      };
    },
  };
}

export type AnalyticsService = ReturnType<typeof createAnalyticsService>;
