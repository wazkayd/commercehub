import { randomUUID } from "node:crypto";
import { checkoutResponseSchema, orderResponseSchema, verifyPaymentResponseSchema } from "@commercehub/contracts";
import request from "supertest";
import { beforeEach, describe, expect, it } from "vitest";
import { buildTestServices, createUser, db, findSetCookie, resetDatabase } from "../../../test/helpers";
import type { PaymentProvider } from "../payments/payment-provider";
import { createSimulatedProvider, type SimulatedProvider } from "../payments/simulated.provider";

type Agent = ReturnType<typeof request.agent>;

const PASSWORD = "shopper-password-1";
const STANDARD_FEE = 250_000;
const EXPRESS_FEE = 500_000;

let provider: SimulatedProvider;
let app: ReturnType<typeof buildTestServices>["app"];
let orders: ReturnType<typeof buildTestServices>["orders"];
let clock: Date;
let ids: { black: string; silver: string; lamp: string };

function build(overrides: { paymentProvider?: PaymentProvider } = {}) {
  ({ app, orders } = buildTestServices({ paymentProvider: provider, now: () => clock, ...overrides }));
}

async function seedCatalogue() {
  const category = await db.category.create({ data: { name: "Audio", slug: "audio" } });
  const nova = await db.product.create({
    data: {
      name: "Nova Wireless Headphones",
      slug: "nova-wireless-headphones",
      description: "",
      status: "ACTIVE",
      categoryId: category.id,
      optionName: "Colour",
      variants: {
        create: [
          { sku: "NOVA-BLK", optionValue: "Black", priceMinor: 8_900_000, stockOnHand: 24, currency: "NGN", position: 0 },
          { sku: "NOVA-SLV", optionValue: "Silver", priceMinor: 9_500_000, stockOnHand: 1, currency: "NGN", position: 1 },
        ],
      },
    },
    include: { variants: { orderBy: { position: "asc" } } },
  });
  const lamp = await db.product.create({
    data: {
      name: "Luma Desk Lamp",
      slug: "luma-desk-lamp",
      description: "",
      status: "ACTIVE",
      categoryId: category.id,
      variants: { create: [{ sku: "LUMA-01", priceMinor: 5_900_000, stockOnHand: 16, currency: "NGN" }] },
    },
    include: { variants: true },
  });
  return { black: nova.variants[0]!.id, silver: nova.variants[1]!.id, lamp: lamp.variants[0]!.id };
}

function checkoutBody(overrides: Record<string, unknown> = {}) {
  return {
    idempotencyKey: randomUUID(),
    email: "Ada@Example.com",
    fullName: "Ada Obi",
    phone: "+234 801 234 5678",
    addressLine1: "12 Marina Road",
    city: "Lagos",
    state: "Lagos",
    deliveryMethod: "STANDARD",
    ...overrides,
  };
}

async function addToCart(agent: Agent, variantId: string, quantity = 1) {
  await agent.post("/cart/items").send({ variantId, quantity }).expect(201);
}

/** A guest with one lamp in the cart who has placed an order and not yet paid. */
async function placeOrder(agent: Agent = request.agent(app), variantId = ids.lamp, quantity = 1) {
  await addToCart(agent, variantId, quantity);
  const response = await agent.post("/checkout").send(checkoutBody()).expect(201);
  const { order, paymentUrl } = checkoutResponseSchema.parse(response.body);
  const paymentReference = new URL(paymentUrl).searchParams.get("reference")!;
  return { agent, order, paymentReference };
}

const stockOf = async (variantId: string) => (await db.productVariant.findUniqueOrThrow({ where: { id: variantId } })).stockOnHand;
const orderStatus = async (reference: string) => (await db.order.findUniqueOrThrow({ where: { reference } })).status;
const paymentStatus = async (reference: string) => (await db.payment.findUniqueOrThrow({ where: { reference } })).status;

