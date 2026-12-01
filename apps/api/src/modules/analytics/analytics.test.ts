import { randomUUID } from "node:crypto";
import { analyticsSummarySchema, relativeChange } from "@commercehub/contracts";
import request from "supertest";
import { beforeEach, describe, expect, it } from "vitest";
import { buildTestServices, createUser, db, resetDatabase } from "../../../test/helpers";

type Agent = ReturnType<typeof request.agent>;

// Midday UTC on 15 June is 13:00 in Lagos (UTC+1, no daylight saving). The year is in the
// future so that session cookies issued against this clock are not already expired.
const NOW = new Date("2031-06-15T12:00:00Z");
const PASSWORD = "password-for-tests-1";

let app: ReturnType<typeof buildTestServices>["app"];
let admin: Agent;
let lampVariantId: string;
let mugVariantId: string;
let counter = 0;

interface OrderSeed {
  /** When the payment was confirmed; omit for an order that was never paid. */
  paidAt?: string;
  createdAt?: string;
  items: Array<{ product: "lamp" | "mug"; quantity: number }>;
  orderStatus?: "PENDING_PAYMENT" | "PAID" | "PROCESSING" | "SHIPPED" | "DELIVERED" | "CANCELLED";
  paymentStatus?: "INITIALIZED" | "SUCCEEDED" | "FAILED" | "REFUND_DUE";
}

const PRICES = { lamp: 5_000_000, mug: 800_000 };
const NAMES = { lamp: "Luma Desk Lamp", mug: "Stone Mug" };

async function seedOrder(seed: OrderSeed) {
  counter += 1;
  const items = seed.items.map((item) => ({
    variantId: item.product === "lamp" ? lampVariantId : mugVariantId,
    productName: NAMES[item.product],
    productSlug: item.product,
    sku: item.product.toUpperCase(),
    unitPriceMinor: PRICES[item.product],
    quantity: item.quantity,
    lineTotalMinor: PRICES[item.product] * item.quantity,
  }));
  const subtotal = items.reduce((sum, item) => sum + item.lineTotalMinor, 0);
  const paid = Boolean(seed.paidAt);
  const created = new Date(seed.createdAt ?? seed.paidAt ?? NOW.toISOString());

  return db.order.create({
    data: {
      // Unique per order; digits are mapped to letters so every counter value stays distinct.
      reference: `CH-${[...String(counter).padStart(8, "0")].map((digit) => "ABCDEFGHJK"[Number(digit)]).join("")}`,
      idempotencyKey: randomUUID(),
      status: seed.orderStatus ?? (paid ? "PAID" : "CANCELLED"),
      email: "buyer@example.com",
      currency: "NGN",
      subtotalMinor: subtotal,
      deliveryMinor: 0,
      totalMinor: subtotal,
      deliveryMethod: "STANDARD",
      shippingName: "Ada Obi",
      shippingPhone: "+2348012345678",
      shippingLine1: "12 Marina Road",
      shippingCity: "Lagos",
      shippingState: "Lagos",
      expiresAt: created,
      createdAt: created,
      paidAt: seed.paidAt ? new Date(seed.paidAt) : null,
      items: { create: items },
      payment: {
        create: {
          provider: "simulated",
          reference: `chp_test_${counter}_${randomUUID().slice(0, 8)}`,
          amountMinor: subtotal,
          currency: "NGN",
          status: seed.paymentStatus ?? (paid ? "SUCCEEDED" : "FAILED"),
        },
      },
    },
  });
}

async function summary(days?: number) {
  const response = await admin.get("/admin/analytics/summary").query(days ? { days } : {});
  expect(response.status).toBe(200);
  return analyticsSummarySchema.parse(response.body);
}

beforeEach(async () => {
  await resetDatabase();
  counter = 0;
  ({ app } = buildTestServices({ now: () => NOW }));

  const category = await db.category.create({ data: { name: "Home", slug: "home" } });
  const make = (name: string, slug: string, stock: number, status: "ACTIVE" | "DRAFT" = "ACTIVE") =>
    db.product.create({
      data: {
        name,
        slug,
        description: "",
        status,
        categoryId: category.id,
        variants: { create: [{ sku: slug.toUpperCase(), priceMinor: 1_000, stockOnHand: stock, currency: "NGN" }] },
      },
      include: { variants: true },
    });
  lampVariantId = (await make("Luma Desk Lamp", "lamp", 20)).variants[0]!.id;
  mugVariantId = (await make("Stone Mug", "mug", 3)).variants[0]!.id; // at or below the default threshold of 5
  await make("Hidden Draft", "draft", 0, "DRAFT");

  await createUser({ email: "merchant@example.com", password: PASSWORD, role: "ADMIN" });
  admin = request.agent(app);
  await admin.post("/auth/login").send({ email: "merchant@example.com", password: PASSWORD }).expect(200);
});

