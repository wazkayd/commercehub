import { randomUUID } from "node:crypto";
import {
  productCardListSchema,
  reviewEligibilitySchema,
  reviewListSchema,
  storefrontProductResponseSchema,
  wishlistSchema,
} from "@commercehub/contracts";
import request from "supertest";
import { beforeEach, describe, expect, it } from "vitest";
import { buildTestApp, createUser, db, resetDatabase } from "../../../test/helpers";
import { publicAuthorName } from "./engagement.service";

type Agent = ReturnType<typeof request.agent>;

const PASSWORD = "password-for-tests-1";
const app = buildTestApp();
const SLUG = "luma-desk-lamp";

let lamp: { id: string; variantId: string };
let mug: { id: string; variantId: string };
let orderCounter = 0;

async function signIn(email: string, name = "Ada Obi") {
  const user = await createUser({ email, password: PASSWORD, name });
  const agent = request.agent(app);
  await agent.post("/auth/login").send({ email, password: PASSWORD }).expect(200);
  return { agent, user };
}

async function seedProduct(name: string, slug: string, status: "ACTIVE" | "DRAFT" = "ACTIVE") {
  const category = await db.category.upsert({ where: { slug: "home" }, create: { name: "Home", slug: "home" }, update: {} });
  const product = await db.product.create({
    data: {
      name,
      slug,
      description: "",
      status,
      categoryId: category.id,
      variants: { create: [{ sku: slug.toUpperCase(), priceMinor: 5_000_000, stockOnHand: 10, currency: "NGN" }] },
    },
    include: { variants: true },
  });
  return { id: product.id, variantId: product.variants[0]!.id };
}

/** Records that `userId` bought a product, in the given order status. */
async function seedOrder(userId: string | null, variantId: string, status: "PAID" | "SHIPPED" | "DELIVERED" | "CANCELLED" = "DELIVERED") {
  orderCounter += 1;
  await db.order.create({
    data: {
      reference: `CH-${[...String(orderCounter).padStart(8, "0")].map((digit) => "ABCDEFGHJK"[Number(digit)]).join("")}`,
      idempotencyKey: randomUUID(),
      userId,
      status,
      email: "buyer@example.com",
      currency: "NGN",
      subtotalMinor: 5_000_000,
      deliveryMinor: 0,
      totalMinor: 5_000_000,
      deliveryMethod: "STANDARD",
      shippingName: "Ada Obi",
      shippingPhone: "+2348012345678",
      shippingLine1: "12 Marina Road",
      shippingCity: "Lagos",
      shippingState: "Lagos",
      expiresAt: new Date(),
      items: {
        create: [{ variantId, productName: "Item", productSlug: "item", sku: "ITEM", unitPriceMinor: 5_000_000, quantity: 1, lineTotalMinor: 5_000_000 }],
      },
    },
  });
}

const write = (agent: Agent, body: Record<string, unknown>, slug = SLUG) => agent.put(`/products/${slug}/reviews/mine`).send(body);
const reviews = async (slug = SLUG) => reviewListSchema.parse((await request(app).get(`/products/${slug}/reviews`).expect(200)).body);

beforeEach(async () => {
  await resetDatabase();
  orderCounter = 0;
  lamp = await seedProduct("Luma Desk Lamp", SLUG);
  mug = await seedProduct("Stone Mug", "stone-mug");
});