function webhook(body: Record<string, unknown>, signature?: string) {
  const raw = JSON.stringify(body);
  return request(app)
    .post("/webhooks/payments/simulated")
    .set("content-type", "application/json")
    .set("x-simulated-signature", signature ?? provider.signWebhook(raw))
    .send(raw);
}

const successEvent = (reference: string, amountMinor: number, id = "evt_1") => ({
  id,
  type: "charge.success",
  reference,
  amountMinor,
  currency: "NGN",
});

beforeEach(async () => {
  await resetDatabase();
  ids = await seedCatalogue();
  clock = new Date();
  provider = createSimulatedProvider({ webBaseUrl: "http://localhost:3000", signingSecret: "test-signing-secret" });
  build();
});

describe("placing an order", () => {
  it("creates a pending order with totals computed on the server and sends the customer to pay", async () => {
    const agent = request.agent(app);
    await addToCart(agent, ids.black, 2);
    await addToCart(agent, ids.lamp, 1);

    const response = await agent.post("/checkout").send(checkoutBody());

    expect(response.status).toBe(201);
    const { order, paymentUrl } = checkoutResponseSchema.parse(response.body);
    expect(order).toMatchObject({
      status: "PENDING_PAYMENT",
      email: "ada@example.com",
      currency: "NGN",
      subtotalMinor: 2 * 8_900_000 + 5_900_000,
      deliveryMinor: 0, // over the free-delivery threshold
      totalMinor: 23_700_000,
      shipping: { name: "Ada Obi", city: "Lagos", state: "Lagos", line2: null },
      paidAt: null,
    });
    expect(order.reference).toMatch(/^CH-[2-9A-Z]{8}$/);
    expect(order.items).toEqual([
      expect.objectContaining({ sku: "NOVA-BLK", optionValue: "Black", unitPriceMinor: 8_900_000, quantity: 2, lineTotalMinor: 17_800_000 }),
      expect.objectContaining({ sku: "LUMA-01", unitPriceMinor: 5_900_000, quantity: 1, lineTotalMinor: 5_900_000 }),
    ]);
    expect(paymentUrl).toMatch(/^http:\/\/localhost:3000\/checkout\/simulated-payment\?reference=chp_[0-9a-f]{24}$/);
  });

  it.each([
    ["standard delivery under the free threshold", "STANDARD", STANDARD_FEE],
    ["express delivery", "EXPRESS", EXPRESS_FEE],
  ])("charges the fee for %s", async (_label, deliveryMethod, fee) => {
    const agent = request.agent(app);
    await addToCart(agent, ids.lamp, 1);

    const response = await agent.post("/checkout").send(checkoutBody({ deliveryMethod }));

    expect(checkoutResponseSchema.parse(response.body).order).toMatchObject({ deliveryMinor: fee, totalMinor: 5_900_000 + fee });
  });

  it("ignores prices, totals and items sent by the client", async () => {
    const agent = request.agent(app);
    await addToCart(agent, ids.lamp, 1);

    const response = await agent.post("/checkout").send(
      checkoutBody({
        totalMinor: 1,
        subtotalMinor: 1,
        deliveryMinor: 0,
        status: "PAID",
        items: [{ variantId: ids.black, quantity: 10, unitPriceMinor: 1 }],
      }),
    );

    const { order } = checkoutResponseSchema.parse(response.body);
    expect(order).toMatchObject({ status: "PENDING_PAYMENT", subtotalMinor: 5_900_000, totalMinor: 5_900_000 + STANDARD_FEE });
    expect(order.items.map((item) => item.sku)).toEqual(["LUMA-01"]);
    const payment = await db.payment.findFirstOrThrow();
    expect(payment.amountMinor).toBe(5_900_000 + STANDARD_FEE);
  });

  it("reserves stock immediately and records why in the inventory ledger", async () => {
    const { order } = await placeOrder(request.agent(app), ids.lamp, 3);

    expect(await stockOf(ids.lamp)).toBe(13);
    const movements = await db.inventoryMovement.findMany();
    expect(movements).toEqual([expect.objectContaining({ variantId: ids.lamp, quantityDelta: -3, reason: "RESERVATION" })]);
    expect((await db.order.findUniqueOrThrow({ where: { reference: order.reference } })).id).toBe(movements[0]!.orderId);
  });

  it("keeps the cart until payment is confirmed", async () => {
    const { agent } = await placeOrder();

    expect((await agent.get("/cart")).body.cart.items).toHaveLength(1);
  });

  it("snapshots item details, so later catalogue edits do not change the order", async () => {
    const { agent, order } = await placeOrder();
    await db.product.updateMany({ data: { name: "Renamed" } });
    await db.productVariant.updateMany({ data: { priceMinor: 1 } });

    const reloaded = orderResponseSchema.parse((await agent.get(`/orders/${order.reference}`)).body).order;

    expect(reloaded.items[0]).toMatchObject({ productName: "Luma Desk Lamp", unitPriceMinor: 5_900_000 });
    expect(reloaded.totalMinor).toBe(order.totalMinor);
  });

  it.each([
    [{ email: "not-an-email" }, "email"],
    [{ phone: "call me" }, "phone"],
    [{ state: "Atlantis" }, "state"],
    [{ addressLine1: " " }, "addressLine1"],
    [{ deliveryMethod: "TELEPORT" }, "deliveryMethod"],
    [{ idempotencyKey: "not-a-uuid" }, "idempotencyKey"],
  ])("rejects invalid details %j and reserves nothing", async (overrides, field) => {
    const agent = request.agent(app);
    await addToCart(agent, ids.lamp, 1);

    const response = await agent.post("/checkout").send(checkoutBody(overrides));

    expect(response.status).toBe(400);
    expect(response.body.error.issues.map((issue: { path: string }) => issue.path)).toContain(field);
    expect(await db.order.count()).toBe(0);
    expect(await stockOf(ids.lamp)).toBe(16);
  });

  it("refuses an empty cart, and a visitor with no cart at all", async () => {
    const agent = request.agent(app);
    await addToCart(agent, ids.lamp, 1);
    const cart = (await agent.get("/cart")).body.cart;
    await agent.delete(`/cart/items/${cart.items[0].id}`);

    expect((await agent.post("/checkout").send(checkoutBody())).status).toBe(409);
    expect((await request(app).post("/checkout").send(checkoutBody())).status).toBe(409);
    expect(await db.order.count()).toBe(0);
  });
});

