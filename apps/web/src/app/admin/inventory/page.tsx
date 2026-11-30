import { inventoryListSchema, inventoryQuerySchema, pageCount } from "@commercehub/contracts";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { LoadFailure, PageHeader } from "@/components/admin/AdminPage";
import styles from "@/components/admin/admin.module.css";
import { InventoryTable } from "@/components/admin/InventoryTable";
import { Button } from "@/components/ui/Button";
import { PanelSkeleton, StatePanel } from "@/components/ui/StatePanel";
import { TextField } from "@/components/ui/TextField";
import { serverApiGet } from "@/lib/server/api";

export const metadata: Metadata = { title: "Inventory" };
export const instant = false;

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default function InventoryPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <>
      <PageHeader title="Inventory" />
      <Suspense fallback={<PanelSkeleton label="Loading inventory" />}>
        <Inventory searchParams={searchParams} />
      </Suspense>
    </>
  );
}

function first(value: string | string[] | undefined): string | undefined {
  const single = Array.isArray(value) ? value[0] : value;
  return single ? single : undefined;
}

async function Inventory({ searchParams }: { searchParams: SearchParams }) {
  const raw = await searchParams;
  const parsed = inventoryQuerySchema.safeParse({ q: first(raw.q), lowStock: first(raw.lowStock), page: first(raw.page) });
  const query = parsed.success ? parsed.data : inventoryQuerySchema.parse({});

  const params = new URLSearchParams();
  if (query.q) params.set("q", query.q);
  if (query.lowStock) params.set("lowStock", "true");
  const filtered = params.size > 0;
  const pageHref = (page: number) => {
    const next = new URLSearchParams(params);
    if (page > 1) next.set("page", String(page));
    return next.size ? `/admin/inventory?${next}` : "/admin/inventory";
  };

  const apiParams = new URLSearchParams(params);
  apiParams.set("page", String(query.page));
  const result = await serverApiGet(`/admin/inventory?${apiParams}`, inventoryListSchema);
  if (!result.ok) return <LoadFailure reason={result.reason} retryHref={pageHref(query.page)} what="list" />;

  const { items, total, page, pageSize } = result.data;
  const pages = pageCount(total, pageSize);

  return (
    <>
      <form action="/admin/inventory" role="search" aria-label="Filter inventory" className={styles.toolbar}>
        <TextField label="Search" name="q" type="search" defaultValue={query.q ?? ""} placeholder="Product name or SKU" />
        <label className={styles.checkbox}>
          <input type="checkbox" name="lowStock" value="true" defaultChecked={query.lowStock} />
          Low stock only
        </label>
        <Button type="submit" variant="secondary">
          Apply
        </Button>
      </form>

      {items.length === 0 ? (
        filtered ? (
          <StatePanel title="Nothing matches these filters" actions={<Link href="/admin/inventory">Clear filters</Link>}>
            {query.lowStock ? "No items are at or below their low-stock level." : "Try a different search term."}
          </StatePanel>
        ) : (
          <StatePanel title="No stock items yet" actions={<Link href="/admin/products/new">Add a product</Link>}>
            Every product version you create appears here with its stock.
          </StatePanel>
        )
      ) : (
        <>
          <InventoryTable items={items} />
          {pages > 1 ? (
            <nav className={styles.pagination} aria-label="Pagination">
              <p className={styles.muted}>
                Page {page} of {pages} · {total} items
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
          ) : null}
        </>
      )}
    </>
  );
}