describe("wishlist", () => {
  it("requires sign-in for every operation", async () => {
    const anonymous = request(app);

    expect((await anonymous.get("/wishlist")).status).toBe(401);
    expect((await anonymous.get(`/wishlist/${lamp.id}`)).status).toBe(401);
    expect((await anonymous.put(`/wishlist/${lamp.id}`)).status).toBe(401);
    expect((await anonymous.delete(`/wishlist/${lamp.id}`)).status).toBe(401);
    expect(await db.wishlistItem.count()).toBe(0);
  });

  it("lists saved product ids, and answers a visitor who is not signed in with an empty list", async () => {
    const anonymous = await request(app).get("/wishlist/ids");
    expect(anonymous.status).toBe(200);
    expect(anonymous.body).toEqual({ signedIn: false, productIds: [] });

    const { agent } = await signIn("ada@example.com");
    await agent.put(`/wishlist/${lamp.id}`).expect(200);

    expect((await agent.get("/wishlist/ids")).body).toEqual({ signedIn: true, productIds: [lamp.id] });
  });

  it("saves and removes products, newest first, as product cards", async () => {
    const { agent } = await signIn("ada@example.com");

    await agent.put(`/wishlist/${lamp.id}`).expect(200);
    await agent.put(`/wishlist/${mug.id}`).expect(200);
    const saved = wishlistSchema.parse((await agent.get("/wishlist")).body);
    expect(saved.items.map((item) => item.name)).toEqual(["Stone Mug", "Luma Desk Lamp"]);
    expect(saved.items[0]).toMatchObject({ slug: "stone-mug", priceMinor: 5_000_000, inStock: true });

    const removed = await agent.delete(`/wishlist/${mug.id}`);
    expect(removed.body).toEqual({ saved: false });
    expect(wishlistSchema.parse((await agent.get("/wishlist")).body).items.map((item) => item.name)).toEqual(["Luma Desk Lamp"]);
  });

  it("is idempotent in both directions", async () => {
    const { agent } = await signIn("ada@example.com");

    await agent.put(`/wishlist/${lamp.id}`).expect(200);
    await agent.put(`/wishlist/${lamp.id}`).expect(200);
    expect(await db.wishlistItem.count()).toBe(1);

    await agent.delete(`/wishlist/${lamp.id}`).expect(200);
    await agent.delete(`/wishlist/${lamp.id}`).expect(200);
    expect(await db.wishlistItem.count()).toBe(0);
  });

  it("reports whether a product is saved", async () => {
    const { agent } = await signIn("ada@example.com");
    await agent.put(`/wishlist/${lamp.id}`);

    expect((await agent.get(`/wishlist/${lamp.id}`)).body).toEqual({ saved: true });
    expect((await agent.get(`/wishlist/${mug.id}`)).body).toEqual({ saved: false });
  });

  it("keeps each customer's wishlist private to them", async () => {
    const { agent: ada } = await signIn("ada@example.com");
    const { agent: eve } = await signIn("eve@example.com", "Eve Okoro");
    await ada.put(`/wishlist/${lamp.id}`);

    expect(wishlistSchema.parse((await eve.get("/wishlist")).body).items).toEqual([]);
    await eve.delete(`/wishlist/${lamp.id}`);
    expect(wishlistSchema.parse((await ada.get("/wishlist")).body).items).toHaveLength(1);
  });

  it("refuses products that are not on sale or do not exist", async () => {
    const { agent } = await signIn("ada@example.com");
    const draft = await seedProduct("Secret Prototype", "secret-prototype", "DRAFT");

    expect((await agent.put(`/wishlist/${draft.id}`)).status).toBe(404);
    expect((await agent.put(`/wishlist/${randomUUID()}`)).status).toBe(404);
    expect((await agent.put("/wishlist/not-a-uuid")).status).toBe(404);
  });

  it("hides a saved product once it is withdrawn from sale", async () => {
    const { agent } = await signIn("ada@example.com");
    await agent.put(`/wishlist/${lamp.id}`);
    await db.product.update({ where: { id: lamp.id }, data: { status: "ARCHIVED" } });

    expect(wishlistSchema.parse((await agent.get("/wishlist")).body).items).toEqual([]);
  });
});