describe("checkout against a changed catalogue", () => {
  it("refuses to charge a price the customer has not seen", async () => {
    const agent = request.agent(app);
    await addToCart(agent, ids.lamp, 1);
    await db.productVariant.update({ where: { id: ids.lamp }, data: { priceMinor: 6_500_000 } });

    const response = await agent.post("/checkout").send(checkoutBody());

    expect(response.status).toBe(409);
    expect(response.body.error.message).toMatch(/Review your cart/);
    expect(await db.order.count()).toBe(0);
  });

  it("refuses when stock has fallen below the cart quantity", async () => {
    const agent = request.agent(app);
    await addToCart(agent, ids.lamp, 5);
    await db.productVariant.update({ where: { id: ids.lamp }, data: { stockOnHand: 2 } });

    const response = await agent.post("/checkout").send(checkoutBody());

    expect(response.status).toBe(409);
    expect(await db.order.count()).toBe(0);
    expect(await stockOf(ids.lamp)).toBe(2);
  });

  it("refuses when a product was withdrawn after being added", async () => {
    const agent = request.agent(app);
    await addToCart(agent, ids.lamp, 1);
    await db.product.updateMany({ where: { slug: "luma-desk-lamp" }, data: { status: "ARCHIVED" } });

    expect((await agent.post("/checkout").send(checkoutBody())).status).toBe(409);
  });

  it("reserves nothing at all when any one line cannot be fulfilled", async () => {
    const agent = request.agent(app);
    await addToCart(agent, ids.lamp, 2);
    await addToCart(agent, ids.silver, 1);
    await db.productVariant.update({ where: { id: ids.silver }, data: { stockOnHand: 0 } });

    const response = await agent.post("/checkout").send(checkoutBody());

    expect(response.status).toBe(409);
    expect(await stockOf(ids.lamp)).toBe(16);
    expect(await db.inventoryMovement.count()).toBe(0);
  });
});

