import { cartResponseSchema, type Cart } from "@commercehub/contracts";
import request from "supertest";
import { beforeEach, describe, expect, it } from "vitest";
import { buildTestApp, createUser, db, findSetCookie, resetDatabase } from "../../../test/helpers";

const CART_COOKIE = "ch_cart";
const PASSWORD = "shopper-password-1";
const app = buildTestApp();

type Agent = ReturnType<typeof request.agent>;

interface Seeded {
  black: string;
  silver: string;
  lamp: string;
  productId: string;
}

let seeded: Seeded;

async function seedCatalogue(): Promise<Seeded> {
  const category = await db.category.create({ data: { name: "Audio", slug: "audio" } });
  const headphones = await db.product.create({
    data: {
      name: "Nova Wireless Headphones",
      slug: "nova-wireless-headphones",
      description: "",
      status: "ACTIVE",
      categoryId: category.id,
      optionName: "Colour",
      variants: {
        create: [
          { sku: "NOVA-BLK", optionValue: "Black", priceMinor: 8_900_000, compareAtPriceMinor: 11_900_000, stockOnHand: 24, currency: "NGN", position: 0 },
          { sku: "NOVA-SLV", optionValue: "Silver", priceMinor: 9_500_000, stockOnHand: 3, currency: "NGN", position: 1 },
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
  return {
    black: headphones.variants[0]!.id,
    silver: headphones.variants[1]!.id,
    lamp: lamp.variants[0]!.id,
    productId: headphones.id,
  };
}

function cartOf(body: unknown): Cart {
  return cartResponseSchema.parse(body).cart;
}

async function add(agent: Agent, variantId: string, quantity = 1) {
  return agent.post("/cart/items").send({ variantId, quantity });
}

async function getCart(agent: Agent): Promise<Cart> {
  return cartOf((await agent.get("/cart").expect(200)).body);
}

async function signIn(agent: Agent, email = "ada@example.com") {
  await agent.post("/auth/login").send({ email, password: PASSWORD }).expect(200);
}

beforeEach(async () => {
  await resetDatabase();
  seeded = await seedCatalogue();
});

describe("guest cart", () => {
  it("is empty, and creates nothing, until something is added", async () => {
    const response = await request(app).get("/cart");

    expect(cartOf(response.body)).toEqual({ items: [], itemCount: 0, subtotalMinor: 0, currency: "NGN", needsReview: false });
    expect(findSetCookie(response.headers, CART_COOKIE)).toBeUndefined();
    expect(await db.cart.count()).toBe(0);
  });

  it("creates a cart on the first add and identifies it with an HttpOnly cookie", async () => {
    const response = await add(request.agent(app), seeded.black, 2);

    expect(response.status).toBe(201);
    const cookie = findSetCookie(response.headers, CART_COOKIE);
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Lax/i);
    expect(cookie).toMatch(/Max-Age=2592000/); // 30 days
  });

  it("stores only a hash of the cart token", async () => {
    const response = await add(request.agent(app), seeded.black);

    const token = findSetCookie(response.headers, CART_COOKIE)!.split(";")[0]!.split("=")[1]!;
    const cart = await db.cart.findFirstOrThrow();
    expect(cart.tokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect(cart.tokenHash).not.toBe(token);
  });

  it("returns lines with product details and totals computed on the server", async () => {
    const agent = request.agent(app);
    await add(agent, seeded.black, 2);
    await add(agent, seeded.lamp, 1);

    const cart = await getCart(agent);

    expect(cart).toMatchObject({ itemCount: 3, subtotalMinor: 2 * 8_900_000 + 5_900_000, currency: "NGN", needsReview: false });
    expect(cart.items[0]).toMatchObject({
      productName: "Nova Wireless Headphones",
      productSlug: "nova-wireless-headphones",
      optionName: "Colour",
      optionValue: "Black",
      sku: "NOVA-BLK",
      unitPriceMinor: 8_900_000,
      compareAtPriceMinor: 11_900_000,
      quantity: 2,
      lineTotalMinor: 17_800_000,
      availableQuantity: 10,
      status: "ok",
      priceChangedFromMinor: null,
    });
  });

  it("ignores any price the client tries to supply", async () => {
    const agent = request.agent(app);

    await agent.post("/cart/items").send({ variantId: seeded.black, quantity: 1, priceMinor: 1, unitPriceMinor: 1, seenPriceMinor: 1 });

    const cart = await getCart(agent);
    expect(cart.items[0]!.unitPriceMinor).toBe(8_900_000);
    expect(cart.subtotalMinor).toBe(8_900_000);
  });

  it("adds to the existing line when the same version is added again", async () => {
    const agent = request.agent(app);
    await add(agent, seeded.black, 2);
    await add(agent, seeded.black, 3);

    const cart = await getCart(agent);

    expect(cart.items).toHaveLength(1);
    expect(cart.items[0]!.quantity).toBe(5);
  });

  it("keeps different visitors' carts separate", async () => {
    const first = request.agent(app);
    const second = request.agent(app);
    await add(first, seeded.black);

    expect((await getCart(second)).items).toEqual([]);
    expect((await getCart(first)).items).toHaveLength(1);
  });

  it("treats an unknown cart cookie as an empty cart", async () => {
    const response = await request(app).get("/cart").set("Cookie", `${CART_COOKIE}=made-up-token`);

    expect(cartOf(response.body).items).toEqual([]);
  });
});

describe("quantity and stock rules", () => {
  it.each([
    ["zero", 0],
    ["negative", -1],
    ["fractional", 1.5],
    ["above the per-item limit", 11],
  ])("rejects a %s quantity", async (_label, quantity) => {
    const response = await add(request.agent(app), seeded.black, quantity);

    expect(response.status).toBe(400);
    expect(await db.cartItem.count()).toBe(0);
  });

  it("refuses to add more than is in stock, and leaves the cart unchanged", async () => {
    const agent = request.agent(app);
    await add(agent, seeded.silver, 2);

    const response = await add(agent, seeded.silver, 2); // 4 wanted, 3 in stock

    expect(response.status).toBe(409);
    expect(response.body.error.message).toBe("Only 3 available");
    expect((await getCart(agent)).items[0]!.quantity).toBe(2);
  });

  it("caps a line at the per-item limit even when more is in stock", async () => {
    const agent = request.agent(app);
    await add(agent, seeded.black, 8);

    const response = await add(agent, seeded.black, 3);

    expect(response.status).toBe(409);
    expect(response.body.error.message).toBe("You can order at most 10 of one item");
  });

  it("holds the limit when two adds arrive at the same moment", async () => {
    const agent = request.agent(app);
    await add(agent, seeded.silver, 1); // establishes the cart cookie; 3 in stock

    const responses = await Promise.all([add(agent, seeded.silver, 2), add(agent, seeded.silver, 2)]);

    expect(responses.map((r) => r.status).sort()).toEqual([201, 409]);
    expect((await getCart(agent)).items[0]!.quantity).toBe(3);
  });

  it("refuses an out-of-stock version", async () => {
    await db.productVariant.update({ where: { id: seeded.lamp }, data: { stockOnHand: 0 } });

    const response = await add(request.agent(app), seeded.lamp);

    expect(response.status).toBe(409);
    expect(response.body.error.message).toBe("This item is out of stock");
  });

  it.each([
    ["a draft product", () => db.product.update({ where: { id: seeded.productId }, data: { status: "DRAFT" } })],
    ["an archived product", () => db.product.update({ where: { id: seeded.productId }, data: { status: "ARCHIVED" } })],
    ["a retired version", () => db.productVariant.update({ where: { id: seeded.black }, data: { isActive: false } })],
  ])("refuses to add %s", async (_label, hide) => {
    await hide();

    const response = await add(request.agent(app), seeded.black);

    expect(response.status).toBe(404);
  });

  it("refuses a version that does not exist", async () => {
    const response = await add(request.agent(app), "0193a5b0-7c1e-7000-8000-000000000001");

    expect(response.status).toBe(404);
  });
});

describe("changing and removing lines", () => {
  it("sets a line's quantity", async () => {
    const agent = request.agent(app);
    const { items } = cartOf((await add(agent, seeded.black, 1)).body);

    const response = await agent.patch(`/cart/items/${items[0]!.id}`).send({ quantity: 4 });

    expect(response.status).toBe(200);
    expect(cartOf(response.body)).toMatchObject({ itemCount: 4, subtotalMinor: 4 * 8_900_000 });
  });

  it("refuses a quantity above what is in stock", async () => {
    const agent = request.agent(app);
    const { items } = cartOf((await add(agent, seeded.silver, 1)).body);

    const response = await agent.patch(`/cart/items/${items[0]!.id}`).send({ quantity: 4 });

    expect(response.status).toBe(409);
    expect((await getCart(agent)).items[0]!.quantity).toBe(1);
  });

  it("removes a line", async () => {
    const agent = request.agent(app);
    await add(agent, seeded.lamp);
    const { items } = cartOf((await add(agent, seeded.black)).body);

    const response = await agent.delete(`/cart/items/${items.find((line) => line.sku === "NOVA-BLK")!.id}`);

    expect(cartOf(response.body).items.map((line) => line.sku)).toEqual(["LUMA-01"]);
  });

  it("will not change or remove a line in someone else's cart", async () => {
    const owner = request.agent(app);
    const other = request.agent(app);
    const { items } = cartOf((await add(owner, seeded.black, 2)).body);
    await add(other, seeded.lamp);

    const patched = await other.patch(`/cart/items/${items[0]!.id}`).send({ quantity: 9 });
    const deleted = await other.delete(`/cart/items/${items[0]!.id}`);
    const anonymous = await request(app).delete(`/cart/items/${items[0]!.id}`);

    expect([patched.status, deleted.status, anonymous.status]).toEqual([404, 404, 404]);
    expect((await getCart(owner)).items[0]!.quantity).toBe(2);
  });
});

describe("catalogue changes after an item was added", () => {
  it("charges the current price and tells the customer what it was", async () => {
    const agent = request.agent(app);
    await add(agent, seeded.black, 2);
    await db.productVariant.update({ where: { id: seeded.black }, data: { priceMinor: 9_900_000 } });

    const cart = await getCart(agent);

    expect(cart.items[0]).toMatchObject({ unitPriceMinor: 9_900_000, priceChangedFromMinor: 8_900_000, lineTotalMinor: 19_800_000 });
    expect(cart).toMatchObject({ subtotalMinor: 19_800_000, needsReview: true });
  });

  it("flags a line when stock falls below its quantity and totals only what can be bought", async () => {
    const agent = request.agent(app);
    await add(agent, seeded.black, 5);
    await db.productVariant.update({ where: { id: seeded.black }, data: { stockOnHand: 2 } });

    const cart = await getCart(agent);

    expect(cart.items[0]).toMatchObject({ quantity: 5, availableQuantity: 2, status: "insufficient_stock", lineTotalMinor: 2 * 8_900_000 });
    expect(cart.needsReview).toBe(true);
  });

  it("flags out-of-stock and withdrawn lines and excludes them from the subtotal", async () => {
    const agent = request.agent(app);
    await add(agent, seeded.black);
    await add(agent, seeded.silver);
    await add(agent, seeded.lamp);
    await db.productVariant.update({ where: { id: seeded.silver }, data: { stockOnHand: 0 } });
    await db.productVariant.update({ where: { id: seeded.lamp }, data: { isActive: false } });

    const cart = await getCart(agent);

    expect(cart.items.map((line) => [line.sku, line.status, line.lineTotalMinor])).toEqual([
      ["NOVA-BLK", "ok", 8_900_000],
      ["NOVA-SLV", "out_of_stock", 0],
      ["LUMA-01", "unavailable", 0],
    ]);
    expect(cart.subtotalMinor).toBe(8_900_000);
  });

  it("accepting the changes drops unbuyable lines, lowers quantities and clears the price notice", async () => {
    const agent = request.agent(app);
    await add(agent, seeded.black, 5);
    await add(agent, seeded.silver);
    await add(agent, seeded.lamp);
    await db.productVariant.update({ where: { id: seeded.black }, data: { stockOnHand: 2, priceMinor: 9_000_000 } });
    await db.productVariant.update({ where: { id: seeded.silver }, data: { stockOnHand: 0 } });

    const response = await agent.post("/cart/accept-changes");

    const cart = cartOf(response.body);
    expect(cart.items.map((line) => [line.sku, line.quantity, line.status, line.priceChangedFromMinor])).toEqual([
      ["NOVA-BLK", 2, "ok", null],
      ["LUMA-01", 1, "ok", null],
    ]);
    expect(cart).toMatchObject({ needsReview: false, subtotalMinor: 2 * 9_000_000 + 5_900_000 });
  });
});

describe("signed-in cart", () => {
  beforeEach(async () => {
    await createUser({ email: "ada@example.com", password: PASSWORD });
  });

  it("belongs to the account, so it follows the customer to another device", async () => {
    const laptop = request.agent(app);
    await signIn(laptop);
    const added = await add(laptop, seeded.black, 2);
    expect(findSetCookie(added.headers, CART_COOKIE)).toBeUndefined(); // no cookie cart for a signed-in user

    const phone = request.agent(app);
    await signIn(phone);

    expect((await getCart(phone)).items[0]).toMatchObject({ sku: "NOVA-BLK", quantity: 2 });
  });

  it("adopts the guest cart on sign-in and clears the guest cookie", async () => {
    const agent = request.agent(app);
    await add(agent, seeded.black, 2);

    const login = await agent.post("/auth/login").send({ email: "ada@example.com", password: PASSWORD });

    expect(findSetCookie(login.headers, CART_COOKIE)).toMatch(/Expires=Thu, 01 Jan 1970/);
    expect((await getCart(agent)).items[0]).toMatchObject({ sku: "NOVA-BLK", quantity: 2 });
    expect(await db.cart.count()).toBe(1);
    expect((await db.cart.findFirstOrThrow()).tokenHash).toBeNull();
  });

  it("combines quantities for items in both carts, up to the per-item limit", async () => {
    const earlier = request.agent(app);
    await signIn(earlier);
    await add(earlier, seeded.black, 7);
    await add(earlier, seeded.lamp, 1);

    const guest = request.agent(app);
    await add(guest, seeded.black, 6);
    await add(guest, seeded.silver, 1);
    await signIn(guest);

    const cart = await getCart(guest);
    expect(cart.items.map((line) => [line.sku, line.quantity]).sort()).toEqual([
      ["LUMA-01", 1],
      ["NOVA-BLK", 10], // 7 + 6, capped
      ["NOVA-SLV", 1],
    ]);
  });

  it("adopts the guest cart when a new account is registered", async () => {
    const agent = request.agent(app);
    await add(agent, seeded.lamp, 3);

    await agent.post("/auth/register").send({ name: "New Shopper", email: "new@example.com", password: PASSWORD }).expect(201);

    expect((await getCart(agent)).items[0]).toMatchObject({ sku: "LUMA-01", quantity: 3 });
  });

  it("keeps the account's cart on sign-out and gives the browser an empty one", async () => {
    const agent = request.agent(app);
    await signIn(agent);
    await add(agent, seeded.black);

    await agent.post("/auth/logout").expect(204);
    expect((await getCart(agent)).items).toEqual([]);

    await signIn(agent);
    expect((await getCart(agent)).items).toHaveLength(1);
  });

  it("does not let a failed sign-in touch the guest cart", async () => {
    const agent = request.agent(app);
    await add(agent, seeded.black, 2);

    await agent.post("/auth/login").send({ email: "ada@example.com", password: "wrong-password-1" }).expect(401);

    expect((await getCart(agent)).items[0]!.quantity).toBe(2);
  });
});

describe("cross-site protection", () => {
  it("rejects a cart change sent from another site", async () => {
    const response = await request(app).post("/cart/items").set("Origin", "https://evil.example").send({ variantId: seeded.black, quantity: 1 });

    expect(response.status).toBe(403);
    expect(await db.cart.count()).toBe(0);
  });
});
