import {
  productCardListSchema,
  storefrontCategoryListSchema,
  storefrontProductResponseSchema,
} from "@commercehub/contracts";
import request from "supertest";
import { beforeEach, describe, expect, it } from "vitest";
import { buildTestApp, db, resetDatabase } from "../../../test/helpers";

interface VariantSeed {
  sku: string;
  optionValue?: string;
  priceMinor: number;
  compareAtPriceMinor?: number;
  stockOnHand?: number;
  isActive?: boolean;
}

interface ProductSeed {
  name: string;
  slug: string;
  categoryId: string;
  status?: "DRAFT" | "ACTIVE" | "ARCHIVED";
  description?: string;
  optionName?: string;
  createdAt?: Date;
  variants: VariantSeed[];
}

async function seedProduct(seed: ProductSeed) {
  return db.product.create({
    data: {
      name: seed.name,
      slug: seed.slug,
      description: seed.description ?? "",
      status: seed.status ?? "ACTIVE",
      categoryId: seed.categoryId,
      optionName: seed.optionName ?? null,
      createdAt: seed.createdAt,
      variants: {
        create: seed.variants.map((variant, position) => ({
          sku: variant.sku,
          optionValue: variant.optionValue ?? null,
          priceMinor: variant.priceMinor,
          compareAtPriceMinor: variant.compareAtPriceMinor ?? null,
          stockOnHand: variant.stockOnHand ?? 10,
          isActive: variant.isActive ?? true,
          currency: "NGN",
          position,
        })),
      },
    },
    include: { variants: true },
  });
}

/** A small catalogue covering every visibility and filter case. */
async function seedCatalogue() {
  const electronics = await db.category.create({ data: { name: "Electronics", slug: "electronics", sortOrder: 1 } });
  const headphones = await db.category.create({ data: { name: "Headphones", slug: "headphones", parentId: electronics.id } });
  const home = await db.category.create({ data: { name: "Home", slug: "home", sortOrder: 2 } });
  const day = (n: number) => new Date(Date.UTC(2026, 0, n));

  const nova = await seedProduct({
    name: "Nova Wireless Headphones",
    slug: "nova-wireless-headphones",
    categoryId: headphones.id,
    description: "Noise cancelling with a 40-hour battery.",
    optionName: "Colour",
    createdAt: day(1),
    variants: [
      { sku: "NOVA-BLK", optionValue: "Black", priceMinor: 8_900_000, compareAtPriceMinor: 11_900_000, stockOnHand: 24 },
      { sku: "NOVA-SLV", optionValue: "Silver", priceMinor: 9_500_000, stockOnHand: 0 },
      { sku: "NOVA-OLD", optionValue: "Red", priceMinor: 100, stockOnHand: 50, isActive: false },
    ],
  });
  await seedProduct({
    name: "FieldWatch Pro",
    slug: "fieldwatch-pro",
    categoryId: electronics.id,
    createdAt: day(2),
    variants: [{ sku: "FW-PRO", priceMinor: 19_900_000, stockOnHand: 3 }],
  });
  await seedProduct({
    name: "Luma Desk Lamp",
    slug: "luma-desk-lamp",
    categoryId: home.id,
    createdAt: day(3),
    variants: [{ sku: "LUMA-01", priceMinor: 5_900_000, stockOnHand: 0 }],
  });
  await seedProduct({
    name: "Secret Prototype",
    slug: "secret-prototype",
    categoryId: home.id,
    status: "DRAFT",
    variants: [{ sku: "DRAFT-01", priceMinor: 1_000 }],
  });
  await seedProduct({
    name: "Discontinued Kettle",
    slug: "discontinued-kettle",
    categoryId: home.id,
    status: "ARCHIVED",
    variants: [{ sku: "OLD-01", priceMinor: 1_000 }],
  });
  return { electronics, headphones, home, nova };
}

const app = buildTestApp();

async function listNames(query: Record<string, string | number> = {}): Promise<string[]> {
  const response = await request(app).get("/products").query(query).expect(200);
  return productCardListSchema.parse(response.body).items.map((item) => item.name);
}

beforeEach(async () => {
  await resetDatabase();
  await seedCatalogue();
});

