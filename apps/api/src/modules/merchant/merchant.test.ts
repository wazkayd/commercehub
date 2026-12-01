import { randomUUID } from "node:crypto";
import { customerListSchema, salesReportSchema, storeInfoSchema } from "@commercehub/contracts";
import request from "supertest";
import { beforeEach, describe, expect, it } from "vitest";
import { buildTestServices, createUser, db, resetDatabase } from "../../../test/helpers";
import { csvCell, toCsv } from "./merchant.service";

type Agent = ReturnType<typeof request.agent>;

const ADMIN_PASSWORD = "merchant-password-1";
const RANGE = { from: "2031-06-01", to: "2031-06-30" };

let app: ReturnType<typeof buildTestServices>["app"];
let admin: Agent;
let adminId: string;
let lampVariant: string;
let mugVariant: string;
let counter = 0;

interface OrderSeed {
  paidAt?: string;
  userId?: string;
  name?: string;
  email?: string;
  items: Array<{ product: "lamp" | "mug"; quantity: number }>;
  discountMinor?: number;
  discountCode?: string;
  paymentStatus?: "SUCCEEDED" | "FAILED" | "REFUND_DUE";
}

const PRICES = { lamp: 5_000_000, mug: 800_000 };
const NAMES = { lamp: "Luma Desk Lamp", mug: "Stone Mug" };
const DELIVERY = 250_000;

async function seedOrder(seed: OrderSeed) {
  counter += 1;
  const items = seed.items.map((item) => ({
    variantId: item.product === "lamp" ? lampVariant : mugVariant,
    productName: NAMES[item.product],
    productSlug: item.product,
    sku: item.product.toUpperCase(),
    unitPriceMinor: PRICES[item.product],
    quantity: item.quantity,
    lineTotalMinor: PRICES[item.product] * item.quantity,
  }));
  const subtotalMinor = items.reduce((sum, item) => sum + item.lineTotalMinor, 0);
  const discountMinor = seed.discountMinor ?? 0;
  const paid = seed.paidAt ? new Date(seed.paidAt) : null;
  const status = seed.paymentStatus ?? (paid ? "SUCCEEDED" : "FAILED");
  return db.order.create({
    data: {
      reference: `CH-TEST${String(counter).padStart(4, "0")}`,
      idempotencyKey: randomUUID(),
      userId: seed.userId ?? null,
      status: status === "SUCCEEDED" ? "DELIVERED" : "CANCELLED",
      email: seed.email ?? "guest@example.com",
      currency: "NGN",
      subtotalMinor,
      discountMinor,
      discountCode: seed.discountCode ?? null,
      deliveryMinor: DELIVERY,
      totalMinor: subtotalMinor - discountMinor + DELIVERY,
      deliveryMethod: "STANDARD",
      shippingName: seed.name ?? "Guest Shopper",
      shippingPhone: "+234 800 000 0000",
      shippingLine1: "1 Test Close",
      shippingCity: "Lagos",
      shippingState: "Lagos",
      expiresAt: new Date("2031-06-30T00:00:00Z"),
      paidAt: paid,
      createdAt: paid ?? new Date("2031-06-10T09:00:00Z"),
      items: { create: items },
      payment: {
        create: { provider: "simulated", reference: `pay_${counter}_${randomUUID().slice(0, 8)}`, amountMinor: subtotalMinor - discountMinor + DELIVERY, currency: "NGN", status },
      },
    },
  });
}

beforeEach(async () => {
  await resetDatabase();
  counter = 0;
  const home = await db.category.create({ data: { name: "Home & Living", slug: "home-living" } });
  const lighting = await db.category.create({ data: { name: "Lighting", slug: "lighting", parentId: home.id } });
  const kitchen = await db.category.create({ data: { name: "Kitchen", slug: "kitchen" } });
  const lamp = await db.product.create({
    data: {
      name: NAMES.lamp,
      slug: "luma-desk-lamp",
      description: "",
      status: "ACTIVE",
      categoryId: lighting.id,
      variants: { create: [{ sku: "LUMA-01", priceMinor: PRICES.lamp, stockOnHand: 12, currency: "NGN" }] },
    },
    include: { variants: true },
  });
  const mug = await db.product.create({
    data: {
      name: NAMES.mug,
      slug: "stone-mug",
      description: "",
      status: "ACTIVE",
      categoryId: kitchen.id,
      optionName: "Glaze",
      variants: { create: [{ sku: "MUG-OAT", optionValue: "Oat", priceMinor: PRICES.mug, stockOnHand: 3, currency: "NGN" }] },
    },
    include: { variants: true },
  });
  lampVariant = lamp.variants[0]!.id;
  mugVariant = mug.variants[0]!.id;

  ({ app } = buildTestServices({ now: () => new Date("2031-06-15T12:00:00Z") }));
  const user = await createUser({ email: "merchant@example.com", password: ADMIN_PASSWORD, role: "ADMIN", name: "Store Admin" });
  adminId = user.id;
  admin = request.agent(app);
  await admin.post("/auth/login").send({ email: "merchant@example.com", password: ADMIN_PASSWORD }).expect(200);
});

