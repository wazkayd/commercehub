import { execSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { databaseName, testDatabaseUrl } from "./test-database";

/** Runs once before the suite: creates the test database if needed and applies all migrations. */
export default async function globalSetup(): Promise<void> {
  const testUrl = testDatabaseUrl();
  const name = databaseName(testUrl);
  if (!/^[a-z0-9_]+$/i.test(name)) throw new Error(`Unexpected test database name: ${name}`);

  const admin = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await admin.connect();
  try {
    const existing = await admin.query("SELECT 1 FROM pg_database WHERE datname = $1", [name]);
    if (existing.rowCount === 0) await admin.query(`CREATE DATABASE "${name}"`);
  } finally {
    await admin.end();
  }

  execSync("npx prisma migrate deploy", {
    cwd: fileURLToPath(new URL("..", import.meta.url)),
    env: { ...process.env, DATABASE_URL: testUrl },
    stdio: "pipe",
  });
}
