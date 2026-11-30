import "dotenv/config";

/**
 * Tests run against a separate database on the same server: the development database name
 * with a `_test` suffix. Tests truncate tables, so they must never point at development data.
 */
export function testDatabaseUrl(): string {
  const base = process.env.DATABASE_URL;
  if (!base) throw new Error("DATABASE_URL must be set to run API tests (see apps/api/.env.example)");

  const url = new URL(base);
  url.pathname = `${url.pathname.replace(/_test$/, "")}_test`;
  return url.toString();
}

export function databaseName(connectionString: string): string {
  return new URL(connectionString).pathname.replace(/^\//, "");
}
