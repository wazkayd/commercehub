import { customerListSchema, customerQuerySchema, formatMoney, pageCount } from "@commercehub/contracts";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { LoadFailure, PageHeader } from "@/components/admin/AdminPage";
import styles from "@/components/admin/admin.module.css";
import { DateTime } from "@/components/orders/OrderStatusBadge";
import { Button } from "@/components/ui/Button";
import { PanelSkeleton, StatePanel } from "@/components/ui/StatePanel";
import { TextField } from "@/components/ui/TextField";
import { serverApiGet } from "@/lib/server/api";
import { getAdminSession } from "@/lib/server/session";

export const metadata: Metadata = { title: "Customers" };
export const instant = false;

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default function CustomersPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <>
      <PageHeader title="Customers" />
      <Suspense fallback={<PanelSkeleton label="Loading customers" />}>
        <CustomerList searchParams={searchParams} />
      </Suspense>
    </>
  );
}

function first(value: string | string[] | undefined): string | undefined {
  const single = Array.isArray(value) ? value[0] : value;
  return single ? single : undefined;
}

async function CustomerList({ searchParams }: { searchParams: SearchParams }) {
  const raw = await searchParams;
  const parsed = customerQuerySchema.safeParse({ q: first(raw.q), page: first(raw.page) });
  const query = parsed.success ? parsed.data : customerQuerySchema.parse({});

  const pageHref = (page: number) => {
    const params = new URLSearchParams();
    if (query.q) params.set("q", query.q);
    if (page > 1) params.set("page", String(page));
    return params.size ? `/admin/customers?${params}` : "/admin/customers";
  };

  const apiParams = new URLSearchParams({ page: String(query.page) });
  if (query.q) apiParams.set("q", query.q);
  const [result, session] = await Promise.all([serverApiGet(`/admin/customers?${apiParams}`, customerListSchema), getAdminSession()]);
  // Names and emails are masked for a demo viewer and the API ignores their search, so the box is left out.
  const canSearch = !(session.status === "authenticated" && session.user.role === "DEMO_VIEWER");
  if (!result.ok) return <LoadFailure reason={result.reason} retryHref={pageHref(query.page)} what="list" />;

  const { items, total, page, pageSize, currency } = result.data;
  const pages = pageCount(total, pageSize);
  const firstRow = total === 0 ? 0 : (page - 1) * pageSize + 1;

  return (
    <>
      {canSearch ? (
        <form action="/admin/customers" role="search" aria-label="Search customers" className={styles.toolbar}>
          <TextField label="Search" name="q" type="search" defaultValue={query.q ?? ""} placeholder="Name or email" />
          <Button type="submit" variant="secondary">
            Search
          </Button>
        </form>
      ) : null}

      {items.length === 0 ? (
        query.q ? (
          <StatePanel title="No customers match that search" actions={<Link href="/admin/customers">Clear the search</Link>}>
            Try part of a name or an email address.
          </StatePanel>
        ) : (
          <StatePanel title="No customers yet">
            Customers appear here when they create an account. Guest orders are listed under Orders.
          </StatePanel>
        )
      ) : (
        <>
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <caption className="visually-hidden">Registered customers, highest spend first</caption>
              <thead>
                <tr>
                  <th scope="col">Customer</th>
                  <th scope="col">Joined</th>
                  <th scope="col" className={styles.numeric}>
                    Paid orders
                  </th>
                  <th scope="col" className={styles.numeric}>
                    Total spent
                  </th>
                  <th scope="col">Last order</th>
                </tr>
              </thead>
              <tbody>
                {items.map((customer) => (
                  <tr key={customer.id}>
                    <td data-label="Customer">
                      {customer.paidOrders > 0 ? (
                        <Link href={`/admin/orders?q=${encodeURIComponent(customer.email)}`} className={styles.rowLink}>
                          {customer.name}
                          <span className="visually-hidden">: view orders</span>
                        </Link>
                      ) : (
                        <strong>{customer.name}</strong>
                      )}
                      <br />
                      <span className={styles.muted}>{customer.email}</span>
                    </td>
                    <td data-label="Joined">
                      <DateTime value={customer.joinedAt} dateOnly />
                    </td>
                    <td data-label="Paid orders" className={styles.numeric}>
                      {customer.paidOrders}
                    </td>
                    <td data-label="Total spent" className={styles.numeric}>
                      {formatMoney(customer.spentMinor, currency)}
                    </td>
                    <td data-label="Last order">
                      {customer.lastOrderAt ? <DateTime value={customer.lastOrderAt} dateOnly /> : <span className={styles.muted}>None yet</span>}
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
              ) : null}
              {page < pages ? (
                <Link href={pageHref(page + 1)} className={styles.pageLink} rel="next">
                  Next
                </Link>
              ) : null}
            </div>
          </nav>
        </>
      )}
    </>
  );
}