describe("who may review", () => {
  it("requires sign-in to write, check eligibility or delete", async () => {
    expect((await write(request.agent(app), { rating: 5 })).status).toBe(401);
    expect((await request(app).get(`/products/${SLUG}/reviews/mine`)).status).toBe(401);
    expect((await request(app).delete(`/products/${SLUG}/reviews/mine`)).status).toBe(401);
  });

  it("lets a customer review a product only after an order containing it is delivered", async () => {
    const { agent, user } = await signIn("ada@example.com");

    const before = await write(agent, { rating: 5, body: "Lovely" });
    expect(before.status).toBe(403);

    await seedOrder(user.id, lamp.variantId, "DELIVERED");
    const after = await write(agent, { rating: 5, body: "Lovely" });
    expect(after.status).toBe(200);
    expect(await db.review.count()).toBe(1);
  });

  it.each(["PAID", "SHIPPED", "CANCELLED"] as const)("does not count an order that is only %s", async (status) => {
    const { agent, user } = await signIn("ada@example.com");
    await seedOrder(user.id, lamp.variantId, status);

    expect((await write(agent, { rating: 5 })).status).toBe(403);
    expect(await db.review.count()).toBe(0);
  });

  it("does not let buying one product unlock reviews of another", async () => {
    const { agent, user } = await signIn("ada@example.com");
    await seedOrder(user.id, mug.variantId, "DELIVERED");

    expect((await write(agent, { rating: 1, body: "Never bought it" })).status).toBe(403);
  });

  it("does not let one customer's purchase qualify another", async () => {
    const { user: buyer } = await signIn("ada@example.com");
    const { agent: other } = await signIn("eve@example.com", "Eve Okoro");
    await seedOrder(buyer.id, lamp.variantId, "DELIVERED");

    expect((await write(other, { rating: 1 })).status).toBe(403);
  });

  it("tells the customer where they stand", async () => {
    const { agent, user } = await signIn("ada@example.com");
    const check = async () => reviewEligibilitySchema.parse((await agent.get(`/products/${SLUG}/reviews/mine`)).body);

    expect(await check()).toEqual({ status: "not_purchased", review: null });
    await seedOrder(user.id, lamp.variantId);
    expect(await check()).toEqual({ status: "eligible", review: null });
    await write(agent, { rating: 4, body: "Good light" });
    expect(await check()).toEqual({ status: "reviewed", review: { rating: 4, body: "Good light" } });
  });
});

describe("writing reviews", () => {
  async function buyer(email = "ada@example.com", name = "Ada Obi") {
    const signed = await signIn(email, name);
    await seedOrder(signed.user.id, lamp.variantId);
    return signed;
  }

  it.each([
    [{ rating: 0 }, "rating"],
    [{ rating: 6 }, "rating"],
    [{ rating: 4.5 }, "rating"],
    [{}, "rating"],
    [{ rating: 5, body: "x".repeat(2_001) }, "body"],
  ])("rejects the review %j", async (body, field) => {
    const { agent } = await buyer();

    const response = await write(agent, body);

    expect(response.status).toBe(400);
    expect(response.body.error.issues.map((issue: { path: string }) => issue.path)).toContain(field);
    expect(await db.review.count()).toBe(0);
  });

  it("the database itself refuses a rating outside one to five", async () => {
    const { user } = await buyer();

    await expect(db.review.create({ data: { productId: lamp.id, userId: user.id, rating: 9, body: "" } })).rejects.toThrow();
  });

  it("keeps one review per customer: writing again replaces it", async () => {
    const { agent } = await buyer();

    await write(agent, { rating: 2, body: "Flickers" }).expect(200);
    await write(agent, { rating: 5, body: "Replacement works well" }).expect(200);

    const list = await reviews();
    expect(list.reviews.total).toBe(1);
    expect(list.reviews.items[0]).toMatchObject({ rating: 5, body: "Replacement works well" });
  });

  it("stores one review when the same customer submits twice at once", async () => {
    const { agent } = await buyer();

    const responses = await Promise.all([write(agent, { rating: 4, body: "First" }), write(agent, { rating: 5, body: "Second" })]);

    expect(responses.every((response) => response.status === 200 || response.status === 409)).toBe(true);
    expect(await db.review.count()).toBe(1);
  });

  it("lets a customer delete their own review, and only their own", async () => {
    const { agent: ada } = await buyer();
    const { agent: eve } = await buyer("eve@example.com", "Eve Okoro");
    await write(ada, { rating: 5, body: "Mine" });
    await write(eve, { rating: 3, body: "Hers" });

    const response = await ada.delete(`/products/${SLUG}/reviews/mine`);

    expect(reviewEligibilitySchema.parse(response.body)).toEqual({ status: "eligible", review: null });
    expect((await reviews()).reviews.items.map((review) => review.body)).toEqual(["Hers"]);
  });

  it("stores the text as written and returns it as data, not markup", async () => {
    const { agent } = await buyer();
    const body = '<script>alert("x")</script> & "quotes"';

    await write(agent, { rating: 3, body });

    expect((await reviews()).reviews.items[0]!.body).toBe(body);
  });
});

