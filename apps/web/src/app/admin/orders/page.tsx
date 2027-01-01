import {
  ORDER_STATUS_LABEL,
  adminOrderListSchema,
  adminOrderQuerySchema,
  formatMoney,
  orderStatusSchema,
  pageCount,
} from "@commercehub/contracts";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { LoadFailure, PageHeader } from "@/components/admin/AdminPage";
import styles from "@/components/admin/admin.module.css";
import { DateTime, OrderStatusBadge } from "@/components/orders/OrderStatusBadge";
import { Button } from "@/components/ui/Button";
import { SelectField } from "@/components/ui/FormFields";
import { PanelSkeleton, StatePanel } from "@/components/ui/StatePanel";
import { TextField } from "@/components/ui/TextField";
import { serverApiGet } from "@/lib/server/api";
import { getAdminSession } from "@/lib/server/session";

export const metadata: Metadata = { title: "Orders" };
export const instant = false;

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default function OrdersPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <>
      <PageHeader title="Orders" />
      <Suspense fallback={<PanelSkeleton label="Loading orders" />}>
        <OrderList searchParams={searchParams} />
      </Suspense>
    </>
  );
}

function first(value: string | string[] | undefined): string | undefined {
  const single = Array.isArray(value) ? value[0] : value;
  return single ? single : undefined;
}

async function OrderList({ searchParams }: { searchParams: SearchParams }) {
  const raw = await searchParams;
  const parsed = adminOrderQuerySchema.safeParse({ q: first(raw.q), status: first(raw.status), page: first(raw.page) });
  const query = parsed.success ? parsed.data : adminOrderQuerySchema.parse({});

  const params = new URLSearchParams();
  if (query.q) params.set("q", query.q);
  if (query.status) params.set("status", query.status);
  const filtered = params.size > 0;
  const pageHref = (page: number) => {
    const next = new URLSearchParams(params);
    if (page > 1) next.set("page", String(page));
    return next.size ? `/admin/orders?${next}` : "/admin/orders";
  };

  const apiParams = new URLSearchParams(params);
  apiParams.set("page", String(query.page));
  const [result, session] = await Promise.all([serverApiGet(`/admin/orders?${apiParams}`, adminOrderListSchema), getAdminSession()]);
  // A demo viewer sees names and emails masked, and the API searches order numbers only for them.
  const demo = session.status === "authenticated" && session.user.role === "DEMO_VIEWER";
  if (!result.ok) return <LoadFailure reason={result.reason} retryHref={pageHref(query.page)} what="list" />;

  const { items, total, page, pageSize } = result.data;
  const pages = pageCount(total, pageSize);
  const firstRow = total === 0 ? 0 : (page - 1) * pageSize + 1;

  return (
    <>
      <form action="/admin/orders" role="search" aria-label="Filter orders" className={styles.toolbar}>
        <TextField label="Search" name="q" type="search" defaultValue={query.q ?? ""} placeholder={demo ? "Order number" : "Order number, email or name"} />
        <SelectField label="Status" name="status" defaultValue={query.status ?? ""}>
          <option value="">All statuses</option>
          {orderStatusSchema.options.map((status) => (
            <option key={status} value={status}>
              {ORDER_STATUS_LABEL[status]}
            </option>
          ))}
        </SelectField>
        <Button type="submit" variant="secondary">
          Apply
        </Button>
      </form>

      {items.length === 0 ? (
        filtered ? (
          <StatePanel title="No orders match these filters" actions={<Link href="/admin/orders">Clear filters</Link>}>
            Try a different search term or status.
          </StatePanel>
        ) : (
          <StatePanel title="No orders yet">Orders appear here as soon as customers check out.</StatePanel>
        )
      ) : (
        <>
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th scope="col">Order</th>
                  <th scope="col">Placed</th>
                  <th scope="col">Customer</th>
                  <th scope="col">Status</th>
                  <th scope="col" className={styles.numeric}>
                    Items
                  </th>
                  <th scope="col" className={styles.numeric}>
                    Total
                  </th>
                </tr>
              </thead>
              <tbody>
                {items.map((order) => (
                  <tr key={order.reference}>
                    <td data-label="Order">
                      <Link href={`/admin/orders/${order.reference}`} className={styles.rowLink}>
                        {order.reference}
                      </Link>
                    </td>
                    <td data-label="Placed">
                      <DateTime value={order.createdAt} />
                    </td>
                    <td data-label="Customer">
                      {order.customerName}
                      <br />
                      <span className={styles.muted}>{order.email}</span>
                    </td>
                    <td data-label="Status">
                      <OrderStatusBadge status={order.status} />
                    </td>
                    <td data-label="Items" className={styles.numeric}>
                      {order.itemCount}
                    </td>
                    <td data-label="Total" className={styles.numeric}>
                      {formatMoney(order.totalMinor, order.currency)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <nav className={styles.pagination} aria-label="Pagination">
            <p className={styles.muted}>
              Showing {firstRow}–{firstRow + items.length - 1} of {total}
            </p>
            <div className={styles.pageLinks}>
              {page > 1 ? (
                <Link href={pageHref(page - 1)} className={styles.pageLink} rel="prev">
                  Previous
                </Link>
              ) : (
                <span className={styles.pageLinkDisabled} aria-disabled="true">
                  Previous
                </span>
              )}
              {page < pages ? (
                <Link href={pageHref(page + 1)} className={styles.pageLink} rel="next">
                  Next
                </Link>
              ) : (
                <span className={styles.pageLinkDisabled} aria-disabled="true">
                  Next
                </span>
              )}
            </div>
          </nav>
        </>
      )}
    </>
  );
}
