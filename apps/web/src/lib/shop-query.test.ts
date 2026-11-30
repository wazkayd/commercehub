import type { StorefrontCategory } from "@commercehub/contracts";
import { describe, expect, it } from "vitest";
import { activeFilterChips, parseShopFilters, shopHref, toApiParams } from "./shop-query";

const categories: StorefrontCategory[] = [
  {
    name: "Electronics",
    slug: "electronics",
    description: null,
    productCount: 2,
    children: [{ name: "Headphones", slug: "headphones", description: null, productCount: 1 }],
  },
];

describe("parseShopFilters", () => {
  it("returns defaults for an empty URL", () => {
    expect(parseShopFilters({})).toEqual({
      q: undefined,
      category: undefined,
      minMinor: undefined,
      maxMinor: undefined,
      sale: false,
      inStock: false,
      sort: "newest",
      page: 1,
    });
  });

  it("reads every filter, converting prices to minor units", () => {
    expect(
      parseShopFilters({ q: " lamp ", category: "home", min: "5,000", max: "20000.50", sale: "true", inStock: "true", sort: "price_asc", page: "3" }),
    ).toEqual({ q: "lamp", category: "home", minMinor: 500_000, maxMinor: 2_000_050, sale: true, inStock: true, sort: "price_asc", page: 3 });
  });

  it("drops malformed values instead of failing", () => {
    const filters = parseShopFilters({ min: "cheap", max: "-5", sort: "random", page: "0", sale: "yes" });

    expect(filters).toMatchObject({ minMinor: undefined, maxMinor: undefined, sort: "newest", page: 1, sale: false });
  });

  it("swaps a reversed price range", () => {
    expect(parseShopFilters({ min: "900", max: "100" })).toMatchObject({ minMinor: 10_000, maxMinor: 90_000 });
  });

  it("uses the first value when a parameter is repeated", () => {
    expect(parseShopFilters({ q: ["lamp", "watch"] }).q).toBe("lamp");
  });
});

describe("shopHref", () => {
  const base = parseShopFilters({ q: "lamp", sort: "price_asc", page: "3" });

  it("omits defaults so the plain view is /shop", () => {
    expect(shopHref(parseShopFilters({}))).toBe("/shop");
  });

  it("returns to page 1 when a filter changes", () => {
    expect(shopHref(base, { sale: true })).toBe("/shop?q=lamp&sale=true&sort=price_asc");
  });

  it("keeps other filters when only the page changes", () => {
    expect(shopHref(base, { page: 4 })).toBe("/shop?q=lamp&sort=price_asc&page=4");
  });

  it("round-trips through parseShopFilters", () => {
    const filters = parseShopFilters({ q: "desk lamp & co", category: "home", min: "5000.50", max: "9000", inStock: "true", page: "2" });
    const url = new URL(shopHref(filters, { page: 2 }), "http://x");

    expect(parseShopFilters(Object.fromEntries(url.searchParams))).toEqual(filters);
  });
});

describe("toApiParams", () => {
  it("sends prices in minor units under the API's parameter names", () => {
    const params = toApiParams(parseShopFilters({ min: "5000", max: "9000", sale: "true" }));

    expect(Object.fromEntries(params)).toEqual({ sort: "newest", page: "1", minPrice: "500000", maxPrice: "900000", sale: "true" });
  });
});

describe("activeFilterChips", () => {
  it("lists nothing when no filter is applied", () => {
    expect(activeFilterChips(parseShopFilters({ sort: "name" }), categories)).toEqual([]);
  });

  it("names each filter and links to the view without it", () => {
    const filters = parseShopFilters({ q: "nova", category: "headphones", min: "5000", sale: "true" });

    expect(activeFilterChips(filters, categories)).toEqual([
      { label: "Search: “nova”", removeHref: "/shop?category=headphones&min=5000&sale=true" },
      { label: "Headphones", removeHref: "/shop?q=nova&min=5000&sale=true" },
      { label: "From ₦5,000.00", removeHref: "/shop?q=nova&category=headphones&sale=true" },
      { label: "On sale", removeHref: "/shop?q=nova&category=headphones&min=5000" },
    ]);
  });
});
