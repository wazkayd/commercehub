import "dotenv/config";
import { defineConfig } from "prisma/config";

// `prisma generate` does not need a database, so a missing DATABASE_URL must not fail it
// (CI generates the client before any database exists). Migrate commands do need it.
export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
  },
  datasource: {
    url: process.env.DATABASE_URL ?? "",
  },
});