describe("GET /products", () => {
  it("is public and shows only active products", async () => {
    const response = await request(app).get("/products");

    expect(response.status).toBe(200);
    const list = productCardListSchema.parse(response.body);
    expect(list.total).toBe(3);
    expect(list.items.map((item) => item.name)).toEqual(["Luma Desk Lamp", "FieldWatch Pro", "Nova Wireless Headphones"]);
  });

  it("builds a card from active versions only: cheapest price, its sale price, range and stock", async () => {
    const response = await request(app).get("/products").query({ q: "nova" });

    const [card] = productCardListSchema.parse(response.body).items;
    expect(card).toMatchObject({
      slug: "nova-wireless-headphones",
      categoryName: "Headphones",
      priceMinor: 8_900_000, // not the retired 100-kobo version
      compareAtPriceMinor: 11_900_000,
      hasPriceRange: true,
      currency: "NGN",
      inStock: true,
      image: null,
    });
  });

  it("never exposes stock counts or internal fields on cards", async () => {
    const response = await request(app).get("/products");

    expect(Object.keys(response.body.items[0]).sort()).toEqual(
      ["categoryName", "compareAtPriceMinor", "currency", "hasPriceRange", "id", "image", "inStock", "isBestseller", "isNew", "name", "priceMinor", "quickAddVariantId", "rating", "slug", "summary"].sort(),
    );
  });

  it("searches name, description and category name, ignoring case", async () => {
    expect(await listNames({ q: "LAMP" })).toEqual(["Luma Desk Lamp"]);
    expect(await listNames({ q: "battery" })).toEqual(["Nova Wireless Headphones"]);
    expect(await listNames({ q: "home" })).toEqual(["Luma Desk Lamp"]);
  });

  it("does not find drafts or archived products by search", async () => {
    expect(await listNames({ q: "secret" })).toEqual([]);
    expect(await listNames({ q: "kettle" })).toEqual([]);
  });

  it("treats % and _ in a search as literal characters", async () => {
    expect(await listNames({ q: "%" })).toEqual([]);
    expect(await listNames({ q: "_" })).toEqual([]);
  });

  it("is not affected by SQL in the search term", async () => {
    const names = await listNames({ q: "'; DROP TABLE products; --" });

    expect(names).toEqual([]);
    expect(await db.product.count()).toBe(5);
  });

  it("filters by category, with a parent including its sub-categories", async () => {
    expect(await listNames({ category: "headphones" })).toEqual(["Nova Wireless Headphones"]);
    expect((await listNames({ category: "electronics" })).sort()).toEqual(["FieldWatch Pro", "Nova Wireless Headphones"]);
    expect(await listNames({ category: "no-such-category" })).toEqual([]);
  });

  it("filters by price range using each product's lowest price", async () => {
    expect(await listNames({ maxPrice: 6_000_000 })).toEqual(["Luma Desk Lamp"]);
    expect(await listNames({ minPrice: 8_900_000, maxPrice: 9_000_000 })).toEqual(["Nova Wireless Headphones"]);
    expect(await listNames({ minPrice: 10_000_000 })).toEqual(["FieldWatch Pro"]);
  });

  it("filters to products on sale and to products in stock", async () => {
    expect(await listNames({ sale: "true" })).toEqual(["Nova Wireless Headphones"]);
    expect((await listNames({ inStock: "true" })).sort()).toEqual(["FieldWatch Pro", "Nova Wireless Headphones"]);
  });

  it("ignores a retired version when deciding whether a product is in stock", async () => {
    await db.productVariant.updateMany({ where: { sku: "NOVA-BLK" }, data: { stockOnHand: 0 } });

    expect(await listNames({ inStock: "true" })).toEqual(["FieldWatch Pro"]);
    const [card] = productCardListSchema.parse((await request(app).get("/products").query({ q: "nova" })).body).items;
    expect(card?.inStock).toBe(false);
  });

  it.each([
    ["newest", ["Luma Desk Lamp", "FieldWatch Pro", "Nova Wireless Headphones"]],
    ["price_asc", ["Luma Desk Lamp", "Nova Wireless Headphones", "FieldWatch Pro"]],
    ["price_desc", ["FieldWatch Pro", "Nova Wireless Headphones", "Luma Desk Lamp"]],
    ["name", ["FieldWatch Pro", "Luma Desk Lamp", "Nova Wireless Headphones"]],
  ])("sorts by %s", async (sort, expected) => {
    expect(await listNames({ sort })).toEqual(expected);
  });

  it("pages through results in a stable order and keeps the total on an out-of-range page", async () => {
    const first = await listNames({ sort: "price_asc", pageSize: 2, page: 1 });
    const second = await listNames({ sort: "price_asc", pageSize: 2, page: 2 });
    const beyond = productCardListSchema.parse((await request(app).get("/products").query({ pageSize: 2, page: 9 })).body);

    expect([...first, ...second]).toEqual(["Luma Desk Lamp", "Nova Wireless Headphones", "FieldWatch Pro"]);
    expect(beyond).toMatchObject({ items: [], total: 3, page: 9 });
  });

  it.each([{ sort: "random" }, { pageSize: 500 }, { page: 0 }, { minPrice: -1 }, { sale: "yes" }])(
    "rejects the invalid query %j",
    async (query) => {
      const response = await request(app).get("/products").query(query);
      expect(response.status).toBe(400);
    },
  );
});