describe("reading reviews", () => {
  it("is public and starts empty, with no rating invented", async () => {
    const list = await reviews();

    expect(list).toEqual({
      summary: null,
      distribution: [0, 0, 0, 0, 0],
      reviews: { items: [], page: 1, pageSize: 10, total: 0 },
    });
    const product = storefrontProductResponseSchema.parse((await request(app).get(`/products/${SLUG}`)).body).product;
    expect(product.rating).toBeNull();
  });

  it("summarises ratings and shows reviewers by first name and initial only", async () => {
    const people: Array<[string, string, number]> = [
      ["ada@example.com", "Ada Obi", 5],
      ["eve@example.com", "Eve Chukwuma Okoro", 4],
      ["sam@example.com", "Sam", 2],
    ];
    for (const [email, name, rating] of people) {
      const { agent, user } = await signIn(email, name);
      await seedOrder(user.id, lamp.variantId);
      await write(agent, { rating, body: "Does what it says" }).expect(200);
    }

    const response = await request(app).get(`/products/${SLUG}/reviews`);
    const list = reviewListSchema.parse(response.body);

    expect(list.summary).toEqual({ average: 3.7, count: 3 });
    expect(list.distribution).toEqual([0, 1, 0, 1, 1]);
    expect(list.reviews.items.map((review) => review.authorName)).toEqual(["Sam", "Eve O.", "Ada O."]);
    expect(Object.keys(response.body.reviews.items[0]).sort()).toEqual(["authorName", "body", "createdAt", "id", "rating"]);
    expect(JSON.stringify(response.body)).not.toContain("@example.com");
    expect(JSON.stringify(response.body)).not.toContain("Chukwuma");
  });

  it("puts the same summary on the product page and on product cards", async () => {
    const { agent, user } = await signIn("ada@example.com");
    await seedOrder(user.id, lamp.variantId);
    await write(agent, { rating: 4 });

    const product = storefrontProductResponseSchema.parse((await request(app).get(`/products/${SLUG}`)).body).product;
    const cards = productCardListSchema.parse((await request(app).get("/products")).body).items;

    expect(product.rating).toEqual({ average: 4, count: 1 });
    expect(cards.find((card) => card.slug === SLUG)?.rating).toEqual({ average: 4, count: 1 });
    expect(cards.find((card) => card.slug === "stone-mug")?.rating).toBeNull();
  });

  it("pages through reviews", async () => {
    for (let i = 0; i < 3; i += 1) {
      const { agent, user } = await signIn(`buyer${i}@example.com`, `Buyer ${i}`);
      await seedOrder(user.id, lamp.variantId);
      await write(agent, { rating: 5, body: `Review ${i}` });
    }

    const second = reviewListSchema.parse((await request(app).get(`/products/${SLUG}/reviews`).query({ pageSize: 2, page: 2 })).body);

    expect(second.reviews.total).toBe(3);
    expect(second.reviews.items).toHaveLength(1);
    expect(second.summary?.count).toBe(3); // the summary covers every review, not just this page
  });

  it("answers 404 for a product that is hidden or does not exist", async () => {
    await seedProduct("Secret Prototype", "secret-prototype", "DRAFT");

    expect((await request(app).get("/products/secret-prototype/reviews")).status).toBe(404);
    expect((await request(app).get("/products/no-such-product/reviews")).status).toBe(404);
  });
});

describe("publicAuthorName", () => {
  it.each([
    ["Ada Obi", "Ada O."],
    ["  ada   obi  ", "ada O."],
    ["Eve Chukwuma Okoro", "Eve O."],
    ["Sam", "Sam"],
    ["", "Customer"],
  ])("shortens %j to %j", (name, expected) => {
    expect(publicAuthorName(name)).toBe(expected);
  });
});
