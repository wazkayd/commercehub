import { randomUUID } from "node:crypto";
import {
  adminOrderListSchema,
  adminOrderResponseSchema,
  checkoutResponseSchema,
  inventoryHistorySchema,
  inventoryListSchema,
  orderListSchema,
  orderResponseSchema,
} from "@commercehub/contracts";
import request from "supertest";
import { beforeEach, describe, expect, it } from "vitest";
import { buildTestServices, createUser, db, resetDatabase } from "../../../test/helpers";
import { createSimulatedProvider, type SimulatedProvider } from "../payments/simulated.provider";

type Agent = ReturnType<typeof request.agent>;

const PASSWORD = "password-for-tests-1";
let provider: SimulatedProvider;
let app: ReturnType<typeof buildTestServices>["app"];
let lampId: string;
let admin: Agent;
let adminUserId: string;

async function signIn(email: string, role: "CUSTOMER" | "ADMIN" = "CUSTOMER", name = "Test User") {
  const user = await createUser({ email, password: PASSWORD, role, name });
  const agent = request.agent(app);
  await agent.post("/auth/login").send({ email, password: PASSWORD }).expect(200);
  return { agent, user };
}

/** Places an order as `agent` and, unless told otherwise, pays for it. */
async function placeOrder(agent: Agent, options: { quantity?: number; pay?: boolean; name?: string; email?: string } = {}) {
  await agent.post("/cart/items").send({ variantId: lampId, quantity: options.quantity ?? 1 }).expect(201);
  const response = await agent
    .post("/checkout")
    .send({
      idempotencyKey: randomUUID(),
      email: options.email ?? "buyer@example.com",
      fullName: options.name ?? "Ada Obi",
      phone: "+234 801 234 5678",
      addressLine1: "12 Marina Road",
      city: "Lagos",
      state: "Lagos",
      deliveryMethod: "STANDARD",
    })
    .expect(201);
  const { order, paymentUrl } = checkoutResponseSchema.parse(response.body);
  const paymentReference = new URL(paymentUrl).searchParams.get("reference")!;
  if (options.pay !== false) {
    provider.decide(paymentReference, "success");
    await agent.post("/payments/verify").send({ reference: paymentReference }).expect(200);
  }
  return { reference: order.reference, paymentReference };
}

const move = (reference: string, body: Record<string, unknown>, agent: Agent = admin) =>
  agent.post(`/admin/orders/${reference}/status`).send(body);

const stock = async () => (await db.productVariant.findUniqueOrThrow({ where: { id: lampId } })).stockOnHand;

beforeEach(async () => {
  await resetDatabase();
  provider = createSimulatedProvider({ webBaseUrl: "http://localhost:3000", signingSecret: "test-signing-secret" });
  ({ app } = buildTestServices({ paymentProvider: provider }));

  const category = await db.category.create({ data: { name: "Home", slug: "home" } });
  const lamp = await db.product.create({
    data: {
      name: "Luma Desk Lamp",
      slug: "luma-desk-lamp",
      description: "",
      status: "ACTIVE",
      categoryId: category.id,
      variants: { create: [{ sku: "LUMA-01", priceMinor: 5_900_000, stockOnHand: 0, currency: "NGN" }] },
    },
    include: { variants: true },
  });
  lampId = lamp.variants[0]!.id;

  const signedIn = await signIn("merchant@example.com", "ADMIN", "Morgan Merchant");
  admin = signedIn.agent;
  adminUserId = signedIn.user.id;
  // Stock arrives through the ledger, as it does in real use, so balances add up.
  await admin.post("/admin/inventory/adjustments").send({ variantId: lampId, quantityDelta: 20, reason: "RESTOCK" }).expect(201);
});

