import os from "node:os";
import path from "node:path";
import { existsSync } from "node:fs";
import { rm } from "node:fs/promises";
import { analyticsSummarySchema, productCardListSchema, reviewListSchema } from "@commercehub/contracts";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { TEST_ENV, TEST_MEDIA_DIR, buildTestApp, db, resetDatabase } from "../../test/helpers";
import { DEMO_ORDERS, DEMO_PRODUCTS } from "./demo-data";
import { seedDemo, wipeStore } from "./seed-demo";

const MEDIA_DIR = path.join(os.tmpdir(), "commercehub-demo-seed-test");
// Test-only values, generated here and used nowhere else.
const ADMIN_PASSWORD = "demo-admin-password-for-tests";
const CUSTOMER_PASSWORD = "demo-customer-password-for-tests";

const options = () => ({
  db,
  mediaDir: MEDIA_DIR,
  currency: "NGN",
  timeZone: "Africa/Lagos",
  admin: { name: "Store Admin", email: "admin@commercehub.test", password: ADMIN_PASSWORD },
  customerPassword: CUSTOMER_PASSWORD,
});

describe("demo seed", () => {
  // The seed is slow (it hashes passwords and places every order through the real services),
  // so it runs once and the tests below inspect the result.
  beforeAll(async () => {
    await resetDatabase();
    await rm(MEDIA_DIR, { recursive: true, force: true });
    await seedDemo(options());
  }, 120_000);

  afterAll(async () => {
    await rm(MEDIA_DIR, { recursive: true, force: true });
    await rm(TEST_MEDIA_DIR, { recursive: true, force: true });
  });

  it("creates the catalogue with images, hiding the draft from the storefront", async () => {
    const list = productCardListSchema.parse((await request(buildTestApp()).get("/products").query({ pageSize: 48 })).body);

    expect(list.total).toBe(DEMO_PRODUCTS.filter((product) => product.status !== "DRAFT").length);
    expect(list.items.every((item) => item.image !== null)).toBe(true);
    expect(await db.product.count()).toBe(DEMO_PRODUCTS.length);
    expect(existsSync(path.join(MEDIA_DIR, "products"))).toBe(true);
  });

  it("gives cards a summary, badges and a quick-add version, and ranks best sellers by paid units", async () => {
    const list = productCardListSchema.parse(
      (await request(buildTestApp()).get("/products").query({ pageSize: 48, sort: "bestselling" })).body,
    );
    const card = (slug: string) => list.items.find((item) => item.slug === slug)!;

    // Six mugs were paid for across three orders; nothing else sold as many units.
    expect(list.items[0]!.slug).toBe("stone-mug-set");
    expect(list.items.filter((item) => item.isBestseller)).toHaveLength(4);
    expect(list.items.slice(0, 4).every((item) => item.isBestseller)).toBe(true);

    expect(card("transit-canvas-tote").isNew).toBe(true);
    expect(card("nova-wireless-headphones").isNew).toBe(false);

    expect(card("nova-wireless-headphones").summary).toBe(
      "Over-ear wireless headphones with active noise cancellation and a 40-hour battery.",
    );
    expect(list.items.every((item) => item.summary.length > 0 && !item.summary.includes(String.fromCharCode(10)))).toBe(true);

    // One version in stock can be added from the card; a choice of versions or no stock cannot.
    expect(card("luma-desk-lamp").quickAddVariantId).not.toBeNull();
    expect(card("nova-wireless-headphones").quickAddVariantId).toBeNull();
    expect(card("transit-canvas-tote").quickAddVariantId).toBeNull();
  });

  it("leaves stock equal to the inventory ledger for every item", async () => {
    const mismatches = await db.$queryRaw<Array<{ sku: string }>>`
      SELECT v.sku
      FROM product_variants v
      LEFT JOIN inventory_movements m ON m.variant_id = v.id
      GROUP BY v.id
      HAVING v.stock_on_hand <> COALESCE(SUM(m.quantity_delta), 0)
    `;

    expect(mismatches).toEqual([]);
  });

  it("places every planned order, each in the status its story calls for", async () => {
    const byStatus = await db.order.groupBy({ by: ["status"], _count: { _all: true } });
    const counts = Object.fromEntries(byStatus.map((row) => [row.status, row._count._all]));
    const planned = (outcome: string) => DEMO_ORDERS.filter((order) => order.outcome === outcome).length;

    expect(await db.order.count()).toBe(DEMO_ORDERS.length);
    expect(counts).toEqual({
      DELIVERED: planned("delivered"),
      SHIPPED: planned("shipped"),
      PROCESSING: planned("processing"),
      PAID: planned("paid"),
      CANCELLED: planned("cancelled") + planned("declined") + planned("abandoned"),
    });
    expect(await db.payment.count({ where: { status: "REFUND_DUE" } })).toBe(planned("cancelled"));
  });

  it("spreads orders over the past month, with each history in time order", async () => {
    const orders = await db.order.findMany({ include: { history: { orderBy: { id: "asc" } } } });
    const oldest = Math.min(...orders.map((order) => order.createdAt.getTime()));

    expect(Date.now() - oldest).toBeGreaterThan(20 * 24 * 60 * 60 * 1000);
    for (const order of orders) {
      const times = order.history.map((entry) => entry.createdAt.getTime());
      expect(times).toEqual([...times].sort((a, b) => a - b));
      expect(Math.max(...times)).toBeLessThanOrEqual(Date.now());
    }
  });

  it("gives the merchant overview real figures and work to do", async () => {
    const app = buildTestApp();
    const admin = request.agent(app);
    await admin.post("/auth/login").send({ email: "admin@commercehub.test", password: ADMIN_PASSWORD }).expect(200);

    const summary = analyticsSummarySchema.parse((await admin.get("/admin/analytics/summary").query({ days: 30 })).body);

    expect(summary.current.paidOrders).toBeGreaterThanOrEqual(13);
    expect(summary.current.revenueMinor).toBeGreaterThan(0);
    expect(summary.current.checkoutCompletion).toBeLessThan(1); // the declined and abandoned checkouts
    // An earlier month to compare with, and visits to divide by.
    expect(summary.previous.revenueMinor).toBeGreaterThan(0);
    expect(summary.current.visits).toBeGreaterThan(summary.current.paidOrders);
    expect(summary.current.conversion).toBeGreaterThan(0);
    expect(summary.current.conversion).toBeLessThan(0.2);
    expect(summary.attention).toMatchObject({ toProcess: 2, toShip: 2, refundsDue: 1 });
    expect(summary.attention.lowStock).toBeGreaterThanOrEqual(2);
    expect(summary.topProducts.length).toBeGreaterThan(0);
  });

  it("writes reviews only where the reviewer has a delivered order", async () => {
    const reviews = await db.review.findMany({ include: { product: true } });

    for (const review of reviews) {
      const delivered = await db.order.count({
        where: { userId: review.userId, status: "DELIVERED", items: { some: { variant: { productId: review.productId } } } },
      });
      expect(delivered, `${review.product.name} reviewed without a delivered order`).toBeGreaterThan(0);
    }
    const nova = reviewListSchema.parse((await request(buildTestApp()).get("/products/nova-wireless-headphones/reviews")).body);
    expect(nova.summary).toEqual({ average: 4.5, count: 2 });
  });

  it("lets a demo customer sign in and see their orders", async () => {
    const agent = request.agent(buildTestApp());
    await agent.post("/auth/login").send({ email: "ada@commercehub.test", password: CUSTOMER_PASSWORD }).expect(200);

    const orders = await agent.get("/orders");

    expect(orders.body.total).toBeGreaterThanOrEqual(3);
  });

  it("refuses to seed a store that already has data", async () => {
    await expect(seedDemo(options())).rejects.toThrow(/Reset it before seeding/);
  });

  it("wipes every table and the images, after which the store can be seeded again", async () => {
    await wipeStore(db, MEDIA_DIR);

    expect(await db.product.count()).toBe(0);
    expect(await db.order.count()).toBe(0);
    expect(await db.user.count()).toBe(0);
    expect(existsSync(path.join(MEDIA_DIR, "products"))).toBe(false);
  });

  it("can put the photographs in the database, as a host without a durable disk needs", async () => {
    await seedDemo({ ...options(), mediaStorage: "database" });

    expect(await db.mediaObject.count()).toBe(await db.productImage.count());
    expect(existsSync(path.join(MEDIA_DIR, "products"))).toBe(false);

    const app = buildTestApp({ env: { ...TEST_ENV, MEDIA_STORAGE: "database" } });
    const { storageKey } = await db.productImage.findFirstOrThrow();
    const served = await request(app).get(`/media/${storageKey}`);
    expect(served.status).toBe(200);
    expect(served.headers["content-type"]).toBe("image/jpeg");

    await wipeStore(db, MEDIA_DIR);
    expect(await db.mediaObject.count()).toBe(0);
  }, 120_000);
});
