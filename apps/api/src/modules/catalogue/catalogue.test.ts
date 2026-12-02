import { existsSync } from "node:fs";
import { rm } from "node:fs/promises";
import path from "node:path";
import {
  adminCategoryListSchema,
  adminProductListSchema,
  adminProductResponseSchema,
  apiErrorSchema,
} from "@commercehub/contracts";
import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { TEST_ENV, TEST_MEDIA_DIR, buildTestApp, createUser, db, resetDatabase, signedInAdmin } from "../../../test/helpers";

type Agent = Awaited<ReturnType<typeof signedInAdmin>>["agent"];

// Smallest byte sequences that identify each format; enough for type detection.
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32)]);
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(32)]);

function issuePaths(body: unknown): string[] {
  return (apiErrorSchema.parse(body).error.issues ?? []).map((issue) => issue.path);
}

async function createCategory(agent: Agent, name = "Audio", extra: Record<string, unknown> = {}) {
  const response = await agent.post("/admin/categories").send({ name, ...extra }).expect(201);
  return response.body.category as { id: string; slug: string };
}

function productPayload(categoryId: string, overrides: Record<string, unknown> = {}) {
  return {
    name: "Nova Wireless Headphones",
    description: "Immersive sound.",
    categoryId,
    status: "ACTIVE",
    optionName: "Colour",
    variants: [
      { sku: "nova-blk", optionValue: "Midnight Black", priceMinor: 8_900_000, compareAtPriceMinor: 11_900_000, initialStock: 24 },
      { sku: "NOVA-SLV", optionValue: "Silver", priceMinor: 8_900_000, initialStock: 0 },
    ],
    ...overrides,
  };
}

async function createProduct(agent: Agent, categoryId: string, overrides: Record<string, unknown> = {}) {
  const response = await agent.post("/admin/products").send(productPayload(categoryId, overrides)).expect(201);
  return adminProductResponseSchema.parse(response.body).product;
}

beforeEach(async () => {
  await resetDatabase();
});

afterAll(async () => {
  await rm(TEST_MEDIA_DIR, { recursive: true, force: true });
});

describe("catalogue authorization", () => {
  const routes: Array<["get" | "post" | "put" | "patch" | "delete", string]> = [
    ["get", "/admin/categories"],
    ["post", "/admin/categories"],
    ["get", "/admin/products"],
    ["post", "/admin/products"],
    ["put", "/admin/products/0193a5b0-7c1e-7000-8000-000000000001"],
    ["post", "/admin/products/0193a5b0-7c1e-7000-8000-000000000001/images"],
  ];

  it.each(routes)("%s %s refuses a visitor who is not signed in", async (method, url) => {
    const response = await request(buildTestApp())[method](url);
    expect(response.status).toBe(401);
  });

  it.each(routes)("%s %s refuses a signed-in customer", async (method, url) => {
    await createUser({ email: "shopper@example.com", password: "shopper-password-1" });
    const agent = request.agent(buildTestApp());
    await agent.post("/auth/login").send({ email: "shopper@example.com", password: "shopper-password-1" });

    const response = await agent[method](url);

    expect(response.status).toBe(403);
    expect(await db.category.count()).toBe(0);
  });
});