describe("customer order history", () => {
  it("requires sign-in", async () => {
    expect((await request(app).get("/orders")).status).toBe(401);
  });

  it("lists only the signed-in customer's orders, newest first", async () => {
    const { agent: ada } = await signIn("ada@example.com");
    const { agent: eve } = await signIn("eve@example.com");
    const first = await placeOrder(ada);
    const second = await placeOrder(ada, { quantity: 2 });
    await placeOrder(eve);

    const list = orderListSchema.parse((await ada.get("/orders")).body);

    expect(list.total).toBe(2);
    expect(list.items.map((order) => order.reference)).toEqual([second.reference, first.reference]);
    expect(list.items[0]).toMatchObject({ status: "PAID", itemCount: 2, firstItemName: "Luma Desk Lamp", totalMinor: 11_800_000 });
  });

  it("shows the customer a timeline and tracking number, without internal notes or staff names", async () => {
    const { agent: ada } = await signIn("ada@example.com");
    const { reference } = await placeOrder(ada);
    await move(reference, { status: "PROCESSING", note: "Customer is a VIP, pack carefully" }).expect(200);
    await move(reference, { status: "SHIPPED", trackingNumber: "GIG-12345" }).expect(200);

    const response = await ada.get(`/orders/${reference}`);

    const { order } = orderResponseSchema.parse(response.body);
    expect(order.status).toBe("SHIPPED");
    expect(order.trackingNumber).toBe("GIG-12345");
    expect(order.timeline.map((entry) => entry.status)).toEqual(["PENDING_PAYMENT", "PAID", "PROCESSING", "SHIPPED"]);
    expect(JSON.stringify(response.body)).not.toContain("VIP");
    expect(JSON.stringify(response.body)).not.toContain("Morgan");
  });
});

describe("merchant order queue", () => {
  it("is closed to customers and visitors", async () => {
    const { agent: customer } = await signIn("ada@example.com");
    const { reference } = await placeOrder(customer);

    expect((await customer.get("/admin/orders")).status).toBe(403);
    expect((await customer.get(`/admin/orders/${reference}`)).status).toBe(403);
    expect((await move(reference, { status: "PROCESSING" }, customer)).status).toBe(403);
    expect((await request(app).get("/admin/orders")).status).toBe(401);
    expect((await db.order.findUniqueOrThrow({ where: { reference } })).status).toBe("PAID");
  });

  it("lists orders with filters for status and search by reference, email or name", async () => {
    const paid = await placeOrder(request.agent(app), { name: "Ada Obi", email: "ada@example.com" });
    const unpaid = await placeOrder(request.agent(app), { name: "Bola Ade", email: "bola@example.com", pay: false });

    const all = adminOrderListSchema.parse((await admin.get("/admin/orders")).body);
    const onlyPaid = adminOrderListSchema.parse((await admin.get("/admin/orders").query({ status: "PAID" })).body);
    const byReference = adminOrderListSchema.parse((await admin.get("/admin/orders").query({ q: unpaid.reference.toLowerCase() })).body);
    const byEmail = adminOrderListSchema.parse((await admin.get("/admin/orders").query({ q: "ADA@example" })).body);
    const byName = adminOrderListSchema.parse((await admin.get("/admin/orders").query({ q: "bola" })).body);

    expect(all.total).toBe(2);
    expect(onlyPaid.items.map((order) => order.reference)).toEqual([paid.reference]);
    expect(byReference.items.map((order) => order.reference)).toEqual([unpaid.reference]);
    expect(byEmail.items[0]).toMatchObject({ reference: paid.reference, email: "ada@example.com", customerName: "Ada Obi" });
    expect(byName.items.map((order) => order.reference)).toEqual([unpaid.reference]);
  });

  it("shows payment details, webhook receipts, full history and the moves now allowed", async () => {
    const { reference, paymentReference } = await placeOrder(request.agent(app));
    const raw = JSON.stringify({ id: "evt_1", type: "charge.success", reference: paymentReference, amountMinor: 6_150_000, currency: "NGN" });
    await request(app).post("/webhooks/payments/simulated").set("content-type", "application/json").set("x-simulated-signature", provider.signWebhook(raw)).send(raw);

    const { order } = adminOrderResponseSchema.parse((await admin.get(`/admin/orders/${reference}`)).body);

    expect(order).toMatchObject({ status: "PAID", hasAccount: false, allowedTransitions: ["PROCESSING", "CANCELLED"] });
    expect(order.payment).toMatchObject({ provider: "simulated", status: "SUCCEEDED", amountMinor: 6_150_000, failureReason: null });
    expect(order.paymentEvents).toEqual([expect.objectContaining({ type: "charge.success", outcome: "paid" })]);
    expect(order.history.map((entry) => [entry.fromStatus, entry.toStatus, entry.actorName])).toEqual([
      [null, "PENDING_PAYMENT", null],
      ["PENDING_PAYMENT", "PAID", null],
    ]);
  });
});

