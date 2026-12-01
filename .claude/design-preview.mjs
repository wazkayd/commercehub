// Starts a second copy of the API or the web app for design work, on its own ports and its
// own database (commercehub_design), so it never touches the development database.
//   node .claude/design-preview.mjs api   -> http://localhost:4200
//   node .claude/design-preview.mjs web   -> http://localhost:3300
import { execSync, spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const which = process.argv[2];
const DATABASE_URL = "postgresql://commercehub:commercehub@localhost:5433/commercehub_design?schema=public";

if (which === "api") {
  const cwd = path.join(root, "apps/api");
  const env = {
    ...process.env,
    DATABASE_URL,
    PORT: "4200",
    CORS_ORIGINS: "http://localhost:3300",
    WEB_BASE_URL: "http://localhost:3300",
    MEDIA_STORAGE_DIR: "./storage/media-design",
  };
  const admin = new pg.Client({ connectionString: DATABASE_URL.replace("/commercehub_design", "/postgres") });
  await admin.connect();
  const exists = await admin.query("SELECT 1 FROM pg_database WHERE datname = 'commercehub_design'");
  if (exists.rowCount === 0) await admin.query('CREATE DATABASE "commercehub_design"');
  await admin.end();
  execSync("npx prisma migrate deploy", { cwd, env, stdio: "inherit" });
  if (process.argv.includes("--reset")) execSync("npx tsx src/demo/cli.ts reset --confirm-wipe", { cwd, env, stdio: "inherit" });
  spawn("npx", ["tsx", "watch", "src/server.ts"], { cwd, env, stdio: "inherit", shell: true });
} else if (which === "web") {
  spawn("npx", ["next", "dev", "-p", "3300"], {
    cwd: path.join(root, "apps/web"),
    env: { ...process.env, API_URL: "http://localhost:4200", NEXT_DIST_DIR: ".next-design", NEXT_TELEMETRY_DISABLED: "1" },
    stdio: "inherit",
    shell: true,
  });
} else {
  console.error("Usage: node .claude/design-preview.mjs <api|web> [--reset]");
  process.exit(1);
}
