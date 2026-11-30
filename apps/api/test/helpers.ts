import { pino } from "pino";
import { createApp, type AppDependencies } from "../src/app";
import { createPrismaClient } from "../src/lib/prisma";
import { hashPassword } from "../src/modules/identity/password";
import { testDatabaseUrl } from "./test-database";

export const ALLOWED_ORIGIN = "http://localhost:3000";
export const SESSION_COOKIE = "ch_session";

export const db = createPrismaClient(testDatabaseUrl());

export function buildTestApp(overrides: Partial<AppDependencies> = {}) {
  return createApp({
    env: { CORS_ORIGINS: [ALLOWED_ORIGIN], NODE_ENV: "test", SESSION_TTL_DAYS: 7, TRUST_PROXY: 0 },
    logger: pino({ level: "silent" }),
    db,
    // Generous by default so unrelated tests are never throttled.
    credentialRateLimit: { windowMs: 60_000, limit: 1_000 },
    ...overrides,
  });
}

export async function resetDatabase(): Promise<void> {
  await db.$executeRawUnsafe('TRUNCATE TABLE "sessions", "users" CASCADE');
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