describe("overselling", () => {
  it("lets only one of two simultaneous buyers take the last unit", async () => {
    const first = request.agent(app);
    const second = request.agent(app);
    await addToCart(first, ids.silver, 1); // one in stock
    await addToCart(second, ids.silver, 1);

    const responses = await Promise.all([
      first.post("/checkout").send(checkoutBody()),
      second.post("/checkout").send(checkoutBody()),
    ]);

    expect(responses.map((response) => response.status).sort()).toEqual([201, 409]);
    expect(await stockOf(ids.silver)).toBe(0);
    expect(await db.order.count()).toBe(1);
  });

  it("never drives stock negative across many simultaneous checkouts", async () => {
    await db.productVariant.update({ where: { id: ids.lamp }, data: { stockOnHand: 3 } });
    const agents = await Promise.all(
      Array.from({ length: 6 }, async () => {
        const agent = request.agent(app);
        await addToCart(agent, ids.lamp, 1);
        return agent;
      }),
    );

    const responses = await Promise.all(agents.map((agent) => agent.post("/checkout").send(checkoutBody())));

    expect(responses.filter((response) => response.status === 201)).toHaveLength(3);
    expect(responses.filter((response) => response.status === 409)).toHaveLength(3);
    expect(await stockOf(ids.lamp)).toBe(0);
  });
});

describe("duplicate submission", () => {
  it("returns the same order for a repeated request with the same key", async () => {
    const agent = request.agent(app);
    await addToCart(agent, ids.lamp, 2);
    const body = checkoutBody();

    const first = checkoutResponseSchema.parse((await agent.post("/checkout").send(body).expect(201)).body);
    const second = checkoutResponseSchema.parse((await agent.post("/checkout").send(body).expect(201)).body);

    expect(second.order.reference).toBe(first.order.reference);
    expect(second.paymentUrl).toBe(first.paymentUrl);
    expect(await db.order.count()).toBe(1);
    expect(await db.payment.count()).toBe(1);
    expect(await stockOf(ids.lamp)).toBe(14); // reserved once, not twice
  });

  it("creates one order when the button is double-clicked", async () => {
    const agent = request.agent(app);
    await addToCart(agent, ids.lamp, 2);
    const body = checkoutBody();

    const responses = await Promise.all([agent.post("/checkout").send(body), agent.post("/checkout").send(body)]);

    expect(responses.map((response) => response.status)).toEqual([201, 201]);
    expect(new Set(responses.map((response) => response.body.order.reference)).size).toBe(1);
    expect(await db.order.count()).toBe(1);
    expect(await stockOf(ids.lamp)).toBe(14);
  });

  it("does not hand one visitor's order to another who reuses the key", async () => {
    const owner = request.agent(app);
    const other = request.agent(app);
    await addToCart(owner, ids.lamp, 1);
    await addToCart(other, ids.black, 1);
    const body = checkoutBody();
    await owner.post("/checkout").send(body).expect(201);

    const response = await other.post("/checkout").send(body);

    expect(response.status).toBe(409);
    expect(response.body.order).toBeUndefined();
  });
});

describe("when the payment provider cannot be reached", () => {
  it("cancels the order, returns the stock and tells the customer they were not charged", async () => {
    build({
      paymentProvider: {
        ...provider,
        initialize: async () => {
          throw new Error("connect ETIMEDOUT");
        },
      },
    });
    const agent = request.agent(app);
    await addToCart(agent, ids.lamp, 2);

    const response = await agent.post("/checkout").send(checkoutBody());

    expect(response.status).toBe(503);
    expect(response.body.error.message).toMatch(/not been charged/);
    expect(JSON.stringify(response.body)).not.toContain("ETIMEDOUT");
    expect((await db.order.findFirstOrThrow()).status).toBe("CANCELLED");
    expect((await db.payment.findFirstOrThrow()).status).toBe("FAILED");
    expect(await stockOf(ids.lamp)).toBe(16);
  });
});

