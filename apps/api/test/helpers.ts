import os from "node:os";
import path from "node:path";
import { pino } from "pino";
import request from "supertest";
import { buildApp, type AppDependencies } from "../src/app";
import { createPrismaClient } from "../src/lib/prisma";
import { hashPassword } from "../src/modules/identity/password";
import { testDatabaseUrl } from "./test-database";

export const ALLOWED_ORIGIN = "http://localhost:3000";
export const SESSION_COOKIE = "ch_session";

export const db = createPrismaClient(testDatabaseUrl());

/** Uploaded test images go to a throwaway directory, never the development media folder. */
export const TEST_MEDIA_DIR = path.join(os.tmpdir(), "commercehub-test-media");

/** The settings test apps run with. Spread and override to test another configuration. */
export const TEST_ENV: AppDependencies["env"] = {
  CORS_ORIGINS: [ALLOWED_ORIGIN],
  NODE_ENV: "test",
  DEMO_ACCESS: false,
  SESSION_TTL_DAYS: 7,
  TRUST_PROXY: 0,
  STORE_CURRENCY: "NGN",
  MEDIA_STORAGE: "disk",
  MEDIA_STORAGE_DIR: TEST_MEDIA_DIR,
  MEDIA_BASE_URL: "/api/media",
  WEB_BASE_URL: "http://localhost:3000",
  STORE_TIME_ZONE: "Africa/Lagos",
  PAYSTACK_SECRET_KEY: undefined,
};

export function buildTestApp(overrides: Partial<AppDependencies> = {}) {
  return buildTestServices(overrides).app;
}

/** As `buildTestApp`, plus the services background jobs use (for example the expiry sweep). */
export function buildTestServices(overrides: Partial<AppDependencies> = {}) {
  return buildApp({
    env: TEST_ENV,
    logger: pino({ level: "silent" }),
    db,
    // Generous by default so unrelated tests are never throttled.
    credentialRateLimit: { windowMs: 60_000, limit: 1_000 },
    ...overrides,
  });
}

export async function resetDatabase(): Promise<void> {
  await db.$executeRawUnsafe(
    'TRUNCATE TABLE "media_objects", "visits", "discount_codes", "reviews", "wishlist_items", "payment_events", "order_status_history", "payments", "order_items", "orders", "cart_items", "carts", "inventory_movements", "product_images", "product_variants", "products", "categories", "sessions", "users" CASCADE',
  );
}

/** A supertest agent already signed in as a fresh administrator. */
export async function signedInAdmin(app = buildTestApp()) {
  const admin = await createUser({ email: "merchant@example.com", password: "merchant-password-1", role: "ADMIN" });
  const agent = request.agent(app);
  await agent.post("/auth/login").send({ email: admin.email, password: "merchant-password-1" }).expect(200);
  return { agent, admin, app };
}

export async function createUser(input: {
  email: string;
  password: string;
  name?: string;
  role?: "CUSTOMER" | "ADMIN";
}) {
  return db.user.create({
    data: {
      email: input.email,
      name: input.name ?? "Test User",
      role: input.role ?? "CUSTOMER",
      passwordHash: await hashPassword(input.password),
    },
  });
}

/** Extracts one cookie's attributes from a response's Set-Cookie headers. */
export function findSetCookie(headers: Record<string, unknown>, name: string): string | undefined {
  const raw = headers["set-cookie"];
  const list = Array.isArray(raw) ? (raw as string[]) : typeof raw === "string" ? [raw] : [];
  return list.find((entry) => entry.startsWith(`${name}=`));
}

export function cookieValue(setCookie: string): string {
  return setCookie.split(";")[0]!.split("=").slice(1).join("=");
}