describe("fulfilment status changes", () => {
  it("moves an order through processing, shipped and delivered, recording who did it", async () => {
    const { reference } = await placeOrder(request.agent(app));

    await move(reference, { status: "PROCESSING" }).expect(200);
    const shipped = await move(reference, { status: "SHIPPED", trackingNumber: "GIG-12345", note: "Left with courier" });
    const delivered = adminOrderResponseSchema.parse((await move(reference, { status: "DELIVERED" })).body).order;

    expect(adminOrderResponseSchema.parse(shipped.body).order).toMatchObject({ status: "SHIPPED", trackingNumber: "GIG-12345", allowedTransitions: ["DELIVERED"] });
    expect(delivered).toMatchObject({ status: "DELIVERED", allowedTransitions: [] });
    expect(delivered.history.slice(2).map((entry) => [entry.fromStatus, entry.toStatus, entry.actorName, entry.note])).toEqual([
      ["PAID", "PROCESSING", "Morgan Merchant", null],
      ["PROCESSING", "SHIPPED", "Morgan Merchant", "Left with courier"],
      ["SHIPPED", "DELIVERED", "Morgan Merchant", null],
    ]);
    const stored = await db.orderStatusHistory.findMany({ where: { actorId: adminUserId } });
    expect(stored).toHaveLength(3);
  });

  it.each([
    ["skip straight to shipped", "PAID", "SHIPPED"],
    ["skip straight to delivered", "PAID", "DELIVERED"],
    ["be marked paid by hand", "PENDING_PAYMENT", "PAID"],
    ["start processing before payment", "PENDING_PAYMENT", "PROCESSING"],
    ["be cancelled by the merchant before payment settles", "PENDING_PAYMENT", "CANCELLED"],
    ["move backwards", "SHIPPED", "PROCESSING"],
    ["be cancelled after shipping", "SHIPPED", "CANCELLED"],
    ["be reopened once delivered", "DELIVERED", "PROCESSING"],
    ["be revived once cancelled", "CANCELLED", "PAID"],
    ["stay where it is", "PROCESSING", "PROCESSING"],
  ])("an order cannot %s (%s to %s)", async (_label, from, to) => {
    const { reference } = await placeOrder(request.agent(app), { pay: from !== "PENDING_PAYMENT" });
    if (from !== "PENDING_PAYMENT" && from !== "PAID") {
      await db.order.update({ where: { reference }, data: { status: from as "SHIPPED" } });
    }

    const response = await move(reference, { status: to, note: "attempt" });

    expect(response.status).toBe(409);
    expect((await db.order.findUniqueOrThrow({ where: { reference } })).status).toBe(from);
  });

  it("applies a move once when it is submitted twice at the same moment", async () => {
    const { reference } = await placeOrder(request.agent(app));

    const responses = await Promise.all([move(reference, { status: "PROCESSING" }), move(reference, { status: "PROCESSING" })]);

    expect(responses.map((response) => response.status).sort()).toEqual([200, 409]);
    expect(await db.orderStatusHistory.count({ where: { toStatus: "PROCESSING" } })).toBe(1);
  });

  it("lets only one of two conflicting moves win", async () => {
    const { reference } = await placeOrder(request.agent(app));

    const responses = await Promise.all([
      move(reference, { status: "PROCESSING" }),
      move(reference, { status: "CANCELLED", note: "Customer asked to cancel" }),
    ]);

    expect(responses.map((response) => response.status).sort()).toEqual([200, 409]);
    const final = (await db.order.findUniqueOrThrow({ where: { reference } })).status;
    // Whichever won, stock reflects it exactly once.
    expect(await stock()).toBe(final === "CANCELLED" ? 20 : 19);
  });

  it("cancelling a paid order returns its stock and records that a refund is owed", async () => {
    const { reference, paymentReference } = await placeOrder(request.agent(app), { quantity: 3 });
    expect(await stock()).toBe(17);

    const response = await move(reference, { status: "CANCELLED", note: "Item found damaged before dispatch" });

    const { order } = adminOrderResponseSchema.parse(response.body);
    expect(order).toMatchObject({ status: "CANCELLED", allowedTransitions: [] });
    expect(order.payment).toMatchObject({ status: "REFUND_DUE", failureReason: "cancelled_by_merchant" });
    expect(await stock()).toBe(20);
    const release = await db.inventoryMovement.findFirstOrThrow({ where: { reason: "RELEASE" } });
    expect(release).toMatchObject({ quantityDelta: 3, actorId: adminUserId });
    expect((await db.payment.findUniqueOrThrow({ where: { reference: paymentReference } })).status).toBe("REFUND_DUE");
  });

  it("requires a reason to cancel, and accepts a tracking number only when shipping", async () => {
    const { reference } = await placeOrder(request.agent(app));

    const noReason = await move(reference, { status: "CANCELLED" });
    const strayTracking = await move(reference, { status: "PROCESSING", trackingNumber: "GIG-1" });

    expect(noReason.status).toBe(400);
    expect(noReason.body.error.issues[0].path).toBe("note");
    expect(strayTracking.status).toBe(400);
    expect((await db.order.findUniqueOrThrow({ where: { reference } })).status).toBe("PAID");
  });

  it("answers 404 for an unknown order", async () => {
    expect((await move("CH-22222222", { status: "PROCESSING" })).status).toBe(404);
    expect((await admin.get("/admin/orders/not-a-reference")).status).toBe(404);
  });
});

