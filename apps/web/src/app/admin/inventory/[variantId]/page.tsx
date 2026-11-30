import { INVENTORY_REASON_LABEL, inventoryHistorySchema, pageCount } from "@commercehub/contracts";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { LoadFailure, PageHeader } from "@/components/admin/AdminPage";
import styles from "@/components/admin/admin.module.css";
import { DateTime } from "@/components/orders/OrderStatusBadge";
import { PanelSkeleton } from "@/components/ui/StatePanel";
import { serverApiGet } from "@/lib/server/api";

export const metadata: Metadata = { title: "Stock history" };
export const instant = false;

interface HistoryPageProps {
  params: Promise<{ variantId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

const BACK = { href: "/admin/inventory", label: "Inventory" };

export default function StockHistoryPage(props: HistoryPageProps) {
  return (
    <Suspense
      fallback={
        <>
          <PageHeader title="Stock history" back={BACK} />
          <PanelSkeleton label="Loading stock history" />
        </>
      }
    >
      <History {...props} />
    </Suspense>
  );
}

async function History({ params, searchParams }: HistoryPageProps) {
  const [{ variantId }, query] = await Promise.all([params, searchParams]);
  const rawPage = Number(Array.isArray(query.page) ? query.page[0] : query.page);
  const page = Number.isInteger(rawPage) && rawPage >= 1 ? rawPage : 1;

  const result = await serverApiGet(`/admin/inventory/${encodeURIComponent(variantId)}/movements?page=${page}`, inventoryHistorySchema);
  if (!result.ok) {
    return (
      <>
        <PageHeader title="Stock history" back={BACK} />
        <LoadFailure reason={result.reason} retryHref="/admin/inventory" what="stock item" />
      </>
    );
  }

  const { item, movements } = result.data;
  const pages = pageCount(movements.total, movements.pageSize);
  const name = item.optionValue ? `${item.productName}, ${item.optionValue}` : item.productName;
  const signed = (delta: number) => (delta > 0 ? `+${delta}` : `−${Math.abs(delta)}`);

  return (
    <>
      <PageHeader title={name} back={BACK} />
      <p className={styles.muted}>
        {item.sku} · {item.stockOnHand} in stock · low-stock level {item.lowStockThreshold}
      </p>

      <div className={styles.tableWrap} style={{ marginTop: "var(--space-5)" }}>
        <table className={styles.table}>
          <caption className="visually-hidden">Every change to this item&apos;s stock, newest first</caption>
          <thead>
            <tr>
              <th scope="col">When</th>
              <th scope="col">Reason</th>
              <th scope="col" className={styles.numeric}>
                Change
              </th>
              <th scope="col" className={styles.numeric}>
                Stock after
              </th>
              <th scope="col">By</th>
              <th scope="col">Details</th>
            </tr>
          </thead>
          <tbody>
            {movements.items.map((movement) => (
              <tr key={movement.id}>
                <td data-label="When">
                  <DateTime value={movement.at} />
                </td>
                <td data-label="Reason">{INVENTORY_REASON_LABEL[movement.reason]}</td>
                <td data-label="Change" className={styles.numeric}>
                  {signed(movement.quantityDelta)}
                </td>
                <td data-label="Stock after" className={styles.numeric}>
                  {movement.balanceAfter}
                </td>
                <td data-label="By">{movement.actorName ?? "System"}</td>
                <td data-label="Details">
                  {movement.orderReference ? (
                    <Link href={`/admin/orders/${movement.orderReference}`} className={styles.rowLink}>
                      Order {movement.orderReference}
                    </Link>
                  ) : null}
                  {movement.note ? <span className={styles.muted}> {movement.note}</span> : null}
                  {!movement.orderReference && !movement.note ? <span className={styles.muted}>—</span> : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {pages > 1 ? (
        <nav className={styles.pagination} aria-label="Pagination">
          <p className={styles.muted}>
            Page {movements.page} of {pages}
          </p>
          <div className={styles.pageLinks}>
            {movements.page > 1 ? (
              <Link href={`/admin/inventory/${item.variantId}?page=${movements.page - 1}`} className={styles.pageLink} rel="prev">
                Newer
              </Link>
            ) : null}
            {movements.page < pages ? (
              <Link href={`/admin/inventory/${item.variantId}?page=${movements.page + 1}`} className={styles.pageLink} rel="next">
                Older
              </Link>
            ) : null}
          </div>
        </nav>
      ) : null}
    </>
  );
}
