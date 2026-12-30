import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";

const here = path.dirname(fileURLToPath(import.meta.url));
export const API_DIR = path.resolve(here, "../apps/api");
export const WEB_DIR = path.resolve(here, "../apps/web");

// Local runs read the same file the API uses. In CI the variables are set by the workflow.
dotenv.config({ path: path.join(API_DIR, ".env"), quiet: true });

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} must be set to run end-to-end tests (see apps/api/.env.example)`);
  return value;
}

/** Ports chosen so a developer's own `npm run dev` (3000/4000) can keep running alongside. */
export const WEB_PORT = 3200;
export const API_PORT = 4100;
export const WEB_URL = `http://localhost:${WEB_PORT}`;
export const API_URL = `http://localhost:${API_PORT}`;

/**
 * End-to-end tests wipe and reseed their database on every run, so they use their own:
 * the development database's name with an `_e2e` suffix.
 */
export function e2eDatabaseUrl(): string {
  const url = new URL(required("DATABASE_URL"));
  url.pathname = `${url.pathname.replace(/_(e2e|test)$/, "")}_e2e`;
  return url.toString();
}

export const credentials = {
  admin: { email: required("SEED_ADMIN_EMAIL"), password: required("SEED_ADMIN_PASSWORD") },
  /** Ada is a demo customer with delivered orders, so she can review and has order history. */
  customer: { email: "ada@commercehub.test", password: required("DEMO_CUSTOMER_PASSWORD") },
};

/** Environment for the API server and the database preparation script. */
export function apiEnv(): Record<string, string> {
  return {
    NODE_ENV: "development",
    PORT: String(API_PORT),
    LOG_LEVEL: "warn",
    DATABASE_URL: e2eDatabaseUrl(),
    CORS_ORIGINS: WEB_URL,
    WEB_BASE_URL: WEB_URL,
    TRUST_PROXY: "1",
    // The read-only merchant demo is exercised by its own spec.
    DEMO_ACCESS: "true",
    MEDIA_STORAGE_DIR: "./storage/e2e-media",
    // Empty on purpose: the suite must never talk to a real payment provider.
    PAYSTACK_SECRET_KEY: "",
    SEED_ADMIN_EMAIL: credentials.admin.email,
    SEED_ADMIN_PASSWORD: credentials.admin.password,
    DEMO_CUSTOMER_PASSWORD: credentials.customer.password,
  };
}
