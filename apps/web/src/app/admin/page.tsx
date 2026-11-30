import {
  ANALYTICS_RANGES,
  DEFAULT_ANALYTICS_RANGE,
  adminOrderListSchema,
  analyticsSummarySchema,
  formatMoney,
  inventoryListSchema,
  relativeChange,
  type AnalyticsRange,
} from "@commercehub/contracts";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { LoadFailure, PageHeader } from "@/components/admin/AdminPage";
import { RevenueChart } from "@/components/admin/RevenueChart";
import { DateTime, OrderStatusBadge } from "@/components/orders/OrderStatusBadge";
import { PanelSkeleton } from "@/components/ui/StatePanel";
import { serverApiGet } from "@/lib/server/api";
import styles from "./overview.module.css";

export const metadata: Metadata = { title: "Overview" };

// Admin pages render only after the access check in the layout, so they are never instant.
// Every page under /admin needs this line (see the layout).
export const instant = false;

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default function AdminOverviewPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <>
      <PageHeader title="Overview" />
      <Suspense fallback={<PanelSkeleton label="Loading your store's figures" />}>
        <Overview searchParams={searchParams} />
      </Suspense>
    </>
  );
}

function parseRange(value: string | string[] | undefined): AnalyticsRange {
  const days = Number(Array.isArray(value) ? value[0] : value);
  return (ANALYTICS_RANGES as readonly number[]).includes(days) ? (days as AnalyticsRange) : DEFAULT_ANALYTICS_RANGE;
}

interface Delta {
  /** Signed text such as "+12%" or "−3 pts". */
  text: string;
  direction: "up" | "down" | "flat";
}

function percentDelta(current: number, previous: number): Delta | null {
  const change = relativeChange(current, previous);
  if (change === null) return null;
  const percent = Math.round(change * 100);
  if (percent === 0) return { text: "No change", direction: "flat" };
  return { text: `${percent > 0 ? "+" : "−"}${Math.abs(percent)}%`, direction: percent > 0 ? "up" : "down" };
}

function pointsDelta(current: number | null, previous: number | null): Delta | null {
  if (current === null || previous === null) return null;
  const points = Math.round((current - previous) * 100);
  if (points === 0) return { text: "No change", direction: "flat" };
  return { text: `${points > 0 ? "+" : "−"}${Math.abs(points)} pts`, direction: points > 0 ? "up" : "down" };
}

interface StatTileProps {
  label: string;
  value: string;
  delta: Delta | null;
  comparison: string;
  hint?: string;
}

/** A headline figure with its change against the previous period. For all four, up is good. */
function StatTile({ label, value, delta, comparison, hint }: StatTileProps) {
  const tone = delta?.direction === "up" ? styles.up : delta?.direction === "down" ? styles.down : styles.flat;
  const arrow = delta?.direction === "up" ? "▲" : delta?.direction === "down" ? "▼" : "";
  return (
    <div className={styles.tile}>
      <p className={styles.tileLabel}>{label}</p>
      <p className={styles.tileValue}>{value}</p>
      <p className={styles.tileDelta}>
        {delta ? (
          <>
            <span className={tone}>
              {arrow ? <span aria-hidden="true">{arrow} </span> : null}
              {delta.text}
            </span>{" "}
            {comparison}
          </>
        ) : (
          <span>No earlier figures to compare</span>
        )}
      </p>
      {hint ? <p className={styles.tileHint}>{hint}</p> : null}
    </div>
  );
}