describe("confirming payment after returning from the payment page", () => {
  const verify = (agent: Agent, reference: string) => agent.post("/payments/verify").send({ reference });

  it("does not treat the customer's return as payment", async () => {
    const { agent, order, paymentReference } = await placeOrder();

    const response = await verify(agent, paymentReference); // nothing was paid

    expect(verifyPaymentResponseSchema.parse(response.body)).toEqual({ outcome: "pending", orderReference: order.reference });
    expect(await orderStatus(order.reference)).toBe("PENDING_PAYMENT");
    expect(await paymentStatus(paymentReference)).toBe("INITIALIZED");
  });

  it("marks the order paid once the provider confirms, and empties the purchased items from the cart", async () => {
    const { agent, order, paymentReference } = await placeOrder(request.agent(app), ids.lamp, 2);
    await addToCart(agent, ids.black, 1); // added after ordering; must survive
    provider.decide(paymentReference, "success");

    const response = await verify(agent, paymentReference);

    expect(verifyPaymentResponseSchema.parse(response.body).outcome).toBe("paid");
    const paid = await db.order.findUniqueOrThrow({ where: { reference: order.reference } });
    expect(paid.status).toBe("PAID");
    expect(paid.paidAt).not.toBeNull();
    expect(await stockOf(ids.lamp)).toBe(14); // stays deducted
    expect((await agent.get("/cart")).body.cart.items.map((line: { sku: string }) => line.sku)).toEqual(["NOVA-BLK"]);
  });

  it("cancels the order and returns the stock when the provider reports failure", async () => {
    const { agent, order, paymentReference } = await placeOrder(request.agent(app), ids.lamp, 2);
    provider.decide(paymentReference, "failure");

    const response = await verify(agent, paymentReference);

    expect(verifyPaymentResponseSchema.parse(response.body).outcome).toBe("failed");
    expect(await orderStatus(order.reference)).toBe("CANCELLED");
    expect(await paymentStatus(paymentReference)).toBe("FAILED");
    expect(await stockOf(ids.lamp)).toBe(16);
    expect((await agent.get("/cart")).body.cart.items).toHaveLength(1); // cart untouched, ready to retry
    const reasons = (await db.inventoryMovement.findMany({ orderBy: { createdAt: "asc" } })).map((m) => [m.reason, m.quantityDelta]);
    expect(reasons).toEqual([["RESERVATION", -2], ["RELEASE", 2]]);
  });

  it("a failed payment can never become paid by asking again", async () => {
    const { agent, order, paymentReference } = await placeOrder();
    provider.decide(paymentReference, "failure");
    await verify(agent, paymentReference);

    provider.decide(paymentReference, "success"); // ignored: the payment is already decided
    const again = await verify(agent, paymentReference);

    expect(again.body.outcome).toBe("failed");
    expect(await orderStatus(order.reference)).toBe("CANCELLED");
  });

  it("gives the same answer however many times it is asked, and pays once", async () => {
    const { agent, order, paymentReference } = await placeOrder(request.agent(app), ids.lamp, 2);
    provider.decide(paymentReference, "success");

    const responses = await Promise.all([verify(agent, paymentReference), verify(agent, paymentReference), verify(agent, paymentReference)]);

    expect(responses.map((response) => response.body.outcome)).toEqual(["paid", "paid", "paid"]);
    const history = await db.orderStatusHistory.findMany({ where: { toStatus: "PAID" } });
    expect(history).toHaveLength(1);
    expect(await orderStatus(order.reference)).toBe("PAID");
    expect(await stockOf(ids.lamp)).toBe(14);
  });

  it("reports pending, and changes nothing, when the provider cannot be reached", async () => {
    // Plain requests with an explicit Cookie header, so the same visitor can be replayed
    // against an app rebuilt with a failing provider.
    const added = await request(app).post("/cart/items").send({ variantId: ids.lamp, quantity: 1 }).expect(201);
    const cookie = findSetCookie(added.headers, "ch_cart")!.split(";")[0]!;
    const placed = await request(app).post("/checkout").set("Cookie", cookie).send(checkoutBody()).expect(201);
    const { order, paymentUrl } = checkoutResponseSchema.parse(placed.body);
    const paymentReference = new URL(paymentUrl).searchParams.get("reference")!;
    provider.decide(paymentReference, "success");
    build({
      paymentProvider: {
        ...provider,
        verify: async () => {
          throw new Error("provider down");
        },
      },
    });

    const response = await request(app).post("/payments/verify").set("Cookie", cookie).send({ reference: paymentReference });

    expect(response.body.outcome).toBe("pending");
    expect(await orderStatus(order.reference)).toBe("PENDING_PAYMENT");
  });
  it("will not confirm or reveal another visitor's payment", async () => {
    const { paymentReference } = await placeOrder();
    provider.decide(paymentReference, "success");

    const response = await request.agent(app).post("/payments/verify").send({ reference: paymentReference });

    expect(response.status).toBe(404);
    expect(await paymentStatus(paymentReference)).toBe("INITIALIZED");
  });
});