describe("GET /admin/analytics/summary", () => {
  it("is for administrators only", async () => {
    await createUser({ email: "shopper@example.com", password: PASSWORD });
    const shopper = request.agent(app);
    await shopper.post("/auth/login").send({ email: "shopper@example.com", password: PASSWORD });

    expect((await shopper.get("/admin/analytics/summary")).status).toBe(403);
    expect((await request(app).get("/admin/analytics/summary")).status).toBe(401);
  });

  it("returns zeros, not errors, for a store with no orders", async () => {
    const result = await summary(7);

    expect(result.current).toEqual({
      revenueMinor: 0,
      paidOrders: 0,
      unitsSold: 0,
      averageOrderMinor: null,
      checkoutsStarted: 0,
      checkoutCompletion: null,
      visits: 0,
      conversion: null,
    });
    expect(result.previousDaily).toHaveLength(7);
    expect(result.daily).toHaveLength(7);
    expect(result.daily.every((day) => day.revenueMinor === 0)).toBe(true);
    expect(result.topProducts).toEqual([]);
  });

  it("defaults to 30 days and rejects ranges it does not offer", async () => {
    expect((await summary()).days).toBe(30);
    expect((await admin.get("/admin/analytics/summary").query({ days: 365 })).status).toBe(400);
    expect((await admin.get("/admin/analytics/summary").query({ days: "all" })).status).toBe(400);
  });

  it("totals revenue, orders, units and average order value for paid orders", async () => {
    await seedOrder({ paidAt: "2031-06-15T09:00:00Z", items: [{ product: "lamp", quantity: 2 }] }); // 100,000.00
    await seedOrder({ paidAt: "2031-06-14T09:00:00Z", items: [{ product: "lamp", quantity: 1 }, { product: "mug", quantity: 3 }] }); // 74,000.00

    const { current, currency, timeZone } = await summary(7);

    expect(current).toMatchObject({ revenueMinor: 17_400_000, paidOrders: 2, unitsSold: 6, averageOrderMinor: 8_700_000 });
    expect(currency).toBe("NGN");
    expect(timeZone).toBe("Africa/Lagos");
  });

  it("counts only money the store kept: unpaid, failed and refunded orders add nothing", async () => {
    await seedOrder({ paidAt: "2031-06-15T09:00:00Z", items: [{ product: "lamp", quantity: 1 }] });
    await seedOrder({ items: [{ product: "lamp", quantity: 5 }] }); // never paid
    await seedOrder({ createdAt: "2031-06-15T10:00:00Z", items: [{ product: "lamp", quantity: 5 }], orderStatus: "PENDING_PAYMENT", paymentStatus: "INITIALIZED" });
    await seedOrder({ paidAt: "2031-06-15T08:00:00Z", items: [{ product: "lamp", quantity: 5 }], orderStatus: "CANCELLED", paymentStatus: "REFUND_DUE" });

    const { current, topProducts } = await summary(7);

    expect(current).toMatchObject({ revenueMinor: 5_000_000, paidOrders: 1, unitsSold: 1 });
    expect(topProducts).toEqual([{ productName: "Luma Desk Lamp", unitsSold: 1, revenueMinor: 5_000_000 }]);
  });

  it("reports checkout completion as the share of started checkouts that were paid for", async () => {
    await seedOrder({ paidAt: "2031-06-15T09:00:00Z", items: [{ product: "mug", quantity: 1 }] });
    await seedOrder({ paidAt: "2031-06-15T09:30:00Z", items: [{ product: "mug", quantity: 1 }], orderStatus: "CANCELLED", paymentStatus: "REFUND_DUE" });
    await seedOrder({ createdAt: "2031-06-15T10:00:00Z", items: [{ product: "mug", quantity: 1 }] }); // abandoned
    await seedOrder({ createdAt: "2031-06-15T11:00:00Z", items: [{ product: "mug", quantity: 1 }] }); // abandoned

    const { current } = await summary(7);

    expect(current.checkoutsStarted).toBe(4);
    expect(current.checkoutCompletion).toBe(0.5); // the refunded customer did complete payment
  });

  it("splits sales into the current period and the one before it", async () => {
    await seedOrder({ paidAt: "2031-06-12T09:00:00Z", items: [{ product: "lamp", quantity: 3 }] }); // within the last 7 days
    await seedOrder({ paidAt: "2031-06-05T09:00:00Z", items: [{ product: "lamp", quantity: 1 }] }); // the 7 days before
    await seedOrder({ paidAt: "2031-05-20T09:00:00Z", items: [{ product: "lamp", quantity: 9 }] }); // older than both

    const result = await summary(7);

    expect(result.current.revenueMinor).toBe(15_000_000);
    expect(result.previous.revenueMinor).toBe(5_000_000);
    expect(relativeChange(result.current.revenueMinor, result.previous.revenueMinor)).toBe(2);
  });

  it("includes the first day of the range and excludes the day before it", async () => {
    // Last 7 days ending 15 June are 9 June to 15 June, in Lagos time.
    await seedOrder({ paidAt: "2031-06-08T23:30:00Z", items: [{ product: "mug", quantity: 1 }] }); // 00:30 on 9 June in Lagos: in
    await seedOrder({ paidAt: "2031-06-08T22:30:00Z", items: [{ product: "mug", quantity: 2 }] }); // 23:30 on 8 June in Lagos: out

    const result = await summary(7);

    expect(result.daily[0]).toEqual({ date: "2031-06-09", revenueMinor: 800_000, paidOrders: 1 });
    expect(result.current.paidOrders).toBe(1);
    expect(result.previous.paidOrders).toBe(1);
  });

  it("groups by the store's calendar day, not the UTC day", async () => {
    // 23:30 UTC on 14 June is already 00:30 on 15 June in Lagos.
    await seedOrder({ paidAt: "2031-06-14T23:30:00Z", items: [{ product: "mug", quantity: 1 }] });

    const { daily } = await summary(7);

    expect(daily.at(-1)).toEqual({ date: "2031-06-15", revenueMinor: 800_000, paidOrders: 1 });
    expect(daily.at(-2)).toMatchObject({ date: "2031-06-14", revenueMinor: 0 });
  });

  it("returns one entry per day, oldest first, with empty days as zeros", async () => {
    await seedOrder({ paidAt: "2031-06-13T09:00:00Z", items: [{ product: "mug", quantity: 1 }] });

    const { daily } = await summary(7);

    expect(daily.map((day) => day.date)).toEqual([
      "2031-06-09", "2031-06-10", "2031-06-11", "2031-06-12", "2031-06-13", "2031-06-14", "2031-06-15",
    ]);
    expect(daily.map((day) => day.paidOrders)).toEqual([0, 0, 0, 0, 1, 0, 0]);
    expect((await summary(90)).daily).toHaveLength(90);
  });

  it("dates revenue by when the payment was confirmed, not when the order was created", async () => {
    await seedOrder({ createdAt: "2031-06-10T23:50:00Z", paidAt: "2031-06-11T00:10:00Z", items: [{ product: "mug", quantity: 1 }] });

    const { daily } = await summary(7);

    // Created at 00:50 on 11 June Lagos time, paid at 01:10 the same day.
    expect(daily.find((day) => day.date === "2031-06-11")?.paidOrders).toBe(1);
  });

  it("ranks the best-selling products of the period by units", async () => {
    await seedOrder({ paidAt: "2031-06-15T09:00:00Z", items: [{ product: "mug", quantity: 4 }, { product: "lamp", quantity: 1 }] });
    await seedOrder({ paidAt: "2031-06-14T09:00:00Z", items: [{ product: "mug", quantity: 2 }] });
    await seedOrder({ paidAt: "2031-05-01T09:00:00Z", items: [{ product: "lamp", quantity: 10 }] }); // outside the period

    const { topProducts } = await summary(7);

    expect(topProducts).toEqual([
      { productName: "Stone Mug", unitsSold: 6, revenueMinor: 4_800_000 },
      { productName: "Luma Desk Lamp", unitsSold: 1, revenueMinor: 5_000_000 },
    ]);
  });

  it("counts the work waiting on the merchant, whatever the reporting period", async () => {
    await seedOrder({ paidAt: "2031-01-02T09:00:00Z", items: [{ product: "lamp", quantity: 1 }], orderStatus: "PAID" });
    await seedOrder({ paidAt: "2031-01-02T09:00:00Z", items: [{ product: "lamp", quantity: 1 }], orderStatus: "PAID" });
    await seedOrder({ paidAt: "2031-01-02T09:00:00Z", items: [{ product: "lamp", quantity: 1 }], orderStatus: "PROCESSING" });
    await seedOrder({ paidAt: "2031-01-02T09:00:00Z", items: [{ product: "lamp", quantity: 1 }], orderStatus: "DELIVERED" });
    await seedOrder({ paidAt: "2031-01-02T09:00:00Z", items: [{ product: "lamp", quantity: 1 }], orderStatus: "CANCELLED", paymentStatus: "REFUND_DUE" });

    const { attention } = await summary(7);

    // Low stock: the mug (3 of threshold 5). The draft product at zero is not on sale, so it is not counted.
    expect(attention).toEqual({ toProcess: 2, toShip: 1, refundsDue: 1, lowStock: 1 });
    // The sidebar asks for the same counts on their own.
    expect((await admin.get("/admin/attention")).body).toEqual(attention);
    expect((await request(app).get("/admin/attention")).status).toBe(401);
  });

  it("returns the previous period day by day, for the comparison line", async () => {
    await seedOrder({ paidAt: "2031-06-05T09:00:00Z", items: [{ product: "lamp", quantity: 1 }] }); // previous period
    await seedOrder({ paidAt: "2031-06-12T09:00:00Z", items: [{ product: "mug", quantity: 1 }] }); // current period

    const result = await summary(7);

    expect(result.previousDaily.map((day) => day.date)).toEqual([
      "2031-06-02", "2031-06-03", "2031-06-04", "2031-06-05", "2031-06-06", "2031-06-07", "2031-06-08",
    ]);
    expect(result.previousDaily.find((day) => day.date === "2031-06-05")!.revenueMinor).toBe(PRICES.lamp);
    expect(result.previousDaily.reduce((sum, day) => sum + day.revenueMinor, 0)).toBe(result.previous.revenueMinor);
  });
});