describe("GET /products/:slug", () => {
  it("returns the product with its active versions and breadcrumb categories", async () => {
    const response = await request(app).get("/products/nova-wireless-headphones");

    expect(response.status).toBe(200);
    const { product } = storefrontProductResponseSchema.parse(response.body);
    expect(product).toMatchObject({
      name: "Nova Wireless Headphones",
      optionName: "Colour",
      category: { name: "Headphones", slug: "headphones", parent: { name: "Electronics", slug: "electronics" } },
    });
    expect(product.variants.map((variant) => variant.optionValue)).toEqual(["Black", "Silver"]);
  });

  it("reports availability levels and an order limit instead of the stock count", async () => {
    await db.productVariant.updateMany({ where: { sku: "NOVA-SLV" }, data: { stockOnHand: 3 } });
    await db.productVariant.updateMany({ where: { sku: "NOVA-OLD" }, data: { isActive: true, stockOnHand: 0, priceMinor: 9_000_000 } });

    const response = await request(app).get("/products/nova-wireless-headphones");

    const { product } = storefrontProductResponseSchema.parse(response.body);
    expect(product.variants.map((v) => [v.sku, v.availability, v.maxQuantity])).toEqual([
      ["NOVA-BLK", "in_stock", 10], // 24 on hand, capped at the per-item limit
      ["NOVA-SLV", "low_stock", 3],
      ["NOVA-OLD", "out_of_stock", 0],
    ]);
    expect(JSON.stringify(response.body)).not.toContain("stockOnHand");
  });

  it.each(["secret-prototype", "discontinued-kettle", "does-not-exist", "Bad Slug!"])(
    "answers 404 for %s, without revealing whether it exists",
    async (slug) => {
      const response = await request(app).get(`/products/${encodeURIComponent(slug)}`);

      expect(response.status).toBe(404);
      expect(response.body.error.message).toBe("Product not found");
    },
  );

  it("hides a product whose versions have all been retired", async () => {
    await db.productVariant.updateMany({ where: { sku: "LUMA-01" }, data: { isActive: false } });

    expect((await request(app).get("/products/luma-desk-lamp")).status).toBe(404);
    expect(await listNames()).not.toContain("Luma Desk Lamp");
  });

  it("suggests other active products from the same category, never itself or hidden ones", async () => {
    const { home } = { home: await db.category.findUniqueOrThrow({ where: { slug: "home" } }) };
    await seedProduct({ name: "Glow Candle", slug: "glow-candle", categoryId: home.id, variants: [{ sku: "GLOW-01", priceMinor: 500_000 }] });

    const response = await request(app).get("/products/luma-desk-lamp");

    const { related } = storefrontProductResponseSchema.parse(response.body);
    expect(related.map((card) => card.name)).toEqual(["Glow Candle"]);
  });
});

describe("GET /categories", () => {
  it("returns the tree with active-product counts rolled up to parents", async () => {
    const response = await request(app).get("/categories");

    expect(response.status).toBe(200);
    const { items } = storefrontCategoryListSchema.parse(response.body);
    expect(items).toEqual([
      {
        name: "Electronics",
        slug: "electronics",
        description: null,
        productCount: 2,
        children: [{ name: "Headphones", slug: "headphones", description: null, productCount: 1 }],
      },
      // Home holds three products, but the draft and the archived one are not counted.
      { name: "Home", slug: "home", description: null, productCount: 1, children: [] },
    ]);
  });
});