describe("access", () => {
  it.each(["/admin/customers", "/admin/reports/sales?from=2031-06-01&to=2031-06-30", "/admin/reports/export/orders.csv?from=2031-06-01&to=2031-06-30", "/admin/settings/store"])(
    "keeps %s for administrators",
    async (path) => {
      await createUser({ email: "shopper@example.com", password: "shopper-password-1" });
      const shopper = request.agent(app);
      await shopper.post("/auth/login").send({ email: "shopper@example.com", password: "shopper-password-1" }).expect(200);

      expect((await request(app).get(path)).status).toBe(401);
      expect((await shopper.get(path)).status).toBe(403);
    },
  );
});

describe("GET /admin/customers", () => {
  it("lists registered customers with what they have paid for, biggest spender first", async () => {
    const ada = await createUser({ email: "ada@example.com", password: "shopper-password-1", name: "Ada Obi" });
    const tunde = await createUser({ email: "tunde@example.com", password: "shopper-password-1", name: "Tunde Bello" });
    await createUser({ email: "new@example.com", password: "shopper-password-1", name: "New Customer" });
    await seedOrder({ userId: ada.id, paidAt: "2031-06-10T09:00:00Z", items: [{ product: "mug", quantity: 1 }] });
    await seedOrder({ userId: tunde.id, paidAt: "2031-06-11T09:00:00Z", items: [{ product: "lamp", quantity: 1 }] });
    await seedOrder({ userId: tunde.id, paidAt: "2031-06-12T09:00:00Z", items: [{ product: "mug", quantity: 2 }] });
    await seedOrder({ userId: ada.id, items: [{ product: "lamp", quantity: 3 }] }); // never paid

    const list = customerListSchema.parse((await admin.get("/admin/customers")).body);

    expect(list.total).toBe(3);
    expect(list.items.map((customer) => customer.name)).toEqual(["Tunde Bello", "Ada Obi", "New Customer"]);
    expect(list.items[0]).toMatchObject({ paidOrders: 2, spentMinor: PRICES.lamp + 2 * PRICES.mug + 2 * DELIVERY });
    expect(list.items[1]).toMatchObject({ paidOrders: 1, spentMinor: PRICES.mug + DELIVERY });
    expect(list.items[2]).toMatchObject({ paidOrders: 0, spentMinor: 0, lastOrderAt: null });
  });

  it("leaves out administrators, and never returns a password hash", async () => {
    const response = await admin.get("/admin/customers");

    expect(response.body.items).toEqual([]);
    expect(JSON.stringify(response.body)).not.toMatch(/password|hash/i);
  });

  it("searches name and email, treating % as an ordinary character", async () => {
    await createUser({ email: "ada@example.com", password: "shopper-password-1", name: "Ada Obi" });
    await createUser({ email: "tunde@example.com", password: "shopper-password-1", name: "Tunde Bello" });

    const names = async (q: string) => customerListSchema.parse((await admin.get("/admin/customers").query({ q })).body).items.map((item) => item.name);

    expect(await names("ADA")).toEqual(["Ada Obi"]);
    expect(await names("tunde@")).toEqual(["Tunde Bello"]);
    expect(await names("%")).toEqual([]);
  });
});

