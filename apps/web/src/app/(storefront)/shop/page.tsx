import {
  minorToDecimalString,
  pageCount,
  productSortSchema,
  type ProductSort,
  type StorefrontCategory,
} from "@commercehub/contracts";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Breadcrumbs, type Crumb } from "@/components/storefront/Breadcrumbs";
import { ProductGrid, ProductGridSkeleton } from "@/components/storefront/ProductCard";
import { FilterDrawer, SortSelect } from "@/components/storefront/ShopControls";
import { Button } from "@/components/ui/Button";
import { StatePanel } from "@/components/ui/StatePanel";
import { TextField } from "@/components/ui/TextField";
import { fetchCategories, fetchProducts } from "@/lib/server/storefront";
import { activeFilterChips, findCategory, parseShopFilters, shopHref, toApiParams, type ShopFilters } from "@/lib/shop-query";
import styles from "./page.module.css";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export const metadata: Metadata = {
  title: "Shop",
  description: "Browse every product in the CommerceHub store.",
};

export default function ShopPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    // Filters come from the URL, which is only known at request time, so the page streams.
    <Suspense fallback={<ShopSkeleton />}>
      <Shop searchParams={searchParams} />
    </Suspense>
  );
}

function ShopSkeleton() {
  return (
    <>
      <h1 className={styles.title}>Shop</h1>
      <ProductGridSkeleton count={8} />
    </>
  );
}

async function Shop({ searchParams }: { searchParams: SearchParams }) {
  const filters = parseShopFilters(await searchParams);
  const [products, categoryResult] = await Promise.all([fetchProducts(toApiParams(filters)), fetchCategories()]);
  const categories = categoryResult.ok ? categoryResult.data.items : [];

  const current = findCategory(categories, filters.category);
  const heading = filters.q ? `Results for “${filters.q}”` : (current?.category.name ?? "Shop all products");
  const crumbs: Crumb[] = [{ label: "Home", href: "/" }];
  if (current || filters.q) crumbs.push({ label: "Shop", href: "/shop" });
  if (current?.parent) crumbs.push({ label: current.parent.name, href: shopHref(filters, { category: current.parent.slug }) });
  crumbs.push({ label: filters.q ? "Search" : (current?.category.name ?? "Shop") });

  const chips = activeFilterChips(filters, categories);
  const sortHrefs = Object.fromEntries(
    productSortSchema.options.map((sort) => [sort, shopHref(filters, { sort })]),
  ) as Record<ProductSort, string>;

  return (
    <>
      <Breadcrumbs items={crumbs} />
      <div className={styles.heading}>
        <div>
          <h1 className={styles.title}>{heading}</h1>
          {current?.category.description && !filters.q ? <p className={styles.lede}>{current.category.description}</p> : null}
        </div>
        <SortSelect value={filters.sort} hrefs={sortHrefs} />
      </div>

      <div className={styles.layout}>
        <aside aria-label="Filters">
          <FilterDrawer activeCount={chips.length}>
            <Filters filters={filters} categories={categories} />
          </FilterDrawer>
        </aside>

        <section aria-label="Products" className={styles.results}>
          {chips.length > 0 ? (
            <ul className={styles.chips} aria-label="Active filters">
              {chips.map((chip) => (
                <li key={chip.label}>
                  <Link href={chip.removeHref} className={styles.chip}>
                    {chip.label}
                    <span aria-hidden="true"> ×</span>
                    <span className="visually-hidden"> (remove filter)</span>
                  </Link>
                </li>
              ))}
              <li>
                <Link href={filters.sort === "newest" ? "/shop" : shopHref({ ...parseShopFilters({}), sort: filters.sort })} className={styles.clear}>
                  Clear all
                </Link>
              </li>
            </ul>
          ) : null}

          {!products.ok ? (
            <StatePanel title="We could not load the products" actions={<Link href={shopHref(filters, { page: filters.page })}>Try again</Link>}>
              The store is having trouble right now. Please try again in a moment.
            </StatePanel>
          ) : products.data.items.length === 0 ? (
            chips.length > 0 ? (
              <StatePanel title="No products match" actions={<Link href="/shop">Clear all filters</Link>}>
                Try a different search term or remove a filter.
              </StatePanel>
            ) : (
              <StatePanel title="Nothing here yet">New products are on their way. Please check back soon.</StatePanel>
            )
          ) : (
            <>
              {/* Announced politely so screen-reader users hear the effect of a filter change. */}
              <p className={styles.count} role="status">
                {products.data.total === 1 ? "1 product" : `${products.data.total} products`}
              </p>
              <ProductGrid products={products.data.items} priorityCount={4} />
              <Pagination filters={filters} total={products.data.total} pageSize={products.data.pageSize} />
            </>
          )}
        </section>
      </div>
    </>
  );
}