describe("categories", () => {
  it("creates a category with a slug derived from its name", async () => {
    const { agent } = await signedInAdmin();

    const category = await createCategory(agent, "Home & Living");

    expect(category.slug).toBe("home-living");
  });

  it("picks the next free slug when the derived one is taken", async () => {
    const { agent } = await signedInAdmin();
    await createCategory(agent, "Audio");

    const second = await createCategory(agent, "Audio");

    expect(second.slug).toBe("audio-2");
  });

  it("rejects an explicit slug that is already in use, pointing at the field", async () => {
    const { agent } = await signedInAdmin();
    await createCategory(agent, "Audio");

    const response = await agent.post("/admin/categories").send({ name: "Sound", slug: "audio" });

    expect(response.status).toBe(409);
    expect(issuePaths(response.body)).toEqual(["slug"]);
  });

  it("keeps the slug when a category is renamed without one", async () => {
    const { agent } = await signedInAdmin();
    const category = await createCategory(agent, "Audio");

    const response = await agent.patch(`/admin/categories/${category.id}`).send({ name: "Sound" });

    expect(response.status).toBe(200);
    expect(response.body.category).toMatchObject({ name: "Sound", slug: "audio" });
  });

  it("allows two levels and refuses a third", async () => {
    const { agent } = await signedInAdmin();
    const parent = await createCategory(agent, "Electronics");
    const child = await createCategory(agent, "Headphones", { parentId: parent.id });

    const response = await agent.post("/admin/categories").send({ name: "Earbuds", parentId: child.id });

    expect(response.status).toBe(400);
    expect(issuePaths(response.body)).toEqual(["parentId"]);
  });

  it("refuses to nest a category that already has sub-categories", async () => {
    const { agent } = await signedInAdmin();
    const electronics = await createCategory(agent, "Electronics");
    await createCategory(agent, "Headphones", { parentId: electronics.id });
    const other = await createCategory(agent, "Home");

    const response = await agent.patch(`/admin/categories/${electronics.id}`).send({ name: "Electronics", parentId: other.id });

    expect(response.status).toBe(400);
  });

  it("refuses to make a category its own parent", async () => {
    const { agent } = await signedInAdmin();
    const category = await createCategory(agent, "Audio");

    const response = await agent.patch(`/admin/categories/${category.id}`).send({ name: "Audio", parentId: category.id });

    expect(response.status).toBe(400);
  });

  it("lists categories with the counts that block deletion", async () => {
    const { agent } = await signedInAdmin();
    const parent = await createCategory(agent, "Electronics");
    const child = await createCategory(agent, "Headphones", { parentId: parent.id });
    await createProduct(agent, child.id);

    const response = await agent.get("/admin/categories");

    const { items } = adminCategoryListSchema.parse(response.body);
    expect(items.find((item) => item.id === parent.id)).toMatchObject({ childCount: 1, productCount: 0 });
    expect(items.find((item) => item.id === child.id)).toMatchObject({ childCount: 0, productCount: 1 });
  });

  it("will not delete a category that still has products, and deletes it once empty", async () => {
    const { agent } = await signedInAdmin();
    const audio = await createCategory(agent, "Audio");
    const other = await createCategory(agent, "Other");
    const product = await createProduct(agent, audio.id);

    const blocked = await agent.delete(`/admin/categories/${audio.id}`);
    expect(blocked.status).toBe(409);
    expect(blocked.body.error.message).toContain("1 product");

    await agent
      .put(`/admin/products/${product.id}`)
      .send(productPayload(other.id, { variants: product.variants.map(({ id, sku, optionValue, priceMinor }) => ({ id, sku, optionValue, priceMinor })) }))
      .expect(200);
    const allowed = await agent.delete(`/admin/categories/${audio.id}`);

    expect(allowed.status).toBe(204);
    expect(await db.category.findUnique({ where: { id: audio.id } })).toBeNull();
  });

  it("returns 404 for an unknown or malformed category id", async () => {
    const { agent } = await signedInAdmin();

    expect((await agent.delete("/admin/categories/0193a5b0-7c1e-7000-8000-000000000001")).status).toBe(404);
    expect((await agent.delete("/admin/categories/not-a-uuid")).status).toBe(404);
  });
});

