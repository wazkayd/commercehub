import {
  PRODUCT_STATUS_LABEL,
  adminCategoryListSchema,
  adminProductListSchema,
  adminProductQuerySchema,
  formatMoney,
  pageCount,
  productStatusSchema,
  type AdminProductSummary,
} from "@commercehub/contracts";
import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { Suspense } from "react";
import { LoadFailure, PageHeader, ProductStatusBadge } from "@/components/admin/AdminPage";
import styles from "@/components/admin/admin.module.css";
import { Button } from "@/components/ui/Button";
import { SelectField } from "@/components/ui/FormFields";
import { PanelSkeleton, StatePanel } from "@/components/ui/StatePanel";
import { TextField } from "@/components/ui/TextField";
import { orderAsTree } from "@/lib/category-tree";
import { serverApiGet } from "@/lib/server/api";

export const metadata: Metadata = { title: "Products" };
export const instant = false;

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default function ProductsPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <>
      <PageHeader
        title="Products"
        actions={
          <>
            {/* Categories are part of the catalogue, so they are reached from here. */}
            <Link href="/admin/categories" className={styles.secondaryLink}>
              Manage categories
            </Link>
            <Link href="/admin/products/new" className={styles.buttonLink}>
              Add product
            </Link>
          </>
        }
      />
      <Suspense fallback={<PanelSkeleton label="Loading products" />}>
        <ProductList searchParams={searchParams} />
      </Suspense>
    </>
  );
}

function first(value: string | string[] | undefined): string | undefined {
  const single = Array.isArray(value) ? value[0] : value;
  return single ? single : undefined;
}

function priceRange(product: AdminProductSummary): string {
  if (product.minPriceMinor === null || product.maxPriceMinor === null) return "—";
  const low = formatMoney(product.minPriceMinor, product.currency);
  return product.minPriceMinor === product.maxPriceMinor
    ? low
    : `${low} – ${formatMoney(product.maxPriceMinor, product.currency)}`;
}

async function ProductList({ searchParams }: { searchParams: SearchParams }) {
  const raw = await searchParams;
  // Filters live in the URL, so a filtered view can be bookmarked, shared and reloaded.
  // Anything unparseable in the URL falls back to the unfiltered first page.
  const parsed = adminProductQuerySchema.safeParse({
    q: first(raw.q),
    status: first(raw.status),
    categoryId: first(raw.categoryId),
    page: first(raw.page),
  });
  const query = parsed.success ? parsed.data : adminProductQuerySchema.parse({});

  const params = new URLSearchParams();
  if (query.q) params.set("q", query.q);
  if (query.status) params.set("status", query.status);
  if (query.categoryId) params.set("categoryId", query.categoryId);
  const filtered = params.size > 0;
  const pageHref = (page: number) => {
    const next = new URLSearchParams(params);
    if (page > 1) next.set("page", String(page));
    return next.size ? `/admin/products?${next}` : "/admin/products";
  };

  const apiParams = new URLSearchParams(params);
  apiParams.set("page", String(query.page));
  const [products, categories] = await Promise.all([
    serverApiGet(`/admin/products?${apiParams}`, adminProductListSchema),
    serverApiGet("/admin/categories", adminCategoryListSchema),
  ]);
  if (!products.ok) return <LoadFailure reason={products.reason} retryHref={pageHref(query.page)} what="list" />;

  const { items, total, page, pageSize } = products.data;
  const pages = pageCount(total, pageSize);
  const firstRow = total === 0 ? 0 : (page - 1) * pageSize + 1;

  return (
    <>
      <form action="/admin/products" role="search" aria-label="Filter products" className={styles.toolbar}>
        <TextField label="Search" name="q" type="search" defaultValue={query.q ?? ""} placeholder="Name or SKU" />
        <SelectField label="Status" name="status" defaultValue={query.status ?? ""}>
          <option value="">All statuses</option>
          {productStatusSchema.options.map((status) => (
            <option key={status} value={status}>
              {PRODUCT_STATUS_LABEL[status]}
            </option>
          ))}
        </SelectField>
        <SelectField label="Category" name="categoryId" defaultValue={query.categoryId ?? ""}>
          <option value="">All categories</option>
          {categories.ok
            ? orderAsTree(categories.data.items).map((category) => (
                <option key={category.id} value={category.id}>
                  {category.parentId ? `— ${category.name}` : category.name}
                </option>
              ))
            : null}
        </SelectField>
        <Button type="submit" variant="secondary">
          Apply
        </Button>
      </form>

      {items.length === 0 ? (
        filtered ? (
          <StatePanel title="No products match these filters" actions={<Link href="/admin/products">Clear filters</Link>}>
            Try a different search term, status or category.
          </StatePanel>
        ) : (
          <StatePanel title="No products yet" actions={<Link href="/admin/products/new">Add your first product</Link>}>
            Products you add appear here. Create a category first if you have not already.
          </StatePanel>
        )
      ) : (
        <>
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th scope="col">Product</th>
                  <th scope="col">Status</th>
                  <th scope="col">Category</th>
                  <th scope="col" className={styles.numeric}>
                    Price
                  </th>
                  <th scope="col" className={styles.numeric}>
                    Stock
                  </th>
                </tr>
              </thead>
              <tbody>
                {items.map((product) => (
                  <tr key={product.id}>
                    <td data-label="Product">
                      <div className={styles.productCell}>
                        {product.imageUrl ? (
                          // Alt is empty on purpose: the adjacent link already names the product.
                          <Image src={product.imageUrl} alt="" width={44} height={44} unoptimized className={styles.thumb} />
                        ) : (
                          <span className={styles.thumb} aria-hidden="true" />
                        )}
                        <Link href={`/admin/products/${product.id}`} className={styles.rowLink}>
                          {product.name}
                        </Link>
                      </div>
                    </td>
                    <td data-label="Status">
                      <ProductStatusBadge status={product.status} />
                    </td>
                    <td data-label="Category">{product.categoryName}</td>
                    <td data-label="Price" className={styles.numeric}>
                      {priceRange(product)}
                    </td>
                    <td data-label="Stock" className={styles.numeric}>
                      {product.totalStock}
                      {product.variantCount > 1 ? (
                        <span className={styles.muted}> in {product.variantCount} variants</span>
                      ) : null}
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