function Filters({ filters, categories }: { filters: ShopFilters; categories: StorefrontCategory[] }) {
  const priceValue = (minor: number | undefined) => (minor === undefined ? "" : minorToDecimalString(minor).replace(/\.00$/, ""));

  return (
    <div className={styles.filters}>
      {categories.length > 0 ? (
        <nav aria-label="Categories">
          <h2 className={styles.filterTitle}>Category</h2>
          <ul className={styles.categoryList}>
            <li>
              <Link
                href={shopHref(filters, { category: undefined })}
                className={styles.categoryLink}
                aria-current={!filters.category ? "true" : undefined}
              >
                All products
              </Link>
            </li>
            {categories.map((parent) => (
              <li key={parent.slug}>
                <Link
                  href={shopHref(filters, { category: parent.slug })}
                  className={styles.categoryLink}
                  aria-current={filters.category === parent.slug ? "true" : undefined}
                >
                  {parent.name} <span className={styles.categoryCount}>({parent.productCount})</span>
                </Link>
                {parent.children.length > 0 ? (
                  <ul className={styles.subList}>
                    {parent.children.map((child) => (
                      <li key={child.slug}>
                        <Link
                          href={shopHref(filters, { category: child.slug })}
                          className={styles.categoryLink}
                          aria-current={filters.category === child.slug ? "true" : undefined}
                        >
                          {child.name} <span className={styles.categoryCount}>({child.productCount})</span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </li>
            ))}
          </ul>
        </nav>
      ) : null}

      {/* A plain GET form: it works without JavaScript and writes the filters into the URL. */}
      <form action="/shop" className={styles.filterForm}>
        {filters.q ? <input type="hidden" name="q" value={filters.q} /> : null}
        {filters.category ? <input type="hidden" name="category" value={filters.category} /> : null}
        {filters.sort !== "newest" ? <input type="hidden" name="sort" value={filters.sort} /> : null}

        <fieldset className={styles.fieldset}>
          <legend className={styles.filterTitle}>Price (₦)</legend>
          <div className={styles.priceRow}>
            <TextField label="Minimum" name="min" inputMode="decimal" defaultValue={priceValue(filters.minMinor)} placeholder="0" />
            <TextField label="Maximum" name="max" inputMode="decimal" defaultValue={priceValue(filters.maxMinor)} placeholder="Any" />
          </div>
        </fieldset>

        <fieldset className={styles.fieldset}>
          <legend className={styles.filterTitle}>Show only</legend>
          <label className={styles.check}>
            <input type="checkbox" name="sale" value="true" defaultChecked={filters.sale} /> On sale
          </label>
          <label className={styles.check}>
            <input type="checkbox" name="inStock" value="true" defaultChecked={filters.inStock} /> In stock
          </label>
        </fieldset>

        <Button type="submit" variant="secondary" fullWidth>
          Apply filters
        </Button>
      </form>
    </div>
  );
}

function Pagination({ filters, total, pageSize }: { filters: ShopFilters; total: number; pageSize: number }) {
  const pages = pageCount(total, pageSize);
  if (pages <= 1) return null;

  return (
    <nav className={styles.pagination} aria-label="Pagination">
      {filters.page > 1 ? (
        <Link href={shopHref(filters, { page: filters.page - 1 })} className={styles.pageLink} rel="prev">
          Previous
        </Link>
      ) : (
        <span className={styles.pageDisabled} aria-disabled="true">
          Previous
        </span>
      )}
      <span className={styles.pageStatus}>
        Page {filters.page} of {pages}
      </span>
      {filters.page < pages ? (
        <Link href={shopHref(filters, { page: filters.page + 1 })} className={styles.pageLink} rel="next">
          Next
        </Link>
      ) : (
        <span className={styles.pageDisabled} aria-disabled="true">
          Next
        </span>
      )}
    </nav>
  );
}