describe("GET /admin/reports/sales", () => {
  it("totals what was paid in the range, and splits items by product and by top-level category", async () => {
    await seedOrder({ paidAt: "2031-06-10T09:00:00Z", items: [{ product: "lamp", quantity: 2 }], discountMinor: 500_000, discountCode: "SAVE5000" });
    await seedOrder({ paidAt: "2031-06-12T09:00:00Z", items: [{ product: "mug", quantity: 3 }, { product: "lamp", quantity: 1 }] });
    await seedOrder({ paidAt: "2031-05-31T09:00:00Z", items: [{ product: "mug", quantity: 9 }] }); // before the range
    await seedOrder({ items: [{ product: "mug", quantity: 9 }] }); // not paid
    await seedOrder({ paidAt: "2031-06-13T09:00:00Z", items: [{ product: "mug", quantity: 9 }], paymentStatus: "REFUND_DUE" });

    const report = salesReportSchema.parse((await admin.get("/admin/reports/sales").query(RANGE)).body);

    expect(report.totals).toEqual({
      revenueMinor: 3 * PRICES.lamp + 3 * PRICES.mug - 500_000 + 2 * DELIVERY,
      paidOrders: 2,
      unitsSold: 6,
      itemsMinor: 3 * PRICES.lamp + 3 * PRICES.mug,
      discountMinor: 500_000,
      deliveryMinor: 2 * DELIVERY,
    });
    expect(report.byProduct).toEqual([
      { productName: "Luma Desk Lamp", unitsSold: 3, revenueMinor: 3 * PRICES.lamp },
      { productName: "Stone Mug", unitsSold: 3, revenueMinor: 3 * PRICES.mug },
    ]);
    // The lamp's sub-category rolls up to its parent.
    expect(report.byCategory.map((row) => row.categoryName)).toEqual(["Home & Living", "Kitchen"]);
    expect(report.byDay).toHaveLength(30);
    expect(report.byDay.reduce((sum, day) => sum + day.revenueMinor, 0)).toBe(report.totals.revenueMinor);
  });

  it("includes both end dates, cut in the store's time zone", async () => {
    // 23:30 UTC on 31 May is already 1 June in Lagos; 23:30 UTC on 30 June is 1 July there.
    await seedOrder({ paidAt: "2031-05-31T23:30:00Z", items: [{ product: "mug", quantity: 1 }] });
    await seedOrder({ paidAt: "2031-06-30T23:30:00Z", items: [{ product: "lamp", quantity: 1 }] });

    const report = salesReportSchema.parse((await admin.get("/admin/reports/sales").query(RANGE)).body);

    expect(report.totals.paidOrders).toBe(1);
    expect(report.byDay[0]).toMatchObject({ date: "2031-06-01", paidOrders: 1 });
  });

  it.each([
    ["a missing date", { from: "2031-06-01" }],
    ["a reversed range", { from: "2031-06-30", to: "2031-06-01" }],
    ["a range over a year", { from: "2030-01-01", to: "2031-06-01" }],
    ["text that is not a date", { from: "2031-06-01", to: "'; DROP TABLE orders; --" }],
  ])("rejects %s", async (_case, query) => {
    expect((await admin.get("/admin/reports/sales").query(query)).status).toBe(400);
    expect(await db.category.count()).toBe(3);
  });
});

