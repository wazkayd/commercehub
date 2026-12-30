import { randomUUID } from "node:crypto";
import { adminOrderListSchema, adminOrderSchema, authResponseSchema, customerListSchema } from "@commercehub/contracts";
import request from "supertest";
import { beforeEach, describe, expect, it } from "vitest";
import { TEST_ENV, buildTestApp, createUser, db, resetDatabase, signedInAdmin } from "../../../test/helpers";
import { DEMO_VIEWER_EMAIL, maskEmail, maskName, maskPhone } from "./demo-viewer";

const demoApp = () => buildTestApp({ env: { ...TEST_ENV, DEMO_ACCESS: true } });

async function demoViewer(app = demoApp()) {
  const agent = request.agent(app);
  await agent.post("/auth/demo").expect(200);
  return { agent, app };
}

/** A paid order from a guest who typed real-looking details, as visitors to a public demo do. */
async function seedOrder() {
  const customer = await createUser({ email: "wilson.kings@example.com", password: "customer-password-1", name: "Wilson Kings" });
  await db.order.create({
    data: {
      reference: "CH-DEMQ2345",
      idempotencyKey: randomUUID(),
      userId: customer.id,
      status: "PAID",
      email: "wilson.kings@example.com",
      currency: "NGN",
      subtotalMinor: 5_000_000,
      deliveryMinor: 250_000,
      totalMinor: 5_250_000,
      deliveryMethod: "STANDARD",
      shippingName: "Wilson Kings",
      shippingPhone: "+234 803 555 0142",
      shippingLine1: "14 Admiralty Way",
      shippingLine2: "Flat 3",
      shippingCity: "Lagos",
      shippingState: "Lagos",
      expiresAt: new Date("2031-06-30T00:00:00Z"),
      paidAt: new Date("2031-06-10T09:00:00Z"),
      createdAt: new Date("2031-06-10T09:00:00Z"),
      payment: { create: { provider: "simulated", reference: `pay_${randomUUID().slice(0, 8)}`, amountMinor: 5_250_000, currency: "NGN", status: "SUCCEEDED" } },
    },
  });
}

beforeEach(resetDatabase);

describe("masking", () => {
  it("keeps enough to read a screen and too little to identify anyone", () => {
    expect(maskEmail("wilson.kings@example.com")).toBe("w••••@example.com");
    expect(maskEmail("not-an-email")).toBe("•••••");
    expect(maskName("Wilson Kings")).toBe("Wilson K.");
    expect(maskName("  Ada   Ngozi  Obi ")).toBe("Ada O.");
    expect(maskName("Cher")).toBe("Cher");
    expect(maskPhone("+234 803 555 0142")).toBe("•••• ••• 42");
  });
});

describe("demo sign-in", () => {
  it("is off unless the store switches it on", async () => {
    const app = buildTestApp();

    expect((await request(app).get("/auth/demo")).body).toEqual({ enabled: false });
    expect((await request(app).post("/auth/demo")).status).toBe(404);
    expect(await db.user.count()).toBe(0);
  });

  it("signs a visitor in as the shared demo viewer, with no password", async () => {
    const app = demoApp();
    expect((await request(app).get("/auth/demo")).body).toEqual({ enabled: true });

    const first = authResponseSchema.parse((await request(app).post("/auth/demo").expect(200)).body);
    const second = authResponseSchema.parse((await request(app).post("/auth/demo").expect(200)).body);

    expect(first.user).toMatchObject({ email: DEMO_VIEWER_EMAIL, role: "DEMO_VIEWER" });
    expect(second.user.id).toBe(first.user.id);
    expect(await db.user.count()).toBe(1);
  });

  it("cannot be used to sign in with a password", async () => {
    const { app } = await demoViewer();

    const response = await request(app).post("/auth/login").send({ email: DEMO_VIEWER_EMAIL, password: "any-password-at-all" });

    expect(response.status).toBe(401);
  });

  it("does not hand the demo role to an account someone registered under the demo address", async () => {
    await createUser({ email: DEMO_VIEWER_EMAIL, password: "customer-password-1" });

    const response = await request(demoApp()).post("/auth/demo");

    expect(response.status).toBe(404);
    expect((await db.user.findUniqueOrThrow({ where: { email: DEMO_VIEWER_EMAIL } })).role).toBe("CUSTOMER");
  });
});

