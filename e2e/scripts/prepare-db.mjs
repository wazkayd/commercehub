// Runs before the API starts for an end-to-end run: makes sure the dedicated database
// exists, applies migrations, and resets it to the demo data set.
//
// It receives its configuration through the environment (set by playwright.config.ts) and
// refuses to touch any database whose name does not end in `_e2e`.
import { execSync } from "node:child_process";
import pg from "pg";

const target = new URL(process.env.DATABASE_URL ?? "");
const name = target.pathname.replace(/^\//, "");
if (!/^[a-z0-9_]+_e2e$/i.test(name)) {
  console.error(`Refusing to prepare "${name}": the end-to-end database name must end in _e2e.`);
  process.exit(1);
}

// Connect to the server's maintenance database to create ours if it is missing.
const maintenance = new URL(target);
maintenance.pathname = "/postgres";
const client = new pg.Client({ connectionString: maintenance.toString() });
await client.connect();
try {
  const existing = await client.query("SELECT 1 FROM pg_database WHERE datname = $1", [name]);
  if (existing.rowCount === 0) await client.query(`CREATE DATABASE "${name}"`);
} finally {
  await client.end();
}

const run = (command) => execSync(command, { stdio: "inherit", env: process.env });
run("npx prisma migrate deploy");
run("npx tsx src/demo/cli.ts reset --confirm-wipe");
