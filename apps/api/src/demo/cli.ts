import "dotenv/config";
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from "@commercehub/contracts";
import { z } from "zod";
import { createPrismaClient } from "../lib/prisma";
import { seedDemo, wipeStore } from "./seed-demo";

/**
 * Demo data commands.
 *
 *   tsx src/demo/cli.ts seed                    Fill an EMPTY store with demo data.
 *   tsx src/demo/cli.ts seed --if-empty         The same, but do nothing if the store has data.
 *                                               Safe to run on every deployment.
 *   tsx src/demo/cli.ts reset --confirm-wipe    DELETE everything, then fill with demo data.
 *
 * `reset` is destructive by design (it is how a public demo is returned to a known state),
 * so it needs the explicit flag, and it refuses to run in production unless
 * ALLOW_DEMO_RESET=true is set for that environment on purpose.
 */

const envSchema = z.object({
  NODE_ENV: z.string().default("development"),
  DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),
  STORE_CURRENCY: z.string().default("NGN"),
  STORE_TIME_ZONE: z.string().default("Africa/Lagos"),
  MEDIA_STORAGE: z.enum(["disk", "database"]).default("disk"),
  MEDIA_STORAGE_DIR: z.string().default("./storage/media"),
  ALLOW_DEMO_RESET: z.string().optional(),
  SEED_ADMIN_NAME: z.string().default("Store Admin"),
  SEED_ADMIN_EMAIL: z.email("SEED_ADMIN_EMAIL must be an email address"),
  SEED_ADMIN_PASSWORD: z.string().min(PASSWORD_MIN_LENGTH, "SEED_ADMIN_PASSWORD is too short").max(PASSWORD_MAX_LENGTH),
  DEMO_CUSTOMER_PASSWORD: z.string().min(PASSWORD_MIN_LENGTH, "DEMO_CUSTOMER_PASSWORD is too short").max(PASSWORD_MAX_LENGTH),
});

async function main(): Promise<void> {
  const [command, ...flags] = process.argv.slice(2);
  if (command !== "seed" && command !== "reset") {
    throw new Error('Usage: demo <seed|reset> [--if-empty] [--confirm-wipe]\n  seed   fill an empty store (--if-empty: do nothing if it has data)\n  reset  delete everything, then seed (needs --confirm-wipe)');
  }

  const parsed = envSchema.safeParse(process.env);
  if (!parsed.success) {
    // Name the variable, never its value.
    throw new Error(`Missing or invalid settings:\n${parsed.error.issues.map((issue) => `  - ${issue.path.join(".")}: ${issue.message}`).join("\n")}`);
  }
  const env = parsed.data;

  if (command === "reset") {
    if (!flags.includes("--confirm-wipe")) {
      throw new Error("reset deletes every product, order, customer and image. Re-run with --confirm-wipe to proceed.");
    }
    if (env.NODE_ENV === "production" && env.ALLOW_DEMO_RESET !== "true") {
      throw new Error("Refusing to wipe a production database. Set ALLOW_DEMO_RESET=true only for a dedicated demo environment.");
    }
  }

  const db = createPrismaClient(env.DATABASE_URL);
  try {
    if (command === "reset") {
      await wipeStore(db, env.MEDIA_STORAGE_DIR);
      console.error("Store wiped.");
    }
    if (command === "seed" && flags.includes("--if-empty") && ((await db.product.count()) > 0 || (await db.order.count()) > 0)) {
      console.error("The store already has data; demo data was not added.");
      return;
    }
    const result = await seedDemo({
      db,
      mediaStorage: env.MEDIA_STORAGE,
      mediaDir: env.MEDIA_STORAGE_DIR,
      currency: env.STORE_CURRENCY,
      timeZone: env.STORE_TIME_ZONE,
      admin: { name: env.SEED_ADMIN_NAME, email: env.SEED_ADMIN_EMAIL, password: env.SEED_ADMIN_PASSWORD },
      customerPassword: env.DEMO_CUSTOMER_PASSWORD,
    });
    console.error(
      `Demo data ready: ${result.categories} categories, ${result.products} products, ${result.customers} customers, ${result.orders} orders, ${result.reviews} reviews.`,
    );
  } finally {
    await db.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
