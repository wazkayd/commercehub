import {
  ANALYTICS_RANGES,
  DEFAULT_ANALYTICS_RANGE,
  analyticsSummarySchema,
  formatMoney,
  type AnalyticsRange,
  type PeriodTotals,
} from "@commercehub/contracts";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { LoadFailure, PageHeader } from "@/components/admin/AdminPage";
import styles from "@/components/admin/panels.module.css";
import { RangeSelect } from "@/components/admin/RangeSelect";
import { RevenueChart } from "@/components/admin/RevenueChart";
import { PanelSkeleton } from "@/components/ui/StatePanel";
import { serverApiGet } from "@/lib/server/api";

export const metadata: Metadata = { title: "Analytics" };
export const instant = false;

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default function AnalyticsPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <>
      <PageHeader title="Analytics" />
      <Suspense fallback={<PanelSkeleton label="Loading analytics" />}>
        <Analytics searchParams={searchParams} />
      </Suspense>
    </>
  );
}

function parseRange(value: string | string[] | undefined): AnalyticsRange {
  const days = Number(Array.isArray(value) ? value[0] : value);
  return (ANALYTICS_RANGES as readonly number[]).includes(days) ? (days as AnalyticsRange) : DEFAULT_ANALYTICS_RANGE;
}

const percent = (value: number | null, digits = 0) => (value === null ? "—" : `${(value * 100).toFixed(digits)}%`);

async function Analytics({ searchParams }: { searchParams: SearchParams }) {
  const days = parseRange((await searchParams).days);
  const summary = await serverApiGet(`/admin/analytics/summary?days=${days}`, analyticsSummarySchema);
  if (!summary.ok) return <LoadFailure reason={summary.reason} retryHref="/admin/analytics" what="page" />;

  const { current, previous, currency, daily, previousDaily, topProducts, timeZone } = summary.data;
  const money = (minor: number | null) => (minor === null ? "—" : formatMoney(minor, currency));

  // The path from a visit to a paid order, each step with the one before it for scale.
  const funnel = [
    { step: "Visits", now: current.visits, before: previous.visits, note: "Browser sessions that opened the store" },
    { step: "Checkouts started", now: current.checkoutsStarted, before: previous.checkoutsStarted, note: "Orders placed, paid or not" },
    { step: "Paid orders", now: current.paidOrders, before: previous.paidOrders, note: "Payment confirmed and kept" },
  ];

  const rows: Array<{ label: string; value: (totals: PeriodTotals) => string }> = [
    { label: "Revenue", value: (totals) => money(totals.revenueMinor) },
    { label: "Paid orders", value: (totals) => String(totals.paidOrders) },
    { label: "Items sold", value: (totals) => String(totals.unitsSold) },
    { label: "Average order value", value: (totals) => money(totals.averageOrderMinor) },
    { label: "Visits", value: (totals) => String(totals.visits) },
    { label: "Conversion (paid orders ÷ visits)", value: (totals) => percent(totals.conversion, 1) },
    { label: "Checkout completion", value: (totals) => percent(totals.checkoutCompletion) },
  ];

  return (
    <div className={styles.page}>
      <div className={styles.cardHead}>
        <p className={styles.intro}>
          Every figure is calculated from orders, payments and visits when you open this page. Days are cut at midnight in{" "}
          {timeZone}. For date ranges of your choosing and downloads, see <Link href="/admin/reports">Reports</Link>.
        </p>
        <RangeSelect value={days} options={[...ANALYTICS_RANGES]} defaultValue={DEFAULT_ANALYTICS_RANGE} basePath="/admin/analytics" />
      </div>

      <div className={styles.tiles}>
        {funnel.map((item) => (
          <div key={item.step} className={styles.tile}>
            <p className={styles.tileLabel}>{item.step}</p>
            <p className={styles.tileValue}>{item.now}</p>
            <p className={styles.tileHint}>
              {item.before} in the previous {days} days. {item.note}.
            </p>
          </div>
        ))}
        <div className={styles.tile}>
          <p className={styles.tileLabel}>Conversion</p>
          <p className={styles.tileValue}>{percent(current.conversion, 1)}</p>
          <p className={styles.tileHint}>
            {percent(previous.conversion, 1)} in the previous {days} days. Paid orders divided by visits.
          </p>
        </div>
      </div>

      <section className={styles.card} aria-labelledby="trend-title">
        <h2 id="trend-title" className={styles.cardTitle}>
          Revenue Trend
        </h2>
        <RevenueChart daily={daily} previous={previousDaily} currency={currency} />
      </section>

      <div className={styles.columns}>
        <section className={styles.card} aria-labelledby="compare-title">
          <h2 id="compare-title" className={styles.cardTitle}>
            This period and the last
          </h2>
          <div className={styles.scroll}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th scope="col">Measure</th>
                  <th scope="col" className={styles.numeric}>
                    Last {days} days
                  </th>
                  <th scope="col" className={styles.numeric}>
                    Previous {days} days
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.label}>
                    <th scope="row">{row.label}</th>
                    <td className={styles.numeric}>{row.value(current)}</td>
                    <td className={styles.numeric}>{row.value(previous)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className={styles.card} aria-labelledby="best-title">
          <h2 id="best-title" className={styles.cardTitle}>
            Best sellers
          </h2>
          {topProducts.length === 0 ? (
            <p className={styles.muted}>No sales in this period yet.</p>
          ) : (
            <div className={styles.scroll}>
              <table className={styles.table}>
                <thead>
                  <tr>
                    <th scope="col">Product</th>
                    <th scope="col" className={styles.numeric}>
                      Sold
                    </th>
                    <th scope="col" className={styles.numeric}>
                      Revenue
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {topProducts.map((product) => (
                    <tr key={product.productName}>
                      <th scope="row">{product.productName}</th>
                      <td className={styles.numeric}>{product.unitsSold}</td>
                      <td className={styles.numeric}>{money(product.revenueMinor)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