describe("CSV exports", () => {
  it("downloads paid orders as a CSV attachment", async () => {
    await seedOrder({ paidAt: "2031-06-10T09:00:00Z", name: "Ada Obi", email: "ada@example.com", items: [{ product: "lamp", quantity: 2 }], discountMinor: 500_000, discountCode: "SAVE5000" });

    const response = await admin.get("/admin/reports/export/orders.csv").query(RANGE);

    expect(response.status).toBe(200);
    expect(response.headers["content-type"]).toBe("text/csv; charset=utf-8");
    expect(response.headers["content-disposition"]).toBe('attachment; filename="commercehub-orders_2031-06-01_to_2031-06-30.csv"');
    const lines = response.text.replace(/^\uFEFF/, "").trim().split("\r\n");
    expect(lines[0]).toBe("Order,Paid on,Status,Customer,Email,City,State,Items,Subtotal,Discount,Discount code,Delivery,Total");
    expect(lines[1]).toBe("CH-TEST0001,2031-06-10,DELIVERED,Ada Obi,ada@example.com,Lagos,Lagos,2,100000.00,5000.00,SAVE5000,2500.00,97500.00");
    expect(lines).toHaveLength(2);
  });

  it("neutralises a customer name that a spreadsheet would run as a formula", async () => {
    await seedOrder({ paidAt: "2031-06-10T09:00:00Z", name: '=HYPERLINK("http://evil.example","Click")', items: [{ product: "mug", quantity: 1 }] });

    const response = await admin.get("/admin/reports/export/orders.csv").query(RANGE);

    expect(response.text).toContain(`"'=HYPERLINK(""http://evil.example"",""Click"")"`);
    expect(response.text).not.toMatch(/,=HYPERLINK/);
  });

  it("exports sales by product and the current stock list", async () => {
    await seedOrder({ paidAt: "2031-06-10T09:00:00Z", items: [{ product: "mug", quantity: 3 }] });

    const products = await admin.get("/admin/reports/export/products.csv").query(RANGE);
    const inventory = await admin.get("/admin/reports/export/inventory.csv").query(RANGE);

    expect(products.text).toContain("Stone Mug,3,24000.00");
    expect(inventory.headers["content-disposition"]).toContain("commercehub-inventory.csv");
    expect(inventory.text).toContain("Stone Mug,Oat,MUG-OAT,3,5,8000.00,24000.00,Yes");
    expect(inventory.text).toContain("Luma Desk Lamp,,LUMA-01,12,5,50000.00,600000.00,Yes");
  });

  it("answers 404 for a report it does not have", async () => {
    expect((await admin.get("/admin/reports/export/passwords.csv").query(RANGE)).status).toBe(404);
  });

  it("quotes cells only when needed", () => {
    expect(csvCell("plain")).toBe("plain");
    expect(csvCell("a, b")).toBe('"a, b"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell(-5)).toBe("-5"); // a number is a number, not a formula
    expect(csvCell("-5")).toBe("'-5");
    expect(csvCell(null)).toBe("");
    expect(toCsv(["A", "B"], [[1, "x"]])).toBe("\uFEFFA,B\r\n1,x\r\n");
  });
});

describe("settings", () => {
  it("describes how the store is configured", async () => {
    const info = storeInfoSchema.parse((await admin.get("/admin/settings/store")).body);

    expect(info).toMatchObject({ currency: "NGN", timeZone: "Africa/Lagos", paymentMode: "simulated", paymentWindowMinutes: 15 });
    expect(info.delivery.map((option) => option.label)).toEqual(["Standard delivery", "Express delivery"]);
  });

  it("renames the signed-in administrator", async () => {
    const response = await admin.patch("/admin/settings/account").send({ name: "  Kayode H  " });

    expect(response.status).toBe(200);
    expect(response.body.user).toMatchObject({ name: "Kayode H", role: "ADMIN" });
    expect((await admin.get("/auth/me")).body.user.name).toBe("Kayode H");
  });

  it("changes the password only when the current one is right", async () => {
    const wrong = await admin.post("/admin/settings/password").send({ currentPassword: "not-my-password", newPassword: "a-brand-new-password" });
    expect(wrong.status).toBe(400);
    expect(wrong.body.error.issues[0]).toMatchObject({ path: "currentPassword" });

    const changed = await admin.post("/admin/settings/password").send({ currentPassword: ADMIN_PASSWORD, newPassword: "a-brand-new-password" });
    expect(changed.status).toBe(204);

    const fresh = request.agent(app);
    expect((await fresh.post("/auth/login").send({ email: "merchant@example.com", password: ADMIN_PASSWORD })).status).toBe(401);
    expect((await fresh.post("/auth/login").send({ email: "merchant@example.com", password: "a-brand-new-password" })).status).toBe(200);
  });

  it("signs out the account's other sessions when the password changes, and keeps this one", async () => {
    const elsewhere = request.agent(app);
    await elsewhere.post("/auth/login").send({ email: "merchant@example.com", password: ADMIN_PASSWORD }).expect(200);
    expect(await db.session.count({ where: { userId: adminId } })).toBe(2);

    await admin.post("/admin/settings/password").send({ currentPassword: ADMIN_PASSWORD, newPassword: "a-brand-new-password" }).expect(204);

    expect((await elsewhere.get("/admin/session")).status).toBe(401);
    expect((await admin.get("/admin/session")).status).toBe(200);
  });

  it.each([
    ["too short", "short"],
    ["the same as the current one", ADMIN_PASSWORD],
  ])("rejects a new password that is %s", async (_case, newPassword) => {
    const response = await admin.post("/admin/settings/password").send({ currentPassword: ADMIN_PASSWORD, newPassword });

    expect(response.status).toBe(400);
    expect(response.body.error.issues[0]).toMatchObject({ path: "newPassword" });
  });
});