describe("payment webhook", () => {
  it("marks the order paid on a correctly signed success event", async () => {
    const { order, paymentReference } = await placeOrder();

    const response = await webhook(successEvent(paymentReference, order.totalMinor));

    expect(response.status).toBe(200);
    expect(await orderStatus(order.reference)).toBe("PAID");
    expect(await paymentStatus(paymentReference)).toBe("SUCCEEDED");
  });

  it.each([
    ["a forged signature", "ab".repeat(64)],
    ["an empty signature", ""],
    ["a signature that is not hex", "not-a-signature"],
  ])("rejects %s and changes nothing", async (_label, signature) => {
    const { order, paymentReference } = await placeOrder();

    const response = await webhook(successEvent(paymentReference, order.totalMinor), signature);

    expect(response.status).toBe(401);
    expect(await orderStatus(order.reference)).toBe("PENDING_PAYMENT");
    expect(await db.paymentEvent.count()).toBe(0);
  });

  it("rejects a body altered after it was signed", async () => {
    const { order, paymentReference } = await placeOrder();
    const genuine = JSON.stringify(successEvent("chp_someone_elses_payment", order.totalMinor));
    const signature = provider.signWebhook(genuine);

    const response = await webhook(successEvent(paymentReference, order.totalMinor), signature);

    expect(response.status).toBe(401);
    expect(await orderStatus(order.reference)).toBe("PENDING_PAYMENT");
  });

  it("rejects a request with no signature header", async () => {
    const { order, paymentReference } = await placeOrder();

    const response = await request(app)
      .post("/webhooks/payments/simulated")
      .set("content-type", "application/json")
      .send(JSON.stringify(successEvent(paymentReference, order.totalMinor)));

    expect(response.status).toBe(401);
  });

  it("handles a redelivered event once", async () => {
    const { agent, order, paymentReference } = await placeOrder(request.agent(app), ids.lamp, 2);
    const event = successEvent(paymentReference, order.totalMinor);

    const responses = [await webhook(event), await webhook(event), await webhook(event)];

    expect(responses.map((response) => response.status)).toEqual([200, 200, 200]);
    expect(await db.paymentEvent.count()).toBe(1);
    expect(await db.orderStatusHistory.count({ where: { toStatus: "PAID" } })).toBe(1);
    expect(await stockOf(ids.lamp)).toBe(14);
    expect((await agent.get("/cart")).body.cart.items).toEqual([]);
  });

  it("pays once when the webhook and the customer's return arrive together", async () => {
    const { agent, order, paymentReference } = await placeOrder();
    provider.decide(paymentReference, "success");

    await Promise.all([
      webhook(successEvent(paymentReference, order.totalMinor)),
      agent.post("/payments/verify").send({ reference: paymentReference }),
      webhook(successEvent(paymentReference, order.totalMinor, "evt_2")),
    ]);

    expect(await orderStatus(order.reference)).toBe("PAID");
    expect(await db.orderStatusHistory.count({ where: { toStatus: "PAID" } })).toBe(1);
  });

  it("refuses to honour a payment for the wrong amount and flags it for refund", async () => {
    const { order, paymentReference } = await placeOrder(request.agent(app), ids.lamp, 2);

    const response = await webhook(successEvent(paymentReference, 100)); // paid ₦1.00 for a ₦120,500 order

    expect(response.status).toBe(200);
    expect(await orderStatus(order.reference)).toBe("CANCELLED");
    const payment = await db.payment.findUniqueOrThrow({ where: { reference: paymentReference } });
    expect(payment).toMatchObject({ status: "REFUND_DUE", failureReason: "amount_mismatch" });
    expect(await stockOf(ids.lamp)).toBe(16);
  });

  it("acknowledges and records an event for a payment it does not know", async () => {
    const response = await webhook(successEvent("chp_unknown_reference", 1_000));

    expect(response.status).toBe(200);
    expect(await db.paymentEvent.findFirstOrThrow()).toMatchObject({ outcome: "unknown_reference", reference: "chp_unknown_reference" });
  });

  it("records, but does not act on, event types it does not handle", async () => {
    const { order, paymentReference } = await placeOrder();

    const response = await webhook({ id: "evt_9", type: "transfer.success", reference: paymentReference });

    expect(response.status).toBe(200);
    expect(await orderStatus(order.reference)).toBe("PENDING_PAYMENT");
    expect((await db.paymentEvent.findFirstOrThrow()).outcome).toBe("ignored");
  });

  it("is reachable without a browser origin, unlike customer endpoints", async () => {
    const { order, paymentReference } = await placeOrder();
    const raw = JSON.stringify(successEvent(paymentReference, order.totalMinor));

    const response = await request(app)
      .post("/webhooks/payments/simulated")
      .set("content-type", "application/json")
      .set("Origin", "https://provider.example")
      .set("x-simulated-signature", provider.signWebhook(raw))
      .send(raw);

    expect(response.status).toBe(200);
  });

  it("stores a receipt without card or customer details", async () => {
    const { order, paymentReference } = await placeOrder();

    await webhook({ ...successEvent(paymentReference, order.totalMinor), card: { last4: "4081" }, customerEmail: "ada@example.com" });

    const receipt = JSON.stringify((await db.paymentEvent.findFirstOrThrow()).summary);
    expect(receipt).not.toContain("4081");
    expect(receipt).not.toContain("ada@example.com");
  });
});

