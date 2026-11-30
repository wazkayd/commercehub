import "dotenv/config";
import { registerRequestSchema } from "@commercehub/contracts";
import { createPrismaClient } from "../src/lib/prisma";
import { hashPassword } from "../src/modules/identity/password";

/**
 * Creates (or updates) the merchant administrator from SEED_ADMIN_* variables.
 * This is the only way an ADMIN account comes into existence: public registration
 * always creates customers.
 */
async function main(): Promise<void> {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) throw new Error("DATABASE_URL is required");

  const input = registerRequestSchema.safeParse({
    name: process.env.SEED_ADMIN_NAME ?? "Store Admin",
    email: process.env.SEED_ADMIN_EMAIL,
    password: process.env.SEED_ADMIN_PASSWORD,
  });
  if (!input.success) {
    const problems = input.error.issues.map((issue) => `SEED_ADMIN_${String(issue.path[0]).toUpperCase()}: ${issue.message}`);
    throw new Error(`Cannot seed the administrator:\n  - ${problems.join("\n  - ")}`);
  }

  const db = createPrismaClient(databaseUrl);
  try {
    const { name, email, password } = input.data;
    const passwordHash = await hashPassword(password);
    const admin = await db.user.upsert({
      where: { email },
      create: { email, name, passwordHash, role: "ADMIN" },
      update: { name, passwordHash, role: "ADMIN" },
    });
    // Changing the password signs the administrator out everywhere.
    await db.session.deleteMany({ where: { userId: admin.id } });
    console.error(`Administrator ready: ${admin.email}`);
  } finally {
    await db.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
