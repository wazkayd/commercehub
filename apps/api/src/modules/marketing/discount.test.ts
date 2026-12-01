import { randomUUID } from "node:crypto";
import {
  appliedDiscountSchema,
  checkoutResponseSchema,
  computeDiscountMinor,
  discountInputSchema,
  discountListSchema,
  discountResponseSchema,
} from "@commercehub/contracts";
import request from "supertest";
import { beforeEach, describe, expect, it } from "vitest";
import { buildTestServices, createUser, db, resetDatabase } from "../../../test/helpers";
import { createSimulatedProvider, type SimulatedProvider } from "../payments/simulated.provider";

type Agent = ReturnType<typeof request.agent>;

const LAMP_PRICE = 5_900_000; // ₦59,000
const STANDARD_FEE = 250_000;

let provider: SimulatedProvider;
let app: ReturnType<typeof buildTestServices>["app"];
let orders: ReturnType<typeof buildTestServices>["orders"];
let clock: Date;
let lampId: string;

async function code(data: Partial<Parameters<typeof db.discountCode.create>[0]["data"]> & { code: string }) {
  return db.discountCode.create({ data: { type: "PERCENT", value: 10, ...data } });
}

const used = async (name: string) => (await db.discountCode.findUniqueOrThrow({ where: { code: name } })).timesUsed;

function checkoutBody(overrides: Record<string, unknown> = {}) {
  return {
    idempotencyKey: randomUUID(),
    email: "ada@example.com",
    fullName: "Ada Obi",
    phone: "+234 801 234 5678",
    addressLine1: "12 Marina Road",
    city: "Lagos",
    state: "Lagos",
    deliveryMethod: "STANDARD",
    ...overrides,
  };
}

async function shopper(quantity = 1): Promise<Agent> {
  const agent = request.agent(app);
  await agent.post("/cart/items").send({ variantId: lampId, quantity }).expect(201);
  return agent;
}

const fieldError = (body: { error: { issues?: Array<{ path: string; message: string }> } }) =>
  body.error.issues?.find((issue) => issue.path === "discountCode")?.message;

async function admin(): Promise<Agent> {
  await createUser({ email: "merchant@example.com", password: "merchant-password-1", role: "ADMIN" });
  const agent = request.agent(app);
  await agent.post("/auth/login").send({ email: "merchant@example.com", password: "merchant-password-1" }).expect(200);
  return agent;
}

beforeEach(async () => {
  await resetDatabase();
  const category = await db.category.create({ data: { name: "Lighting", slug: "lighting" } });
  const lamp = await db.product.create({
    data: {
      name: "Luma Desk Lamp",
      slug: "luma-desk-lamp",
      description: "",
      status: "ACTIVE",
      categoryId: category.id,
      variants: { create: [{ sku: "LUMA-01", priceMinor: LAMP_PRICE, stockOnHand: 16, currency: "NGN" }] },
    },
    include: { variants: true },
  });
  lampId = lamp.variants[0]!.id;
  clock = new Date("2031-06-15T12:00:00Z");
  provider = createSimulatedProvider({ webBaseUrl: "http://localhost:3000", signingSecret: "test-signing-secret" });
  ({ app, orders } = buildTestServices({ paymentProvider: provider, now: () => clock }));
});

describe("computeDiscountMinor", () => {
  it("rounds a percentage down to a whole minor unit", () => {
    expect(computeDiscountMinor("PERCENT", 15, 999_99)).toBe(14_999);
  });

  it("never leaves less than ₦100 to pay for the items", () => {
    expect(computeDiscountMinor("FIXED", 5_000_000, 3_000_000)).toBe(2_990_000);
    expect(computeDiscountMinor("PERCENT", 90, 50_000)).toBe(40_000);
    expect(computeDiscountMinor("FIXED", 1_000, 10_000)).toBe(0);
  });
});

