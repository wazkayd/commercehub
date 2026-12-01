import { formatMoney, reportQuerySchema, salesReportSchema } from "@commercehub/contracts";
import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { LoadFailure, PageHeader } from "@/components/admin/AdminPage";
import styles from "@/components/admin/panels.module.css";
import { ReportIcon } from "@/components/icons";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { PanelSkeleton } from "@/components/ui/StatePanel";
import { TextField } from "@/components/ui/TextField";
import { formatCalendarDate } from "@/lib/chart-scale";
import { serverApiGet } from "@/lib/server/api";

export const metadata: Metadata = { title: "Reports" };
export const instant = false;

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default function ReportsPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <>
      <PageHeader title="Reports" />
      <Suspense fallback={<PanelSkeleton label="Loading the report" />}>
        <Report searchParams={searchParams} />
      </Suspense>
    </>
  );
}

const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);

/** Today's date in the store's time zone, as YYYY-MM-DD, moved back by `daysAgo`. */
function storeDate(daysAgo: number): string {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Lagos" }).format(new Date());
  const date = new Date(`${today}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() - daysAgo);
  return date.toISOString().slice(0, 10);
}

const EXPORTS = [
  { kind: "orders", label: "Orders", detail: "One row per paid order" },
  { kind: "products", label: "Sales by product", detail: "Units and item revenue" },
  { kind: "inventory", label: "Inventory", detail: "Stock on hand right now" },
] as const;

async function Report({ searchParams }: { searchParams: SearchParams }) {
  const raw = await searchParams;
  // The default range ends today, so this page is always rendered for the request, never ahead of time.
  await connection();
  const fallback = { from: storeDate(29), to: storeDate(0) };
  const asked = { from: first(raw.from) ?? fallback.from, to: first(raw.to) ?? fallback.to };
  const parsed = reportQuerySchema.safeParse(asked);
  const range = parsed.success ? parsed.data : fallback;
  const problem = parsed.success ? null : (parsed.error.issues[0]?.message ?? "Choose a valid date range");

  const query = new URLSearchParams(range).toString();
  const result = await serverApiGet(`/admin/reports/sales?${query}`, salesReportSchema);
  if (!result.ok) return <LoadFailure reason={result.reason} retryHref="/admin/reports" what="report" />;

  const { totals, byCategory, byProduct, byDay, currency, timeZone } = result.data;
  const money = (minor: number) => formatMoney(minor, currency);
  const period = `${formatCalendarDate(range.from, "full")} to ${formatCalendarDate(range.to, "full")}`;

  return (
    <div className={styles.page}>
      <form action="/admin/reports" className={styles.rangeForm} aria-label="Report dates">
        <TextField label="From" name="from" type="date" defaultValue={range.from} max={storeDate(0)} required />
        <TextField label="To" name="to" type="date" defaultValue={range.to} max={storeDate(0)} required />
        <Button type="submit" variant="secondary">
          Show report
        </Button>
      </form>
      {problem ? <Alert tone="warning">{problem}. Showing the last 30 days instead.</Alert> : null}

      <p className={styles.intro}>
        Sales from {period}. An order counts on the day its payment was confirmed ({timeZone}), and only while that payment stands.
      </p>

      <div className={styles.tiles}>
        <div className={styles.tile}>
          <p className={styles.tileLabel}>Revenue</p>
          <p className={styles.tileValue}>{money(totals.revenueMinor)}</p>
          <p className={styles.tileHint}>What customers paid</p>
        </div>
        <div className={styles.tile}>
          <p className={styles.tileLabel}>Paid orders</p>
          <p className={styles.tileValue}>{totals.paidOrders}</p>
          <p className={styles.tileHint}>{totals.unitsSold === 1 ? "1 item sold" : `${totals.unitsSold} items sold`}</p>
        </div>
        <div className={styles.tile}>
          <p className={styles.tileLabel}>Discounts given</p>
          <p className={styles.tileValue}>{money(totals.discountMinor)}</p>
          <p className={styles.tileHint}>Taken off by discount codes</p>
        </div>
        <div className={styles.tile}>
          <p className={styles.tileLabel}>Delivery charged</p>
          <p className={styles.tileValue}>{money(totals.deliveryMinor)}</p>
          <p className={styles.tileHint}>Included in revenue</p>
        </div>
      </div>

      <section className={styles.card} aria-labelledby="downloads-title">
        <h2 id="downloads-title" className={styles.cardTitle}>
          Download as CSV
        </h2>
        <p className={styles.muted}>Files open in Excel, Google Sheets or Numbers. Orders and sales cover the dates above.</p>
        <ul className={styles.downloads}>
          {EXPORTS.map((file) => (
            <li key={file.kind}>
              {/* A plain link: the browser downloads the file the API sends as an attachment. */}
              <a href={`/api/admin/reports/export/${file.kind}.csv?${query}`} className={styles.download} download>
                <ReportIcon width={18} height={18} />
                <span>
                  {file.label}
                  <span className="visually-hidden"> (CSV). {file.detail}</span>
                </span>
              </a>
            </li>
          ))}
        </ul>
      </section>

      <div className={styles.columns}>
        <SalesTable title="Sales by category" firstColumn="Category" rows={byCategory.map((row) => ({ name: row.categoryName, ...row }))} money={money} />
        <SalesTable title="Sales by product" firstColumn="Product" rows={byProduct.map((row) => ({ name: row.productName, ...row }))} money={money} />
      </div>

      <section className={styles.card} aria-labelledby="daily-title">
        <h2 id="daily-title" className={styles.cardTitle}>
          Sales by day
        </h2>
        <div className={styles.scroll}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th scope="col">Date</th>
                <th scope="col" className={styles.numeric}>
                  Paid orders
                </th>
                <th scope="col" className={styles.numeric}>
                  Revenue
                </th>
              </tr>
            </thead>
            <tbody>
              {byDay
                .filter((day) => day.paidOrders > 0)
                .map((day) => (
                  <tr key={day.date}>
                    <th scope="row">{formatCalendarDate(day.date, "full")}</th>
                    <td className={styles.numeric}>{day.paidOrders}</td>
                    <td className={styles.numeric}>{money(day.revenueMinor)}</td>
                  </tr>
                ))}
            </tbody>
            <tfoot>
              <tr>
                <th scope="row">Total</th>
                <td className={styles.numeric}>{totals.paidOrders}</td>
                <td className={styles.numeric}>{money(totals.revenueMinor)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
        <p className={styles.muted}>Days without a paid order are left out.</p>
      </section>
    </div>
  );
}

interface SalesTableProps {
  title: string;
  firstColumn: string;
  rows: Array<{ name: string; unitsSold: number; revenueMinor: number }>;
  money: (minor: number) => string;
}

function SalesTable({ title, firstColumn, rows, money }: SalesTableProps) {
  return (
    <section className={styles.card} aria-label={title}>
      <h2 className={styles.cardTitle}>{title}</h2>
      {rows.length === 0 ? (
        <p className={styles.muted}>No sales in these dates.</p>
      ) : (
        <div className={styles.scroll}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th scope="col">{firstColumn}</th>
                <th scope="col" className={styles.numeric}>
                  Sold
                </th>
                <th scope="col" className={styles.numeric}>
                  Item revenue
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.name}>
                  <th scope="row">{row.name}</th>
                  <td className={styles.numeric}>{row.unitsSold}</td>
                  <td className={styles.numeric}>{money(row.revenueMinor)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className={styles.muted}>Item revenue is before discounts and delivery.</p>
    </section>
  );
}