describe("demo viewer in the workspace", () => {
  it("can open every section", async () => {
    const { agent } = await demoViewer();

    for (const path of [
      "/admin/session",
      "/admin/attention",
      "/admin/analytics/summary?days=30",
      "/admin/orders",
      "/admin/products",
      "/admin/categories",
      "/admin/inventory",
      "/admin/customers",
      "/admin/discounts",
      "/admin/reports/sales?from=2031-06-01&to=2031-06-30",
      "/admin/settings/store",
    ]) {
      expect((await agent.get(path)).status, path).toBe(200);
    }
  });

  it("can change nothing", async () => {
    const { agent } = await demoViewer();

    const attempts = [
      agent.post("/admin/categories").send({ name: "Vandalised" }),
      agent.post("/admin/products").send({}),
      agent.delete(`/admin/products/${randomUUID()}`),
      agent.post("/admin/discounts").send({ code: "FREE", type: "PERCENT", value: 90 }),
      agent.post("/admin/orders/CH-DEMQ2345/status").send({ status: "CANCELLED" }),
      agent.post("/admin/inventory/adjustments").send({}),
      agent.patch("/admin/settings/account").send({ name: "Vandal" }),
      agent.post("/admin/settings/password").send({ currentPassword: "x", newPassword: "another-long-password" }),
    ];
    for (const attempt of attempts) {
      const response = await attempt;
      expect(response.status).toBe(403);
      expect(response.body.error.message).toMatch(/read-only merchant demo/);
    }

    expect(await db.category.count()).toBe(0);
    expect(await db.discountCode.count()).toBe(0);
    expect((await db.user.findUniqueOrThrow({ where: { email: DEMO_VIEWER_EMAIL } })).name).toBe("Demo Viewer");
  });

  it("cannot shop, save or review either: the account is shared by every visitor", async () => {
    const { agent } = await demoViewer();

    for (const attempt of [
      agent.post("/cart/items").send({ variantId: randomUUID(), quantity: 1 }),
      agent.post("/checkout").send({}),
      agent.put(`/wishlist/${randomUUID()}`),
      agent.put("/products/some-product/reviews/mine").send({ rating: 1, body: "Vandalised" }),
    ]) {
      expect((await attempt).status).toBe(403);
    }
    expect(await db.cart.count()).toBe(0);
  });

  it("can leave: sign out, or sign in to a real account", async () => {
    const { agent } = await demoViewer();
    await createUser({ email: "shopper@example.com", password: "customer-password-1" });

    await agent.post("/auth/login").send({ email: "shopper@example.com", password: "customer-password-1" }).expect(200);
    expect((await agent.get("/admin/session")).status).toBe(403);

    await agent.post("/auth/demo").expect(200);
    await agent.post("/auth/logout").expect(204);
    expect((await agent.get("/admin/session")).status).toBe(401);
  });

  it("sees customers' personal details masked, where an administrator sees them in full", async () => {
    await seedOrder();
    const { agent: viewer, app } = await demoViewer();
    const { agent: admin } = await signedInAdmin(app);

    const list = adminOrderListSchema.parse((await viewer.get("/admin/orders")).body);
    expect(list.items[0]).toMatchObject({ reference: "CH-DEMQ2345", email: "w••••@example.com", customerName: "Wilson K." });

    const order = adminOrderSchema.parse((await viewer.get("/admin/orders/CH-DEMQ2345")).body.order);
    expect(order.email).toBe("w••••@example.com");
    expect(order.shipping).toMatchObject({ name: "Wilson K.", phone: "•••• ••• 42", line1: "Hidden in the demo", line2: "Hidden in the demo", city: "Lagos" });

    const customers = customerListSchema.parse((await viewer.get("/admin/customers")).body);
    expect(customers.items).toEqual([expect.objectContaining({ name: "Wilson K.", email: "w••••@example.com" })]);

    const csv = (await viewer.get("/admin/reports/export/orders.csv?from=2031-06-01&to=2031-06-30")).text;
    expect(csv).toContain("Wilson K.");
    expect(csv).toContain("w••••@example.com");

    // Nothing the viewer was sent contains the real details.
    const everything = JSON.stringify([list, order, customers]) + csv;
    for (const secret of ["wilson.kings", "Kings", "0142", "803", "Admiralty", "Flat 3"]) expect(everything).not.toContain(secret);

    const full = adminOrderSchema.parse((await admin.get("/admin/orders/CH-DEMQ2345")).body.order);
    expect(full.shipping).toMatchObject({ name: "Wilson Kings", phone: "+234 803 555 0142", line1: "14 Admiralty Way" });
    expect(full.email).toBe("wilson.kings@example.com");
  });

  it("cannot use search to test whether a name or email is a customer", async () => {
    await seedOrder();
    const { agent } = await demoViewer();

    const total = async (path: string) => ((await agent.get(path)).body as { total: number }).total;

    expect(await total("/admin/orders?q=wilson.kings")).toBe(0);
    expect(await total("/admin/orders?q=Kings")).toBe(0);
    expect(await total("/admin/orders?q=CH-DEMQ")).toBe(1);
    // The customer search is ignored altogether, so a miss looks the same as a hit.
    expect(await total("/admin/customers?q=wilson.kings")).toBe(1);
    expect(await total("/admin/customers?q=nobody-by-this-name")).toBe(1);
  });

  it("is not listed among the store's customers", async () => {
    const { agent, app } = await demoViewer();
    const { agent: admin } = await signedInAdmin(app);

    expect(customerListSchema.parse((await admin.get("/admin/customers")).body).total).toBe(0);
    expect(customerListSchema.parse((await agent.get("/admin/customers")).body).total).toBe(0);
  });
});