describe("a discount code at checkout", () => {
  it("takes a percentage off the items, leaves delivery alone, and charges the reduced total", async () => {
    await code({ code: "WELCOME10" });
    const agent = await shopper();

    const response = await agent.post("/checkout").send(checkoutBody({ discountCode: " welcome10 " }));

    expect(response.status).toBe(201);
    const { order, paymentUrl } = checkoutResponseSchema.parse(response.body);
    expect(order).toMatchObject({
      subtotalMinor: LAMP_PRICE,
      discountMinor: 590_000,
      discountCode: "WELCOME10",
      deliveryMinor: STANDARD_FEE,
      totalMinor: LAMP_PRICE - 590_000 + STANDARD_FEE,
    });
    const payment = await db.payment.findUniqueOrThrow({ where: { reference: new URL(paymentUrl).searchParams.get("reference")! } });
    expect(payment.amountMinor).toBe(order.totalMinor);
    expect(await used("WELCOME10")).toBe(1);
  });

  it("ignores any amount the browser sends: only the code is read", async () => {
    await code({ code: "WELCOME10" });
    const agent = await shopper();

    const response = await agent.post("/checkout").send(checkoutBody({ discountCode: "WELCOME10", discountMinor: 5_000_000, totalMinor: 1 }));

    expect(checkoutResponseSchema.parse(response.body).order.discountMinor).toBe(590_000);
  });

  it("previews the same amount before the order is placed, without using the code up", async () => {
    await code({ code: "SAVE2000", type: "FIXED", value: 200_000 });
    const agent = await shopper(2);

    const preview = await agent.post("/checkout/discount").send({ code: "save2000" });

    expect(preview.status).toBe(200);
    expect(appliedDiscountSchema.parse(preview.body)).toEqual({ code: "SAVE2000", type: "FIXED", value: 200_000, discountMinor: 200_000 });
    expect(await used("SAVE2000")).toBe(0);
  });

  it.each([
    ["a code that does not exist", {}, "NOPE", "That code is not valid."],
    ["a code that is switched off", { isActive: false }, "XYZ", "That code is not valid."],
    ["a code that has not started", { startsAt: new Date("2031-07-01T00:00:00Z") }, "XYZ", "That code is not active yet."],
    ["a code that has ended", { endsAt: new Date("2031-06-01T00:00:00Z") }, "XYZ", "That code has expired."],
    ["a code with no uses left", { usageLimit: 3, timesUsed: 3 }, "XYZ", "That code has reached its usage limit."],
    ["an order below the minimum spend", { minSubtotalMinor: 10_000_000 }, "XYZ", "Spend ₦100,000.00 or more to use this code."],
  ])("refuses %s, and places no order", async (_case, data, entered, message) => {
    await code({ code: "XYZ", ...data });
    const agent = await shopper();

    const response = await agent.post("/checkout").send(checkoutBody({ discountCode: entered }));

    expect(response.status).toBe(400);
    expect(fieldError(response.body)).toBe(message);
    expect(await db.order.count()).toBe(0);
    expect((await db.productVariant.findUniqueOrThrow({ where: { id: lampId } })).stockOnHand).toBe(16);
  });

  it("gives the last use to only one of two simultaneous orders", async () => {
    await code({ code: "ONCE", usageLimit: 1 });
    const [first, second] = await Promise.all([shopper(), shopper()]);

    const responses = await Promise.all([
      first.post("/checkout").send(checkoutBody({ discountCode: "ONCE" })),
      second.post("/checkout").send(checkoutBody({ discountCode: "ONCE" })),
    ]);

    expect(responses.map((response) => response.status).sort()).toEqual([201, 400]);
    expect(await used("ONCE")).toBe(1);
    expect(await db.order.count()).toBe(1);
    // The refused order reserved nothing.
    expect((await db.productVariant.findUniqueOrThrow({ where: { id: lampId } })).stockOnHand).toBe(15);
  });

  it("returns the same order, and uses the code once, when a checkout is submitted twice", async () => {
    await code({ code: "WELCOME10" });
    const agent = await shopper();
    const body = checkoutBody({ discountCode: "WELCOME10" });

    const first = await agent.post("/checkout").send(body).expect(201);
    const second = await agent.post("/checkout").send(body).expect(201);

    expect(second.body.order.reference).toBe(first.body.order.reference);
    expect(await used("WELCOME10")).toBe(1);
  });

  it("gives the use back when the order is never paid for", async () => {
    await code({ code: "ONCE", usageLimit: 1 });
    const agent = await shopper();
    await agent.post("/checkout").send(checkoutBody({ discountCode: "ONCE" })).expect(201);
    expect(await used("ONCE")).toBe(1);

    clock = new Date(clock.getTime() + 16 * 60_000);
    await orders.expireStaleOrders();

    expect(await used("ONCE")).toBe(0);
  });

  it("keeps the use when the customer pays, and keeps the code on the order if the code is later deleted", async () => {
    const row = await code({ code: "WELCOME10" });
    const agent = await shopper();
    const placed = checkoutResponseSchema.parse((await agent.post("/checkout").send(checkoutBody({ discountCode: "WELCOME10" }))).body);
    const reference = new URL(placed.paymentUrl).searchParams.get("reference")!;
    provider.decide(reference, "success");
    await agent.post("/payments/verify").send({ reference }).expect(200);
    expect(await used("WELCOME10")).toBe(1);

    await db.discountCode.delete({ where: { id: row.id } });

    const order = await db.order.findUniqueOrThrow({ where: { reference: placed.order.reference } });
    expect(order).toMatchObject({ status: "PAID", discountCode: "WELCOME10", discountMinor: 590_000, discountCodeId: null });
  });

  it("places an ordinary order when no code is given", async () => {
    const agent = await shopper();

    const { order } = checkoutResponseSchema.parse((await agent.post("/checkout").send(checkoutBody())).body);

    expect(order).toMatchObject({ discountMinor: 0, discountCode: null, totalMinor: LAMP_PRICE + STANDARD_FEE });
  });
});