describe("unpaid orders past their payment window", () => {
  const minutes = (n: number) => new Date(clock.getTime() + n * 60_000);

  it("leaves an order alone while its window is open", async () => {
    const { order } = await placeOrder();
    clock = minutes(14);

    expect(await orders.expireStaleOrders()).toBe(0);
    expect(await orderStatus(order.reference)).toBe("PENDING_PAYMENT");
  });

  it("cancels the order and returns its stock once the window has passed", async () => {
    const { order, paymentReference } = await placeOrder(request.agent(app), ids.lamp, 4);
    clock = minutes(16);

    expect(await orders.expireStaleOrders()).toBe(1);

    expect(await orderStatus(order.reference)).toBe("CANCELLED");
    expect(await paymentStatus(paymentReference)).toBe("FAILED");
    expect(await stockOf(ids.lamp)).toBe(16);
    expect(await orders.expireStaleOrders()).toBe(0); // nothing left to do; stock is not returned twice
    expect(await stockOf(ids.lamp)).toBe(16);
  });

  it("honours a payment that succeeded but was never reported, instead of cancelling it", async () => {
    const { order, paymentReference } = await placeOrder();
    provider.decide(paymentReference, "success"); // paid, but no webhook and the customer never returned
    clock = minutes(16);

    await orders.expireStaleOrders();

    expect(await orderStatus(order.reference)).toBe("PAID");
  });

  it("accepts a late payment when the stock is still available", async () => {
    const { order, paymentReference } = await placeOrder(request.agent(app), ids.lamp, 2);
    clock = minutes(16);
    await orders.expireStaleOrders();
    expect(await stockOf(ids.lamp)).toBe(16);

    await webhook(successEvent(paymentReference, order.totalMinor));

    expect(await orderStatus(order.reference)).toBe("PAID");
    expect(await paymentStatus(paymentReference)).toBe("SUCCEEDED");
    expect(await stockOf(ids.lamp)).toBe(14);
  });

  it("flags a late payment for refund when the stock has since been sold", async () => {
    const { order, paymentReference } = await placeOrder(request.agent(app), ids.silver, 1); // the only one
    clock = minutes(16);
    await orders.expireStaleOrders();
    await db.productVariant.update({ where: { id: ids.silver }, data: { stockOnHand: 0 } }); // sold to someone else

    const response = await webhook(successEvent(paymentReference, order.totalMinor));

    expect(response.status).toBe(200);
    expect(await orderStatus(order.reference)).toBe("CANCELLED");
    expect(await db.payment.findUniqueOrThrow({ where: { reference: paymentReference } })).toMatchObject({
      status: "REFUND_DUE",
      failureReason: "paid_after_expiry_stock_gone",
    });
    expect(await stockOf(ids.silver)).toBe(0);
  });
});