describe("creating products", () => {
  it("creates a product with its variants, normalised SKUs and store currency", async () => {
    const { agent } = await signedInAdmin();
    const category = await createCategory(agent);

    const product = await createProduct(agent, category.id);

    expect(product).toMatchObject({ slug: "nova-wireless-headphones", status: "ACTIVE", optionName: "Colour" });
    expect(product.variants).toEqual([
      expect.objectContaining({ sku: "NOVA-BLK", optionValue: "Midnight Black", priceMinor: 8_900_000, compareAtPriceMinor: 11_900_000, currency: "NGN", stockOnHand: 24, isActive: true }),
      expect.objectContaining({ sku: "NOVA-SLV", optionValue: "Silver", compareAtPriceMinor: null, stockOnHand: 0 }),
    ]);
  });

  it("records opening stock in the inventory ledger, attributed to the administrator", async () => {
    const { agent, admin } = await signedInAdmin();
    const category = await createCategory(agent);

    const product = await createProduct(agent, category.id);

    const movements = await db.inventoryMovement.findMany();
    expect(movements).toHaveLength(1); // the zero-stock variant gets no entry
    expect(movements[0]).toMatchObject({
      variantId: product.variants[0]!.id,
      quantityDelta: 24,
      reason: "INITIAL",
      actorId: admin.id,
    });
  });

  it("creates a product without options as a single variant", async () => {
    const { agent } = await signedInAdmin();
    const category = await createCategory(agent);

    const product = await createProduct(agent, category.id, {
      name: "Luma Desk Lamp",
      optionName: null,
      variants: [{ sku: "LUMA-01", priceMinor: 5_900_000, initialStock: 16 }],
    });

    expect(product.optionName).toBeNull();
    expect(product.variants).toHaveLength(1);
    expect(product.variants[0]!.optionValue).toBeNull();
  });

  it.each([
    ["two variants but no option name", { optionName: null }, "optionName"],
    ["a missing option value", { variants: [{ sku: "A-001", priceMinor: 100, optionValue: "" }] }, "variants.0.optionValue"],
    [
      "the same option value twice",
      { variants: [{ sku: "A-001", priceMinor: 100, optionValue: "Black" }, { sku: "A-002", priceMinor: 100, optionValue: "black" }] },
      "variants.1.optionValue",
    ],
    [
      "the same SKU twice",
      { variants: [{ sku: "A-001", priceMinor: 100, optionValue: "Black" }, { sku: "a-001", priceMinor: 100, optionValue: "Silver" }] },
      "variants.1.sku",
    ],
    ["a zero price", { variants: [{ sku: "A-001", priceMinor: 0, optionValue: "Black" }] }, "variants.0.priceMinor"],
    ["a fractional price", { variants: [{ sku: "A-001", priceMinor: 99.5, optionValue: "Black" }] }, "variants.0.priceMinor"],
    [
      "a compare-at price that is not higher than the price",
      { variants: [{ sku: "A-001", priceMinor: 100, compareAtPriceMinor: 100, optionValue: "Black" }] },
      "variants.0.compareAtPriceMinor",
    ],
    ["negative opening stock", { variants: [{ sku: "A-001", priceMinor: 100, optionValue: "Black", initialStock: -1 }] }, "variants.0.initialStock"],
    ["no variants", { variants: [] }, "variants"],
  ])("rejects %s and saves nothing", async (_label, overrides, expectedPath) => {
    const { agent } = await signedInAdmin();
    const category = await createCategory(agent);

    const response = await agent.post("/admin/products").send(productPayload(category.id, overrides));

    expect(response.status).toBe(400);
    expect(issuePaths(response.body)).toContain(expectedPath);
    expect(await db.product.count()).toBe(0);
  });

  it("rejects a SKU owned by another product and names the row", async () => {
    const { agent } = await signedInAdmin();
    const category = await createCategory(agent);
    await createProduct(agent, category.id);

    const response = await agent.post("/admin/products").send(
      productPayload(category.id, {
        name: "Another",
        variants: [
          { sku: "FRESH-01", optionValue: "Black", priceMinor: 100 },
          { sku: "NOVA-SLV", optionValue: "Silver", priceMinor: 100 },
        ],
      }),
    );

    expect(response.status).toBe(400);
    expect(issuePaths(response.body)).toEqual(["variants.1.sku"]);
    expect(await db.product.count()).toBe(1);
  });

  it("rejects a category that does not exist", async () => {
    const { agent } = await signedInAdmin();

    const response = await agent.post("/admin/products").send(productPayload("0193a5b0-7c1e-7000-8000-000000000001"));

    expect(response.status).toBe(400);
    expect(issuePaths(response.body)).toEqual(["categoryId"]);
  });

  it("gives a second product with the same name its own slug", async () => {
    const { agent } = await signedInAdmin();
    const category = await createCategory(agent);
    await createProduct(agent, category.id);

    const second = await createProduct(agent, category.id, {
      variants: [{ sku: "OTHER-01", optionValue: "Black", priceMinor: 100 }],
    });

    expect(second.slug).toBe("nova-wireless-headphones-2");
  });

  it("the database itself refuses a non-positive price and negative stock", async () => {
    const { agent } = await signedInAdmin();
    const category = await createCategory(agent);
    const product = await createProduct(agent, category.id);
    const variantId = product.variants[0]!.id;

    await expect(db.productVariant.update({ where: { id: variantId }, data: { priceMinor: 0 } })).rejects.toThrow();
    await expect(db.productVariant.update({ where: { id: variantId }, data: { stockOnHand: -1 } })).rejects.toThrow();
  });
});

