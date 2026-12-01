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
import Image from "next/image";
import Link from "next/link";
import { Suspense, type ComponentType, type ReactNode, type SVGProps } from "react";
import { LoadFailure, PageHeader } from "@/components/admin/AdminPage";
import { attentionTasks } from "@/components/admin/AdminTopControls";
import { RangeSelect } from "@/components/admin/RangeSelect";
import { RevenueChart } from "@/components/admin/RevenueChart";
import { OrderStatusBadge } from "@/components/orders/OrderStatusBadge";
import { ArrowRightIcon, BoxIcon, ChartIcon, StoreBagIcon, UsersIcon } from "@/components/icons";
import { PanelSkeleton } from "@/components/ui/StatePanel";
import { serverApiGet } from "@/lib/server/api";
import styles from "./overview.module.css";

export const metadata: Metadata = { title: "Dashboard" };

// Admin pages render only after the access check in the layout, so they are never instant.
// Every page under /admin needs this line (see the layout).
export const instant = false;

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default function AdminOverviewPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <>
      <PageHeader title="Dashboard" />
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

/** A rate that is usually a few percent: shown to one decimal place, and its change in tenths of a point. */
function ratePointsDelta(current: number | null, previous: number | null): Delta | null {
  if (current === null || previous === null) return null;
  const points = Math.round((current - previous) * 1000) / 10;
  if (points === 0) return { text: "No change", direction: "flat" };
  return { text: `${points > 0 ? "+" : "−"}${Math.abs(points).toFixed(1)} pp`, direction: points > 0 ? "up" : "down" };
}

interface StatTileProps {
  icon: ComponentType<SVGProps<SVGSVGElement>>;
  label: string;
  value: string;
  delta: Delta | null;
  comparison: string;
  hint?: string;
}

/** A headline figure with its change against the previous period. For all four, up is good. */
function StatTile({ icon: TileIcon, label, value, delta, comparison, hint }: StatTileProps) {
  const tone = delta?.direction === "up" ? styles.up : delta?.direction === "down" ? styles.down : styles.flat;
  const arrow = delta?.direction === "up" ? "▲" : delta?.direction === "down" ? "▼" : "";
  return (
    <div className={styles.tile}>
      <TileIcon width={24} height={24} className={styles.tileIcon} />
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

  const { current, previous, currency, daily, previousDaily, topProducts, attention } = summary.data;
  const comparison = `vs previous ${days} days`;
  const money = (minor: number) => formatMoney(minor, currency);
  // Headline figures drop the kobo when there are none, so a large amount fits its tile.
  const headline = (minor: number) => money(minor).replace(/\.00$/, "");

  const tasks = attentionTasks(attention);

  return (
    <div className={styles.page}>
      {/* One filter above everything it scopes: tiles, chart and best sellers share this period. */}
      <div className={styles.overviewHead}>
        <h2 className={styles.overviewTitle}>Overview</h2>
        <RangeSelect value={days} options={[...ANALYTICS_RANGES]} defaultValue={DEFAULT_ANALYTICS_RANGE} />
      </div>

      <div className={styles.tiles}>
        <StatTile
          icon={ChartIcon}
          label="Revenue"
          value={headline(current.revenueMinor)}
          delta={percentDelta(current.revenueMinor, previous.revenueMinor)}
          comparison={comparison}
        />
        <StatTile
          icon={StoreBagIcon}
          label="Orders"
          value={String(current.paidOrders)}
          delta={percentDelta(current.paidOrders, previous.paidOrders)}
          comparison={comparison}
          hint={`Paid orders. ${current.unitsSold === 1 ? "1 item sold" : `${current.unitsSold} items sold`}`}
        />
        <StatTile
          icon={UsersIcon}
          label="Conversion"
          value={current.conversion === null ? "—" : `${(current.conversion * 100).toFixed(1)}%`}
          delta={ratePointsDelta(current.conversion, previous.conversion)}
          comparison={comparison}
          hint={`${current.paidOrders} paid of ${current.visits} visit${current.visits === 1 ? "" : "s"}`}
        />
        <StatTile
          icon={BoxIcon}
          label="AOV"
          value={current.averageOrderMinor === null ? "—" : headline(current.averageOrderMinor)}
          delta={
            current.averageOrderMinor !== null && previous.averageOrderMinor !== null
              ? percentDelta(current.averageOrderMinor, previous.averageOrderMinor)
              : null
          }
          comparison={comparison}
          hint="Average order value"
        />
      </div>

      <Card title="Revenue Trend">
        <p className={styles.muted}>Paid orders only, by the day payment was confirmed.</p>
        <RevenueChart daily={daily} previous={previousDaily} currency={currency} />
      </Card>

      <div className={styles.split}>
        <Card title="Recent Orders" action={<ViewAll href="/admin/orders" what="orders" />}>
          {!recent.ok ? (
            <p className={styles.muted}>Recent orders could not be loaded.</p>
          ) : recent.data.items.length === 0 ? (
            <p className={styles.muted}>No orders yet.</p>
          ) : (
            <div className={styles.tableScroll}>
              <table className={styles.table}>
                <thead>
                  <tr>
                    <th scope="col">Order #</th>
                    <th scope="col">Customer</th>
                    <th scope="col" className={styles.numeric}>
                      Total
                    </th>
                    <th scope="col">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {recent.data.items.map((order) => (
                    <tr key={order.reference}>
                      <th scope="row">
                        <Link href={`/admin/orders/${order.reference}`} className={styles.link}>
                          {order.reference}
                        </Link>
                      </th>
                      <td>{order.customerName}</td>
                      <td className={`${styles.numeric} ${styles.amount}`}>{money(order.totalMinor)}</td>
                      <td>
                        <OrderStatusBadge status={order.status} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        <Card title="Low Stock" action={<ViewAll href="/admin/inventory?lowStock=true" what="low stock items" />}>
          {!lowStock.ok ? (
            <p className={styles.muted}>Stock levels could not be loaded.</p>
          ) : lowStock.data.items.length === 0 ? (
            <p className={styles.muted}>Every item is above its low-stock level.</p>
          ) : (
            <ul className={styles.list}>
              {lowStock.data.items.map((item) => (
                <li key={item.variantId} className={styles.stockRow}>
                  <span className={styles.thumb}>
                    {item.imageUrl ? <Image src={item.imageUrl} alt="" width={52} height={52} unoptimized className={styles.thumbImage} /> : null}
                  </span>
                  <span className={styles.stockText}>
                    <Link href={`/admin/inventory/${item.variantId}`} className={styles.stockName}>
                      {item.productName}
                      {item.optionValue ? <span className={styles.rowMeta}> · {item.optionValue}</span> : null}
                    </Link>
                    <span className={styles.low}>{item.stockOnHand === 0 ? "Out of stock" : `Only ${item.stockOnHand} left`}</span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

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
    </div>
  );
}

function ViewAll({ href, what }: { href: string; what: string }) {
  return (
    <Link href={href} className={styles.viewAll}>
      View All<span className="visually-hidden"> {what}</span> <ArrowRightIcon width={14} height={14} />
    </Link>
  );
}