describe("viewing an order", () => {
  it("lets the guest who placed it see it, from the same browser only", async () => {
    const { agent, order } = await placeOrder();

    expect((await agent.get(`/orders/${order.reference}`)).status).toBe(200);
    expect((await request.agent(app).get(`/orders/${order.reference}`)).status).toBe(404);
  });

  it("lets a signed-in customer see their own order and nobody else's", async () => {
    await createUser({ email: "ada@example.com", password: PASSWORD });
    await createUser({ email: "eve@example.com", password: PASSWORD });
    const ada = request.agent(app);
    await ada.post("/auth/login").send({ email: "ada@example.com", password: PASSWORD });
    const { order } = await placeOrder(ada);
    const eve = request.agent(app);
    await eve.post("/auth/login").send({ email: "eve@example.com", password: PASSWORD });

    expect((await ada.get(`/orders/${order.reference}`)).status).toBe(200);
    const denied = await eve.get(`/orders/${order.reference}`);
    expect(denied.status).toBe(404);
    expect(JSON.stringify(denied.body)).not.toContain("Marina");
  });

  it("moves a guest's orders into their account when they sign in", async () => {
    await createUser({ email: "ada@example.com", password: PASSWORD });
    const { agent, order } = await placeOrder();

    await agent.post("/auth/login").send({ email: "ada@example.com", password: PASSWORD }).expect(200);

    expect((await agent.get(`/orders/${order.reference}`)).status).toBe(200);
    const other = request.agent(app);
    await other.post("/auth/login").send({ email: "ada@example.com", password: PASSWORD });
    expect((await other.get(`/orders/${order.reference}`)).status).toBe(200); // now on any device
  });

  it("answers 404 for a malformed reference", async () => {
    expect((await request(app).get("/orders/not-a-reference")).status).toBe(404);
  });
});

describe("simulated payment page endpoints", () => {
  it("describe the payment and return the customer to the store with the chosen outcome", async () => {
    const { order, paymentReference } = await placeOrder();

    const details = await request(app).get(`/simulated-payments/${paymentReference}`);
    const decided = await request(app).post(`/simulated-payments/${paymentReference}`).send({ outcome: "success" });

    expect(details.body).toEqual({ reference: paymentReference, amountMinor: order.totalMinor, currency: "NGN", email: "ada@example.com" });
    expect(decided.body.redirectUrl).toBe(`http://localhost:3000/checkout/complete?reference=${paymentReference}`);
    expect(await orderStatus(order.reference)).toBe("PENDING_PAYMENT"); // still needs server-side confirmation
  });

  it("answer 404 for an unknown payment", async () => {
    expect((await request(app).get("/simulated-payments/chp_does_not_exist")).status).toBe(404);
  });
});
