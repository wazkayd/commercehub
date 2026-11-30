import {
  formatMoney,
  parseMoneyToMinor,
  productSortSchema,
  type ProductSort,
  type StorefrontCategory,
} from "@commercehub/contracts";

/**
 * The shop page's state, as it appears in the URL. Keeping every filter in the URL means a
 * filtered view can be bookmarked, shared, reloaded and reached with the back button.
 * Prices are in major units here (`min=5000`) so the URL stays readable.
 */
export interface ShopFilters {
  q?: string;
  category?: string;
  minMinor?: number;
  maxMinor?: number;
  sale: boolean;
  inStock: boolean;
  sort: ProductSort;
  page: number;
}

export const DEFAULT_SORT: ProductSort = "newest";

type RawParams = Record<string, string | string[] | undefined>;

function single(value: string | string[] | undefined): string | undefined {
  const text = (Array.isArray(value) ? value[0] : value)?.trim();
  return text ? text : undefined;
}

/** Reads filters from the URL. Anything malformed is dropped rather than causing an error page. */
export function parseShopFilters(raw: RawParams): ShopFilters {
  const sort = productSortSchema.safeParse(single(raw.sort));
  const page = Number(single(raw.page));
  const min = single(raw.min);
  const max = single(raw.max);
  let minMinor = min ? (parseMoneyToMinor(min) ?? undefined) : undefined;
  let maxMinor = max ? (parseMoneyToMinor(max) ?? undefined) : undefined;
  // A reversed range is almost certainly a slip; swap it instead of showing nothing.
  if (minMinor !== undefined && maxMinor !== undefined && minMinor > maxMinor) [minMinor, maxMinor] = [maxMinor, minMinor];

  return {
    q: single(raw.q)?.slice(0, 100),
    category: single(raw.category)?.slice(0, 80),
    minMinor,
    maxMinor,
    sale: single(raw.sale) === "true",
    inStock: single(raw.inStock) === "true",
    sort: sort.success ? sort.data : DEFAULT_SORT,
    page: Number.isInteger(page) && page >= 1 && page <= 1000 ? page : 1,
  };
}

/** Whole major units when exact ("5000"), otherwise two decimals ("5000.50"). */
function majorString(minor: number): string {
  return minor % 100 === 0 ? String(minor / 100) : `${Math.trunc(minor / 100)}.${String(minor % 100).padStart(2, "0")}`;
}

/** The shop URL for these filters. Defaults are omitted so the plain view is just `/shop`. */
export function shopHref(filters: ShopFilters, changes: Partial<ShopFilters> = {}): string {
  // Changing any filter returns to the first page, unless the change is the page itself.
  const next: ShopFilters = { ...filters, page: 1, ...changes };
  const params = new URLSearchParams();
  if (next.q) params.set("q", next.q);
  if (next.category) params.set("category", next.category);
  if (next.minMinor !== undefined) params.set("min", majorString(next.minMinor));
  if (next.maxMinor !== undefined) params.set("max", majorString(next.maxMinor));
  if (next.sale) params.set("sale", "true");
  if (next.inStock) params.set("inStock", "true");
  if (next.sort !== DEFAULT_SORT) params.set("sort", next.sort);
  if (next.page > 1) params.set("page", String(next.page));
  return params.size > 0 ? `/shop?${params}` : "/shop";
}

/** The same filters as the API expects them, with prices in minor units. */
export function toApiParams(filters: ShopFilters): URLSearchParams {
  const params = new URLSearchParams({ sort: filters.sort, page: String(filters.page) });
  if (filters.q) params.set("q", filters.q);
  if (filters.category) params.set("category", filters.category);
  if (filters.minMinor !== undefined) params.set("minPrice", String(filters.minMinor));
  if (filters.maxMinor !== undefined) params.set("maxPrice", String(filters.maxMinor));
  if (filters.sale) params.set("sale", "true");
  if (filters.inStock) params.set("inStock", "true");
  return params;
}

export function findCategory(categories: StorefrontCategory[], slug: string | undefined) {
  if (!slug) return undefined;
  for (const parent of categories) {
    if (parent.slug === slug) return { category: parent, parent: undefined };
    const child = parent.children.find((candidate) => candidate.slug === slug);
    if (child) return { category: child, parent };
  }
  return undefined;
}

export interface FilterChip {
  label: string;
  /** Where the chip's remove link goes: the same view without this one filter. */
  removeHref: string;
}

export function activeFilterChips(filters: ShopFilters, categories: StorefrontCategory[], currency = "NGN"): FilterChip[] {
  const chips: FilterChip[] = [];
  if (filters.q) chips.push({ label: `Search: “${filters.q}”`, removeHref: shopHref(filters, { q: undefined }) });
  if (filters.category) {
    const name = findCategory(categories, filters.category)?.category.name ?? filters.category;
    chips.push({ label: name, removeHref: shopHref(filters, { category: undefined }) });
  }
  if (filters.minMinor !== undefined || filters.maxMinor !== undefined) {
    const low = filters.minMinor !== undefined ? formatMoney(filters.minMinor, currency) : null;
    const high = filters.maxMinor !== undefined ? formatMoney(filters.maxMinor, currency) : null;
    const label = low && high ? `${low} – ${high}` : low ? `From ${low}` : `Up to ${high}`;
    chips.push({ label, removeHref: shopHref(filters, { minMinor: undefined, maxMinor: undefined }) });
  }
  if (filters.sale) chips.push({ label: "On sale", removeHref: shopHref(filters, { sale: false }) });
  if (filters.inStock) chips.push({ label: "In stock", removeHref: shopHref(filters, { inStock: false }) });
  return chips;
}