describe("managing discount codes", () => {
  const input = (overrides: Record<string, unknown> = {}) => ({ code: "spring20", type: "PERCENT", value: 20, ...overrides });

  it("is for administrators only", async () => {
    await createUser({ email: "shopper@example.com", password: "shopper-password-1" });
    const customer = request.agent(app);
    await customer.post("/auth/login").send({ email: "shopper@example.com", password: "shopper-password-1" }).expect(200);

    expect((await request(app).get("/admin/discounts")).status).toBe(401);
    expect((await customer.get("/admin/discounts")).status).toBe(403);
    expect((await customer.post("/admin/discounts").send(input())).status).toBe(403);
    expect(await db.discountCode.count()).toBe(0);
  });

  it("creates a code in upper case and lists it with its state", async () => {
    const agent = await admin();

    const created = await agent.post("/admin/discounts").send(input({ description: "Spring offer", usageLimit: 50 }));

    expect(created.status).toBe(201);
    expect(discountResponseSchema.parse(created.body).discount).toMatchObject({ code: "SPRING20", state: "active", timesUsed: 0, usageLimit: 50 });
    const list = discountListSchema.parse((await agent.get("/admin/discounts")).body);
    expect(list.items.map((item) => item.code)).toEqual(["SPRING20"]);
  });

  it("reports each state a code can be in", async () => {
    await code({ code: "LIVE" });
    await code({ code: "LATER", startsAt: new Date("2031-07-01T00:00:00Z") });
    await code({ code: "OVER", endsAt: new Date("2031-06-01T00:00:00Z") });
    await code({ code: "GONE", usageLimit: 2, timesUsed: 2 });
    await code({ code: "OFF", isActive: false });
    const agent = await admin();

    const list = discountListSchema.parse((await agent.get("/admin/discounts")).body);

    expect(Object.fromEntries(list.items.map((item) => [item.code, item.state]))).toEqual({
      LIVE: "active",
      LATER: "scheduled",
      OVER: "expired",
      GONE: "used_up",
      OFF: "paused",
    });
  });

  it.each([
    ["a percentage above 90", { value: 95 }, "value"],
    ["a value of zero", { value: 0 }, "value"],
    ["a code with spaces", { code: "two words" }, "code"],
    ["an end before the start", { startsAt: "2031-07-02T00:00:00Z", endsAt: "2031-07-01T00:00:00Z" }, "endsAt"],
  ])("rejects %s", async (_case, overrides, path) => {
    const agent = await admin();

    const response = await agent.post("/admin/discounts").send(input(overrides));

    expect(response.status).toBe(400);
    expect(response.body.error.issues.map((issue: { path: string }) => issue.path)).toContain(path);
  });

  it("refuses a second code with the same name, whatever its case", async () => {
    const agent = await admin();
    await agent.post("/admin/discounts").send(input()).expect(201);

    const duplicate = await agent.post("/admin/discounts").send(input({ code: "Spring20" }));

    expect(duplicate.status).toBe(400);
    expect(duplicate.body.error.issues[0]).toMatchObject({ path: "code" });
  });

  it("updates a code, but will not set the limit below the uses already taken", async () => {
    const row = await code({ code: "SPRING20", value: 20, usageLimit: 10, timesUsed: 4 });
    const agent = await admin();

    const paused = await agent.put(`/admin/discounts/${row.id}`).send(input({ code: "SPRING20", usageLimit: 10, isActive: false }));
    expect(discountResponseSchema.parse(paused.body).discount.state).toBe("paused");

    const tooLow = await agent.put(`/admin/discounts/${row.id}`).send(input({ code: "SPRING20", usageLimit: 3 }));
    expect(tooLow.status).toBe(400);
    expect(tooLow.body.error.issues[0]).toMatchObject({ path: "usageLimit" });
  });

  it("deletes a code, and answers 404 for one that is not there", async () => {
    const row = await code({ code: "SPRING20" });
    const agent = await admin();

    expect((await agent.delete(`/admin/discounts/${row.id}`)).status).toBe(204);
    expect((await agent.delete(`/admin/discounts/${row.id}`)).status).toBe(404);
    expect((await agent.delete("/admin/discounts/not-an-id")).status).toBe(404);
  });

  it("normalises input the same way the form will send it", () => {
    const parsed = discountInputSchema.parse({ code: " welcome10 ", type: "PERCENT", value: 10 });

    expect(parsed).toMatchObject({ code: "WELCOME10", minSubtotalMinor: 0, usageLimit: null, startsAt: null, endsAt: null, isActive: true });
  });
});