describe("inventory", () => {
  const adjust = (body: Record<string, unknown>, agent: Agent = admin) =>
    agent.post("/admin/inventory/adjustments").send({ variantId: lampId, ...body });

  it("is closed to customers and visitors", async () => {
    const { agent: customer } = await signIn("ada@example.com");

    expect((await customer.get("/admin/inventory")).status).toBe(403);
    expect((await adjust({ quantityDelta: 5, reason: "RESTOCK" }, customer)).status).toBe(403);
    expect((await request(app).post("/admin/inventory/adjustments").send({})).status).toBe(401);
    expect(await stock()).toBe(20);
  });

  it("adds and removes stock, recording who, why and how much", async () => {
    const added = await adjust({ quantityDelta: 10, reason: "RESTOCK", note: "Delivery from supplier" });
    const removed = await adjust({ quantityDelta: -2, reason: "DAMAGE", note: "Cracked in the warehouse" });

    expect(added.status).toBe(201);
    expect(added.body.item).toMatchObject({ stockOnHand: 30, sku: "LUMA-01" });
    expect(removed.body.item.stockOnHand).toBe(28);
    const last = await db.inventoryMovement.findFirstOrThrow({ orderBy: { createdAt: "desc" } });
    expect(last).toMatchObject({ quantityDelta: -2, reason: "DAMAGE", note: "Cracked in the warehouse", actorId: adminUserId });
  });

  it("refuses to remove more than is in stock, and changes nothing", async () => {
    const response = await adjust({ quantityDelta: -21, reason: "DAMAGE" });

    expect(response.status).toBe(400);
    expect(response.body.error.issues[0]).toEqual({ path: "quantityDelta", message: "Only 20 in stock; you cannot remove 21" });
    expect(await stock()).toBe(20);
    expect(await db.inventoryMovement.count()).toBe(1); // only the opening restock
  });

  it("never lets simultaneous removals take stock below zero", async () => {
    const responses = await Promise.all(Array.from({ length: 5 }, () => adjust({ quantityDelta: -8, reason: "DAMAGE" })));

    expect(responses.filter((response) => response.status === 201)).toHaveLength(2); // 20 allows two removals of 8
    expect(await stock()).toBe(4);
  });

  it.each([
    [{ quantityDelta: 0, reason: "RESTOCK" }, "quantityDelta"],
    [{ quantityDelta: 1.5, reason: "RESTOCK" }, "quantityDelta"],
    [{ quantityDelta: -5, reason: "RESTOCK" }, "quantityDelta"],
    [{ quantityDelta: 5, reason: "DAMAGE" }, "quantityDelta"],
    [{ quantityDelta: 5, reason: "CORRECTION" }, "note"],
    [{ quantityDelta: 5, reason: "RESERVATION" }, "reason"],
    [{ quantityDelta: 5, reason: "INITIAL" }, "reason"],
  ])("rejects the adjustment %j", async (body, field) => {
    const response = await adjust(body);

    expect(response.status).toBe(400);
    expect(response.body.error.issues.map((issue: { path: string }) => issue.path)).toContain(field);
    expect(await stock()).toBe(20);
  });

  it("keeps a ledger whose running balance always equals the stock on hand", async () => {
    await adjust({ quantityDelta: -1, reason: "DAMAGE" });
    const { reference } = await placeOrder(request.agent(app), { quantity: 4 });
    await move(reference, { status: "CANCELLED", note: "Changed their mind" });
    await adjust({ quantityDelta: 3, reason: "CORRECTION", note: "Recount found three more" });

    const history = inventoryHistorySchema.parse((await admin.get(`/admin/inventory/${lampId}/movements`)).body);

    expect(history.movements.items.map((entry) => [entry.reason, entry.quantityDelta, entry.balanceAfter])).toEqual([
      ["CORRECTION", 3, 22],
      ["RELEASE", 4, 19],
      ["RESERVATION", -4, 15],
      ["DAMAGE", -1, 19],
      ["RESTOCK", 20, 20],
    ]);
    expect(history.movements.items[0]!.balanceAfter).toBe(await stock());
    expect(history.item.stockOnHand).toBe(22);
    expect(history.movements.items.find((entry) => entry.reason === "RESERVATION")).toMatchObject({ orderReference: reference, actorName: null });
    expect(history.movements.items[0]).toMatchObject({ actorName: "Morgan Merchant", note: "Recount found three more" });
  });

  it("pages the ledger without disturbing the running balance", async () => {
    for (let i = 0; i < 4; i += 1) await adjust({ quantityDelta: 1, reason: "RESTOCK" });

    const second = inventoryHistorySchema.parse((await admin.get(`/admin/inventory/${lampId}/movements`).query({ pageSize: 2, page: 2 })).body);

    expect(second.movements.total).toBe(5);
    expect(second.movements.items.map((entry) => entry.balanceAfter)).toEqual([22, 21]);
  });

  it("lists stock with a low-stock flag driven by each item's threshold", async () => {
    await admin.patch(`/admin/inventory/${lampId}`).send({ lowStockThreshold: 25 }).expect(200);

    const low = inventoryListSchema.parse((await admin.get("/admin/inventory").query({ lowStock: "true" })).body);
    const searched = inventoryListSchema.parse((await admin.get("/admin/inventory").query({ q: "luma-0" })).body);
    await admin.patch(`/admin/inventory/${lampId}`).send({ lowStockThreshold: 5 }).expect(200);
    const none = inventoryListSchema.parse((await admin.get("/admin/inventory").query({ lowStock: "true" })).body);

    expect(low.items).toEqual([expect.objectContaining({ sku: "LUMA-01", stockOnHand: 20, lowStockThreshold: 25, isLow: true, isSellable: true })]);
    expect(searched.total).toBe(1);
    expect(none.total).toBe(0);
  });

  it("rejects a negative threshold and an unknown item", async () => {
    expect((await admin.patch(`/admin/inventory/${lampId}`).send({ lowStockThreshold: -1 })).status).toBe(400);
    expect((await admin.patch(`/admin/inventory/${randomUUID()}`).send({ lowStockThreshold: 3 })).status).toBe(404);
    expect((await adjust({ variantId: randomUUID(), quantityDelta: 1, reason: "RESTOCK" })).status).toBe(404);
  });
});