describe("visits and conversion", () => {
  it("counts a visit from anyone, storing only the time", async () => {
    const response = await request(app).post("/visits").set("Origin", "http://localhost:3000").send({ anything: "ignored" });

    expect(response.status).toBe(204);
    const rows = await db.visit.findMany();
    expect(rows).toHaveLength(1);
    expect(Object.keys(rows[0]!).sort()).toEqual(["createdAt", "id"]);
  });

  it("refuses a visit posted from another site", async () => {
    const response = await request(app).post("/visits").set("Origin", "https://elsewhere.example");

    expect(response.status).toBe(403);
    expect(await db.visit.count()).toBe(0);
  });

  it("reports conversion as paid orders divided by visits, per period", async () => {
    await db.visit.createMany({
      data: [
        ...Array.from({ length: 40 }, () => ({ createdAt: new Date("2031-06-14T10:00:00Z") })), // current
        ...Array.from({ length: 10 }, () => ({ createdAt: new Date("2031-06-04T10:00:00Z") })), // previous
      ],
    });
    await seedOrder({ paidAt: "2031-06-14T11:00:00Z", items: [{ product: "lamp", quantity: 1 }] });
    await seedOrder({ paidAt: "2031-06-13T11:00:00Z", items: [{ product: "mug", quantity: 1 }] });
    await seedOrder({ createdAt: "2031-06-14T12:00:00Z", items: [{ product: "mug", quantity: 1 }], orderStatus: "CANCELLED", paymentStatus: "FAILED" });

    const result = await summary(7);

    expect(result.current.visits).toBe(40);
    expect(result.current.conversion).toBeCloseTo(2 / 40);
    expect(result.previous.visits).toBe(10);
    expect(result.previous.conversion).toBe(0);
  });

  it("gives no conversion rate, rather than a made-up one, when there were no visits", async () => {
    await seedOrder({ paidAt: "2031-06-14T11:00:00Z", items: [{ product: "lamp", quantity: 1 }] });

    expect((await summary(7)).current.conversion).toBeNull();
  });
});

describe("relativeChange", () => {
  it("is null without a baseline, rather than infinite", () => {
    expect(relativeChange(500, 0)).toBeNull();
    expect(relativeChange(0, 0)).toBeNull();
  });

  it("is negative for a fall", () => {
    expect(relativeChange(50, 200)).toBe(-0.75);
  });
});
