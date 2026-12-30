import { randomUUID } from "node:crypto";
import { readFile, rm } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { pino } from "pino";
import { buildApp } from "../app";
import type { PrismaClient } from "../lib/prisma";
import type { CartOwner } from "../modules/cart/cart.service";
import { hashPassword } from "../modules/identity/password";
import { createSimulatedProvider } from "../modules/payments/simulated.provider";
import { DEMO_CATEGORIES, DEMO_CUSTOMERS, DEMO_DISCOUNTS, DEMO_ORDERS, DEMO_PRODUCTS, DEMO_REVIEWS, type DemoOrder } from "./demo-data";

export interface DemoSeedOptions {
  db: PrismaClient;
  /** Where the product photographs go. Defaults to local disk, under `mediaDir`. */
  mediaStorage?: "disk" | "database";
  mediaDir: string;
  currency: string;
  timeZone: string;
  admin: { name: string; email: string; password: string };
  /** Shared password for the demo customer accounts. */
  customerPassword: string;
  now?: Date;
}

export interface DemoSeedResult {
  categories: number;
  products: number;
  customers: number;
  orders: number;
  reviews: number;
}

/** The licensed product photographs; sources are listed in ATTRIBUTION.md. */
const PHOTOS_DIR = fileURLToPath(new URL("./photos/", import.meta.url));

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

const TABLES = [
  "media_objects",
  "visits",
  "discount_codes",
  "reviews",
  "wishlist_items",
  "payment_events",
  "order_status_history",
  "payments",
  "inventory_movements",
  "order_items",
  "orders",
  "cart_items",
  "carts",
  "product_images",
  "product_variants",
  "products",
  "categories",
  "sessions",
  "users",
];

/**
 * Deletes every row the application owns, and the uploaded product images.
 * Migrations are untouched. This is irreversible, so callers must guard it (see cli.ts).
 */
export async function wipeStore(db: PrismaClient, mediaDir: string): Promise<void> {
  await db.$executeRawUnsafe(`TRUNCATE TABLE ${TABLES.map((table) => `"${table}"`).join(", ")} CASCADE`);
  await rm(path.join(mediaDir, "products"), { recursive: true, force: true });
}

/**
 * Fills an empty store with the demo catalogue, customers, orders and reviews.
 *
 * Everything is created through the same services the HTTP API uses, so the demo data
 * obeys every rule real data does: stock is reserved and logged, payments are settled
 * through the (simulated) provider, orders move through valid status changes, and reviews
 * are only written by customers with a delivered order. Only timestamps are adjusted
 * afterwards, to spread the history over the past month.
 */