describe("updating products", () => {
  it("updates details and prices without touching stock", async () => {
    const { agent } = await signedInAdmin();
    const category = await createCategory(agent);
    const product = await createProduct(agent, category.id);
    const [black, silver] = product.variants;

    const response = await agent.put(`/admin/products/${product.id}`).send(
      productPayload(category.id, {
        name: "Nova Headphones 2",
        status: "DRAFT",
        variants: [
          { id: black!.id, sku: "NOVA-BLK", optionValue: "Midnight Black", priceMinor: 7_900_000, initialStock: 999 },
          { id: silver!.id, sku: "NOVA-SLV", optionValue: "Silver", priceMinor: 7_900_000 },
        ],
      }),
    );

    expect(response.status).toBe(200);
    const updated = adminProductResponseSchema.parse(response.body).product;
    expect(updated).toMatchObject({ name: "Nova Headphones 2", status: "DRAFT", slug: "nova-wireless-headphones" });
    expect(updated.variants[0]).toMatchObject({ priceMinor: 7_900_000, compareAtPriceMinor: null, stockOnHand: 24 });
    expect(await db.inventoryMovement.count()).toBe(1); // initialStock on an existing variant is ignored
  });

  it("adds a new variant with opening stock and retires one that was removed", async () => {
    const { agent } = await signedInAdmin();
    const category = await createCategory(agent);
    const product = await createProduct(agent, category.id);
    const black = product.variants[0]!;

    const response = await agent.put(`/admin/products/${product.id}`).send(
      productPayload(category.id, {
        variants: [
          { id: black.id, sku: "NOVA-BLK", optionValue: "Midnight Black", priceMinor: 8_900_000 },
          { sku: "NOVA-SND", optionValue: "Sand", priceMinor: 8_900_000, initialStock: 5 },
        ],
      }),
    );

    const updated = adminProductResponseSchema.parse(response.body).product;
    expect(updated.variants.map((v) => [v.sku, v.isActive, v.stockOnHand])).toEqual([
      ["NOVA-BLK", true, 24],
      ["NOVA-SND", true, 5],
      ["NOVA-SLV", false, 0], // retired, not deleted
    ]);
    expect(await db.inventoryMovement.count()).toBe(2);
  });

  it("refuses a variant id that belongs to a different product", async () => {
    const { agent } = await signedInAdmin();
    const category = await createCategory(agent);
    const first = await createProduct(agent, category.id);
    const second = await createProduct(agent, category.id, {
      name: "Second",
      variants: [{ sku: "SECOND-01", optionValue: "Black", priceMinor: 100 }],
    });

    const response = await agent.put(`/admin/products/${second.id}`).send(
      productPayload(category.id, {
        variants: [{ id: first.variants[0]!.id, sku: "HIJACK-01", optionValue: "Black", priceMinor: 1 }],
      }),
    );

    expect(response.status).toBe(400);
    const untouched = await db.productVariant.findUniqueOrThrow({ where: { id: first.variants[0]!.id } });
    expect(untouched).toMatchObject({ sku: "NOVA-BLK", priceMinor: 8_900_000, productId: first.id });
  });

  it("leaves the product unchanged when any part of an update is invalid", async () => {
    const { agent } = await signedInAdmin();
    const category = await createCategory(agent);
    const product = await createProduct(agent, category.id);
    await createProduct(agent, category.id, {
      name: "Other",
      variants: [{ sku: "TAKEN-01", optionValue: "Black", priceMinor: 100 }],
    });

    const response = await agent.put(`/admin/products/${product.id}`).send(
      productPayload(category.id, {
        name: "Renamed",
        variants: [{ id: product.variants[0]!.id, sku: "TAKEN-01", optionValue: "Midnight Black", priceMinor: 1 }],
      }),
    );

    expect(response.status).toBe(400);
    const reloaded = await agent.get(`/admin/products/${product.id}`);
    expect(reloaded.body.product).toMatchObject({ name: "Nova Wireless Headphones" });
    expect(reloaded.body.product.variants.filter((v: { isActive: boolean }) => v.isActive)).toHaveLength(2);
  });

  it("archives a product instead of deleting it; there is no delete route", async () => {
    const { agent } = await signedInAdmin();
    const category = await createCategory(agent);
    const product = await createProduct(agent, category.id);

    const deleted = await agent.delete(`/admin/products/${product.id}`);
    const archived = await agent
      .put(`/admin/products/${product.id}`)
      .send(productPayload(category.id, { status: "ARCHIVED", variants: product.variants.map(({ id, sku, optionValue, priceMinor }) => ({ id, sku, optionValue, priceMinor })) }));

    expect(deleted.status).toBe(404);
    expect(archived.body.product.status).toBe("ARCHIVED");
    expect(await db.product.count()).toBe(1);
  });

  it("returns 404 for an unknown product", async () => {
    const { agent } = await signedInAdmin();

    expect((await agent.get("/admin/products/0193a5b0-7c1e-7000-8000-000000000001")).status).toBe(404);
  });
});