function Card({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className={styles.card} aria-label={title}>
      <div className={styles.cardHead}>
        <h2 className={styles.cardTitle}>{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

async function Overview({ searchParams }: { searchParams: SearchParams }) {
  const days = parseRange((await searchParams).days);

  const [summary, recent, lowStock] = await Promise.all([
    serverApiGet(`/admin/analytics/summary?days=${days}`, analyticsSummarySchema),
    serverApiGet("/admin/orders?pageSize=5", adminOrderListSchema),
    serverApiGet("/admin/inventory?lowStock=true&pageSize=5", inventoryListSchema),
  ]);
  if (!summary.ok) return <LoadFailure reason={summary.reason} retryHref="/admin" what="overview" />;

  const { current, previous, currency, daily, topProducts, attention } = summary.data;
  const comparison = `vs previous ${days} days`;
  const money = (minor: number) => formatMoney(minor, currency);

  const tasks = [
    { count: attention.toProcess, label: "to process", href: "/admin/orders?status=PAID" },
    { count: attention.toShip, label: "to ship", href: "/admin/orders?status=PROCESSING" },
    { count: attention.refundsDue, label: attention.refundsDue === 1 ? "refund to issue" : "refunds to issue", href: "/admin/orders?status=CANCELLED" },
    { count: attention.lowStock, label: "low on stock", href: "/admin/inventory?lowStock=true" },
  ].filter((task) => task.count > 0);

  return (
    <div className={styles.page}>
      {/* One filter row above everything it scopes: tiles, chart and best sellers share this period. */}
      <nav aria-label="Reporting period" className={styles.ranges}>
        {ANALYTICS_RANGES.map((range) => (
          <Link
            key={range}
            href={range === DEFAULT_ANALYTICS_RANGE ? "/admin" : `/admin?days=${range}`}
            className={styles.range}
            aria-current={range === days ? "true" : undefined}
          >
            Last {range} days
          </Link>
        ))}
      </nav>

      <div className={styles.tiles}>
        <StatTile
          label="Revenue"
          value={money(current.revenueMinor)}
          delta={percentDelta(current.revenueMinor, previous.revenueMinor)}
          comparison={comparison}
        />
        <StatTile
          label="Paid orders"
          value={String(current.paidOrders)}
          delta={percentDelta(current.paidOrders, previous.paidOrders)}
          comparison={comparison}
          hint={current.unitsSold === 1 ? "1 item sold" : `${current.unitsSold} items sold`}
        />
        <StatTile
          label="Average order"
          value={current.averageOrderMinor === null ? "—" : money(current.averageOrderMinor)}
          delta={
            current.averageOrderMinor !== null && previous.averageOrderMinor !== null
              ? percentDelta(current.averageOrderMinor, previous.averageOrderMinor)
              : null
          }
          comparison={comparison}
        />
        <StatTile
          label="Checkout completion"
          value={current.checkoutCompletion === null ? "—" : `${Math.round(current.checkoutCompletion * 100)}%`}
          delta={pointsDelta(current.checkoutCompletion, previous.checkoutCompletion)}
          comparison={comparison}
          hint={`${current.checkoutsStarted} checkout${current.checkoutsStarted === 1 ? "" : "s"} started`}
        />
      </div>

      <Card title="Revenue by day">
        <p className={styles.muted}>Paid orders only, by the day payment was confirmed.</p>
        <RevenueChart daily={daily} currency={currency} />
      </Card>

      <div className={styles.columns}>
        <Card title="Needs your attention">
          {tasks.length === 0 ? (
            <p className={styles.muted}>Nothing is waiting on you right now.</p>
          ) : (
            <ul className={styles.list}>
              {tasks.map((task) => (
                <li key={task.label}>
                  <Link href={task.href} className={styles.task}>
                    <span className={styles.taskCount}>{task.count}</span> {task.label}
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card title="Best sellers">
          {topProducts.length === 0 ? (
            <p className={styles.muted}>No sales in this period yet.</p>
          ) : (
            <ol className={styles.list}>
              {topProducts.map((product) => (
                <li key={product.productName} className={styles.row}>
                  <span>{product.productName}</span>
                  <span className={styles.rowMeta}>
                    {product.unitsSold} sold · {money(product.revenueMinor)}
                  </span>
                </li>
              ))}
            </ol>
          )}
        </Card>
      </div>

      <div className={styles.columns}>
        <Card title="Recent orders" action={<Link href="/admin/orders" className={styles.viewAll}>View all</Link>}>
          {!recent.ok ? (
            <p className={styles.muted}>Recent orders could not be loaded.</p>
          ) : recent.data.items.length === 0 ? (
            <p className={styles.muted}>No orders yet.</p>
          ) : (
            <ul className={styles.list}>
              {recent.data.items.map((order) => (
                <li key={order.reference} className={styles.row}>
                  <span>
                    <Link href={`/admin/orders/${order.reference}`} className={styles.link}>
                      {order.reference}
                    </Link>
                    <span className={styles.rowMeta}>
                      {" "}
                      · {order.customerName} · <DateTime value={order.createdAt} dateOnly />
                    </span>
                  </span>
                  <span className={styles.rowEnd}>
                    <OrderStatusBadge status={order.status} />
                    <span className={styles.amount}>{money(order.totalMinor)}</span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card title="Low stock" action={<Link href="/admin/inventory?lowStock=true" className={styles.viewAll}>View all</Link>}>
          {!lowStock.ok ? (
            <p className={styles.muted}>Stock levels could not be loaded.</p>
          ) : lowStock.data.items.length === 0 ? (
            <p className={styles.muted}>Every item is above its low-stock level.</p>
          ) : (
            <ul className={styles.list}>
              {lowStock.data.items.map((item) => (
                <li key={item.variantId} className={styles.row}>
                  <span>
                    <Link href={`/admin/inventory/${item.variantId}`} className={styles.link}>
                      {item.productName}
                    </Link>
                    {item.optionValue ? <span className={styles.rowMeta}> · {item.optionValue}</span> : null}
                  </span>
                  <span className={styles.low}>
                    {item.stockOnHand === 0 ? "Out of stock" : `Only ${item.stockOnHand} left`}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}