export async function seedDemo(options: DemoSeedOptions): Promise<DemoSeedResult> {
  const { db } = options;
  if ((await db.product.count()) > 0 || (await db.order.count()) > 0) {
    throw new Error("The store already has products or orders. Reset it before seeding demo data.");
  }

  const realNow = options.now ?? new Date();
  let clock = realNow;
  const provider = createSimulatedProvider({ webBaseUrl: "http://localhost:3000", signingSecret: randomUUID() });
  const { services } = buildApp({
    env: {
      CORS_ORIGINS: ["http://localhost:3000"],
      NODE_ENV: "development",
      DEMO_ACCESS: false,
      SESSION_TTL_DAYS: 7,
      TRUST_PROXY: 0,
      STORE_CURRENCY: options.currency,
      STORE_TIME_ZONE: options.timeZone,
      MEDIA_STORAGE: options.mediaStorage ?? "disk",
      MEDIA_STORAGE_DIR: options.mediaDir,
      MEDIA_BASE_URL: "/api/media",
      WEB_BASE_URL: "http://localhost:3000",
      PAYSTACK_SECRET_KEY: undefined,
    },
    logger: pino({ level: "silent" }),
    db,
    paymentProvider: provider,
    now: () => clock,
  });

  // ---- People ---------------------------------------------------------------

  const admin = await db.user.upsert({
    where: { email: options.admin.email.toLowerCase() },
    create: {
      email: options.admin.email.toLowerCase(),
      name: options.admin.name,
      role: "ADMIN",
      passwordHash: await hashPassword(options.admin.password),
    },
    update: {},
  });

  const customerHash = await hashPassword(options.customerPassword);
  const customers: Array<{ id: string }> = [];
  for (const customer of DEMO_CUSTOMERS) {
    // Accounts are older than the oldest demo order, as a real customer history would be.
    const createdAt = new Date(realNow.getTime() - (70 + customers.length * 3) * DAY);
    customers.push(await db.user.create({ data: { email: customer.email, name: customer.name, passwordHash: customerHash, createdAt } }));
  }

  // ---- Catalogue ------------------------------------------------------------

  const categoryIds = new Map<string, string>();
  let categoryCount = 0;
  for (const [index, category] of DEMO_CATEGORIES.entries()) {
    const parent = await services.categories.create({
      name: category.name,
      description: category.description,
      parentId: null,
      sortOrder: index,
    });
    categoryIds.set(category.name, parent.id);
    categoryCount += 1;
    for (const [childIndex, child] of category.children.entries()) {
      const created = await services.categories.create({
        name: child.name,
        description: child.description,
        parentId: parent.id,
        sortOrder: childIndex,
      });
      categoryIds.set(child.name, created.id);
      categoryCount += 1;
    }
  }

  // Products are created a little apart in time so "newest first" has a stable, sensible order.
  const catalogueStart = realNow.getTime() - 60 * DAY;
  for (const [index, product] of DEMO_PRODUCTS.entries()) {
    const categoryId = categoryIds.get(product.category);
    if (!categoryId) throw new Error(`Demo product "${product.name}" names an unknown category "${product.category}"`);

    const created = await services.products.create(
      {
        name: product.name,
        description: product.description,
        categoryId,
        status: product.status ?? "ACTIVE",
        optionName: product.optionName ?? null,
        variants: product.variants.map((variant) => ({
          sku: variant.sku,
          optionValue: variant.optionValue ?? null,
          priceMinor: variant.price * 100,
          compareAtPriceMinor: variant.compareAt ? variant.compareAt * 100 : null,
          initialStock: variant.stock,
        })),
      },
      admin.id,
    );
    for (const image of product.images) {
      await services.products.addImage(created.id, { bytes: await readFile(path.join(PHOTOS_DIR, image.file)) }, image.alt);
    }

    const createdAt = product.addedDaysAgo
      ? new Date(realNow.getTime() - product.addedDaysAgo * DAY - 12 * HOUR)
      : new Date(catalogueStart + index * HOUR);
    await db.product.update({ where: { id: created.id }, data: { createdAt } });
    await db.inventoryMovement.updateMany({ where: { variant: { productId: created.id } }, data: { createdAt } });
  }

  const variants = await db.productVariant.findMany({ select: { id: true, sku: true } });
  const variantBySku = new Map(variants.map((variant) => [variant.sku, variant.id]));

  // ---- Discount codes -------------------------------------------------------

  for (const discount of DEMO_DISCOUNTS) {
    await db.discountCode.create({
      data: {
        code: discount.code,
        description: discount.description,
        type: discount.type,
        value: discount.type === "FIXED" ? discount.value * 100 : discount.value,
        minSubtotalMinor: (discount.minSubtotal ?? 0) * 100,
        usageLimit: discount.usageLimit ?? null,
        // Codes that start in the past are dated from before the oldest demo order.
        startsAt: discount.startsInDays === undefined ? null : new Date(realNow.getTime() + discount.startsInDays * DAY),
        endsAt: discount.endsInDays === undefined ? null : new Date(realNow.getTime() + discount.endsInDays * DAY),
        isActive: !discount.paused,
        createdAt: new Date(realNow.getTime() - 60 * DAY),
      },
    });
  }

  // ---- Orders ---------------------------------------------------------------

  async function placeDemoOrder(plan: DemoOrder): Promise<void> {
    // Midday-ish in the store's zone; never in the future.
    const placedAt = new Date(Math.min(realNow.getTime() - 5 * 60_000, startOfUtcDay(realNow) - plan.daysAgo * DAY + plan.hour * HOUR));
    const times: Date[] = [];
    const tick = (advanceMs = 0) => {
      clock = new Date(Math.min(realNow.getTime(), clock.getTime() + advanceMs));
      times.push(clock);
    };
    clock = placedAt;

    const customer = plan.customer === null ? null : DEMO_CUSTOMERS[plan.customer]!;
    const user = plan.customer === null ? null : customers[plan.customer]!;
    const contact = customer ?? { name: "Guest Shopper", email: "guest@commercehub.test", phone: "+234 800 000 0199", address: "1 Demo Close", city: "Lagos", state: "Lagos" as const };

    let owner: CartOwner | null = user ? { kind: "user", userId: user.id } : null;
    for (const item of plan.items) {
      const variantId = variantBySku.get(item.sku);
      if (!variantId) throw new Error(`Demo order names an unknown SKU "${item.sku}"`);
      const added = await services.carts.addItem(owner, { variantId, quantity: item.quantity });
      if (added.guestToken) owner = { kind: "guest", token: added.guestToken };
    }

    const { order, paymentUrl } = await services.orders.placeOrder(owner, {
      idempotencyKey: randomUUID(),
      email: contact.email,
      fullName: contact.name,
      phone: contact.phone,
      addressLine1: contact.address,
      addressLine2: null,
      city: contact.city,
      state: contact.state,
      deliveryMethod: plan.delivery ?? "STANDARD",
      discountCode: plan.discount ?? null,
    });
    tick(); // placed
    const paymentReference = new URL(paymentUrl).searchParams.get("reference")!;
    const reference = order.reference;

    if (plan.outcome === "abandoned") {
      // The customer never paid; the reservation lapses and the stock is returned.
      clock = new Date(Math.min(realNow.getTime(), placedAt.getTime() + 16 * 60_000));
      await services.orders.expireStaleOrders();
      times.push(clock);
    } else {
      provider.decide(paymentReference, plan.outcome === "declined" ? "failure" : "success");
      clock = new Date(Math.min(realNow.getTime(), placedAt.getTime() + 2 * 60_000));
      await services.orders.confirmPayment(owner, paymentReference);
      times.push(clock);

      const move = async (status: "PROCESSING" | "SHIPPED" | "DELIVERED" | "CANCELLED", afterMs: number, extra: { note?: string; trackingNumber?: string } = {}) => {
        tick(afterMs);
        await services.fulfilment.transition(reference, { status, note: extra.note ?? null, trackingNumber: extra.trackingNumber ?? null }, admin.id);
      };
      if (plan.outcome === "cancelled") {
        await move("CANCELLED", 3 * HOUR, { note: "Item found damaged before dispatch (demo data)" });
      } else if (plan.outcome !== "declined" && plan.outcome !== "paid") {
        await move("PROCESSING", 2 * HOUR);
        if (plan.outcome === "shipped" || plan.outcome === "delivered") {
          await move("SHIPPED", 20 * HOUR, { trackingNumber: `DEMO-${String(10_000 + DEMO_ORDERS.indexOf(plan))}` });
        }
        if (plan.outcome === "delivered") await move("DELIVERED", 2 * DAY);
      }
    }

    // The services stamp rows with the real time of writing. Move those stamps to the
    // simulated times so the order's history reads in sequence across the past month.
    const row = await db.order.findUniqueOrThrow({
      where: { reference },
      include: { history: { orderBy: { id: "asc" } }, movements: { orderBy: { id: "asc" } } },
    });
    await db.order.update({ where: { id: row.id }, data: { createdAt: placedAt } });
    for (const [index, entry] of row.history.entries()) {
      await db.orderStatusHistory.update({ where: { id: entry.id }, data: { createdAt: times[index] ?? times.at(-1) ?? placedAt } });
    }
    for (const movement of row.movements) {
      await db.inventoryMovement.update({
        where: { id: movement.id },
        data: { createdAt: movement.reason === "RELEASE" ? (times.at(-1) ?? placedAt) : placedAt },
      });
    }
    await db.payment.updateMany({ where: { orderId: row.id }, data: { createdAt: placedAt } });
  }

  // Oldest first, so stock is drawn down in the order the history says it was.
  for (const plan of [...DEMO_ORDERS].sort((a, b) => b.daysAgo - a.daysAgo)) {
    await placeDemoOrder(plan);
  }
  clock = realNow;

  // ---- Visits ---------------------------------------------------------------

  // Sixty days of storefront visits, so the conversion rate has a denominator. The daily
  // count follows a fixed pattern (busier at weekends), not chance, so every seed is alike.
  const visits: Array<{ createdAt: Date }> = [];
  for (let daysAgo = 59; daysAgo >= 0; daysAgo -= 1) {
    const day = new Date(startOfUtcDay(realNow) - daysAgo * DAY);
    const weekend = day.getUTCDay() === 0 || day.getUTCDay() === 6;
    const count = 14 + ((daysAgo * 7) % 9) + (weekend ? 8 : 0) + (daysAgo < 30 ? 4 : 0);
    for (let visit = 0; visit < count; visit += 1) {
      const at = new Date(day.getTime() + 7 * HOUR + Math.floor((visit * 15 * HOUR) / count));
      if (at.getTime() <= realNow.getTime()) visits.push({ createdAt: at });
    }
  }
  await db.visit.createMany({ data: visits });

  // ---- Reviews --------------------------------------------------------------

  for (const [index, review] of DEMO_REVIEWS.entries()) {
    const product = await db.product.findFirstOrThrow({ where: { name: review.product } });
    const user = customers[review.customer]!;
    // Goes through the same eligibility check as a real review: no delivered order, no review.
    await services.engagement.writeReview(user.id, product.slug, { rating: review.rating, body: review.body });
    await db.review.updateMany({
      where: { productId: product.id, userId: user.id },
      data: { createdAt: new Date(realNow.getTime() - (DEMO_REVIEWS.length - index) * 20 * HOUR) },
    });
  }

  return {
    categories: categoryCount,
    products: DEMO_PRODUCTS.length,
    customers: customers.length,
    orders: DEMO_ORDERS.length,
    reviews: DEMO_REVIEWS.length,
  };
}

function startOfUtcDay(date: Date): number {
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
}