describe("listing products", () => {
  async function seed(agent: Agent) {
    const electronics = await createCategory(agent, "Electronics");
    const headphones = await createCategory(agent, "Headphones", { parentId: electronics.id });
    const home = await createCategory(agent, "Home");
    await createProduct(agent, headphones.id);
    await createProduct(agent, home.id, {
      name: "Luma Desk Lamp",
      status: "DRAFT",
      optionName: null,
      variants: [{ sku: "LUMA-01", priceMinor: 5_900_000, initialStock: 16 }],
    });
    await createProduct(agent, electronics.id, {
      name: "FieldWatch Pro",
      optionName: null,
      variants: [{ sku: "FW-PRO", priceMinor: 19_900_000, initialStock: 8 }],
    });
    return { electronics, headphones, home };
  }

  it("summarises price range, stock and variant count", async () => {
    const { agent } = await signedInAdmin();
    await seed(agent);

    const response = await agent.get("/admin/products").query({ q: "nova" });

    const list = adminProductListSchema.parse(response.body);
    expect(list.total).toBe(1);
    expect(list.items[0]).toMatchObject({
      name: "Nova Wireless Headphones",
      categoryName: "Headphones",
      minPriceMinor: 8_900_000,
      maxPriceMinor: 8_900_000,
      totalStock: 24,
      variantCount: 2,
      imageUrl: null,
    });
  });

  it("searches by SKU as well as name", async () => {
    const { agent } = await signedInAdmin();
    await seed(agent);

    const response = await agent.get("/admin/products").query({ q: "fw-pro" });

    expect(adminProductListSchema.parse(response.body).items.map((item) => item.name)).toEqual(["FieldWatch Pro"]);
  });

  it("filters by status", async () => {
    const { agent } = await signedInAdmin();
    await seed(agent);

    const response = await agent.get("/admin/products").query({ status: "DRAFT" });

    expect(adminProductListSchema.parse(response.body).items.map((item) => item.name)).toEqual(["Luma Desk Lamp"]);
  });

  it("includes sub-category products when filtering by a parent category", async () => {
    const { agent } = await signedInAdmin();
    const { electronics } = await seed(agent);

    const response = await agent.get("/admin/products").query({ categoryId: electronics.id });

    expect(adminProductListSchema.parse(response.body).items.map((item) => item.name).sort()).toEqual([
      "FieldWatch Pro",
      "Nova Wireless Headphones",
    ]);
  });

  it("pages through results without overlap and reports the total", async () => {
    const { agent } = await signedInAdmin();
    await seed(agent);

    const first = adminProductListSchema.parse((await agent.get("/admin/products").query({ pageSize: 2, page: 1 })).body);
    const second = adminProductListSchema.parse((await agent.get("/admin/products").query({ pageSize: 2, page: 2 })).body);

    expect(first.total).toBe(3);
    expect(first.items).toHaveLength(2);
    expect(second.items).toHaveLength(1);
    expect(new Set([...first.items, ...second.items].map((item) => item.id)).size).toBe(3);
  });

  it("rejects an oversized page instead of returning everything", async () => {
    const { agent } = await signedInAdmin();

    const response = await agent.get("/admin/products").query({ pageSize: 5000 });

    expect(response.status).toBe(400);
  });
});

describe("product images", () => {
  async function setup() {
    const { agent, app } = await signedInAdmin();
    const category = await createCategory(agent);
    const product = await createProduct(agent, category.id);
    return { agent, app, product };
  }

  function upload(agent: Agent, productId: string, bytes: Buffer, filename = "photo.png", altText = "Black headphones, front view") {
    return agent.post(`/admin/products/${productId}/images`).field("altText", altText).attach("file", bytes, filename);
  }

  it("stores an image, serves it publicly and shows it on the product", async () => {
    const { agent, app, product } = await setup();

    const response = await upload(agent, product.id, PNG);

    expect(response.status).toBe(201);
    const image = response.body.image as { url: string; altText: string; position: number };
    expect(image).toMatchObject({ altText: "Black headphones, front view", position: 0 });
    expect(image.url).toMatch(new RegExp(`^/api/media/products/${product.id}/[0-9a-f-]{36}\\.png$`));

    const served = await request(app).get(image.url.replace(/^\/api/, ""));
    expect(served.status).toBe(200);
    expect(served.headers["content-type"]).toBe("image/png");
    expect(served.headers["x-content-type-options"]).toBe("nosniff");

    const list = adminProductListSchema.parse((await agent.get("/admin/products")).body);
    expect(list.items[0]!.imageUrl).toBe(image.url);
  });

  it("decides the type from the file's bytes, not its name", async () => {
    const { agent, product } = await setup();

    const disguised = await upload(agent, product.id, Buffer.from("<script>alert(1)</script>"), "innocent.png");
    const honest = await upload(agent, product.id, JPEG, "misnamed.png");

    expect(disguised.status).toBe(400);
    expect(issuePaths(disguised.body)).toEqual(["file"]);
    expect(honest.status).toBe(201);
    expect(honest.body.image.url).toMatch(/\.jpg$/);
  });

  it("never uses the uploaded filename in the stored path", async () => {
    const { agent, product } = await setup();

    const response = await upload(agent, product.id, PNG, "../../../evil.png");

    expect(response.status).toBe(201);
    expect(response.body.image.url).not.toContain("evil");
    expect(existsSync(path.join(TEST_MEDIA_DIR, "..", "evil.png"))).toBe(false);
  });

  it("requires alternative text", async () => {
    const { agent, product } = await setup();

    const response = await upload(agent, product.id, PNG, "photo.png", "   ");

    expect(response.status).toBe(400);
    expect(issuePaths(response.body)).toEqual(["altText"]);
    expect(await db.productImage.count()).toBe(0);
  });

  it("rejects a file over the size limit", async () => {
    const { agent, product } = await setup();
    const tooBig = Buffer.concat([PNG, Buffer.alloc(5 * 1024 * 1024)]);

    const response = await upload(agent, product.id, tooBig);

    expect(response.status).toBe(400);
    expect(issuePaths(response.body)).toEqual(["file"]);
  });

  it("stops at eight images per product", async () => {
    const { agent, product } = await setup();
    for (let i = 0; i < 8; i += 1) await upload(agent, product.id, PNG).expect(201);

    const response = await upload(agent, product.id, PNG);

    expect(response.status).toBe(409);
    expect(await db.productImage.count()).toBe(8);
  });

  it("reorders images, and refuses a list that is not exactly the product's images", async () => {
    const { agent, product } = await setup();
    const first = (await upload(agent, product.id, PNG)).body.image.id as string;
    const second = (await upload(agent, product.id, JPEG)).body.image.id as string;

    const reordered = await agent.put(`/admin/products/${product.id}/images/order`).send({ imageIds: [second, first] });
    const partial = await agent.put(`/admin/products/${product.id}/images/order`).send({ imageIds: [second] });

    expect(reordered.status).toBe(200);
    expect(reordered.body.images.map((image: { id: string }) => image.id)).toEqual([second, first]);
    expect(partial.status).toBe(400);
  });

  it("deletes an image, removes its file and closes the gap in positions", async () => {
    const { agent, app, product } = await setup();
    const first = (await upload(agent, product.id, PNG)).body.image as { id: string; url: string };
    await upload(agent, product.id, JPEG);

    const response = await agent.delete(`/admin/products/${product.id}/images/${first.id}`);

    expect(response.status).toBe(204);
    const remaining = await db.productImage.findMany();
    expect(remaining.map((image) => image.position)).toEqual([0]);
    expect((await request(app).get(first.url.replace(/^\/api/, ""))).status).toBe(404);
  });

  it("will not change or delete an image through a different product", async () => {
    const { agent, product } = await setup();
    const image = (await upload(agent, product.id, PNG)).body.image as { id: string };
    const category = await db.category.findFirstOrThrow();
    const other = await createProduct(agent, category.id, {
      name: "Other",
      variants: [{ sku: "OTHER-01", optionValue: "Black", priceMinor: 100 }],
    });

    const patched = await agent.patch(`/admin/products/${other.id}/images/${image.id}`).send({ altText: "Hijacked" });
    const deleted = await agent.delete(`/admin/products/${other.id}/images/${image.id}`);

    expect(patched.status).toBe(404);
    expect(deleted.status).toBe(404);
    expect(await db.productImage.count()).toBe(1);
  });

  it("removes the stored file again if saving its record fails", async () => {
    const stored: string[] = [];
    const deleted: string[] = [];
    const { agent } = await signedInAdmin(
      buildTestApp({
        imageStorage: {
          put: async (key) => {
            stored.push(key);
            // Simulate the product disappearing between the checks and the insert.
            await db.inventoryMovement.deleteMany();
            await db.product.deleteMany();
          },
          delete: async (key) => {
            deleted.push(key);
          },
        },
      }),
    );
    const category = await createCategory(agent);
    const product = await createProduct(agent, category.id);

    const response = await upload(agent, product.id, PNG);

    expect(response.status).toBeGreaterThanOrEqual(400);
    expect(stored).toHaveLength(1);
    expect(deleted).toEqual(stored);
  });

  it("can keep images in the database instead, for hosts without a durable disk", async () => {
    const env = { ...TEST_ENV, MEDIA_STORAGE: "database" as const };
    const { agent, app } = await signedInAdmin(buildTestApp({ env }));
    const product = await createProduct(agent, (await createCategory(agent)).id);

    const image = (await upload(agent, product.id, PNG)).body.image as { id: string; url: string };
    const path = image.url.replace(/^\/api/, "");

    const served = await request(app).get(path);
    expect(served.status).toBe(200);
    expect(served.headers["content-type"]).toBe("image/png");
    expect(served.headers["cache-control"]).toBe("public, max-age=31536000, immutable");
    expect(served.headers["x-content-type-options"]).toBe("nosniff");
    expect(Buffer.compare(served.body as Buffer, PNG)).toBe(0);
    expect(await db.mediaObject.count()).toBe(1);

    expect((await request(app).get("/media/products/nothing-here.png")).status).toBe(404);

    await agent.delete(`/admin/products/${product.id}/images/${image.id}`).expect(204);
    expect((await request(app).get(path)).status).toBe(404);
    expect(await db.mediaObject.count()).toBe(0);
  });

  it("does not serve directory listings or files outside the media folder", async () => {
    const { app } = await setup();

    expect((await request(app).get("/media/")).status).toBe(404);
    expect((await request(app).get("/media/..%2f..%2fpackage.json")).status).toBeGreaterThanOrEqual(400);
  });
});
