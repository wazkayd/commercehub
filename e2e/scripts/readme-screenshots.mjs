// Retakes the screenshots shown in the README, from a locally running store with demo data.
//
//   node e2e/scripts/readme-screenshots.mjs [baseUrl]     (default http://localhost:3000)
//
// Signs in as the seeded administrator using SEED_ADMIN_* from apps/api/.env. Never point
// this at a deployed store: its administrator password does not belong in a local file.
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";
import dotenv from "dotenv";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
dotenv.config({ path: path.join(root, "apps/api/.env"), quiet: true });

const baseURL = process.argv[2] ?? "http://localhost:3000";
if (!/^http:\/\/localhost:\d+$/.test(baseURL)) throw new Error("The base URL must be a local address such as http://localhost:3000");
const { SEED_ADMIN_EMAIL: email, SEED_ADMIN_PASSWORD: password } = process.env;
if (!email || !password) throw new Error("SEED_ADMIN_EMAIL and SEED_ADMIN_PASSWORD must be set in apps/api/.env");

const out = path.join(root, "docs/screenshots");
const browser = await chromium.launch();
const context = await browser.newContext({ baseURL, viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, reducedMotion: "reduce" });
const page = await context.newPage();

async function shot(name, url, { ready, fullPage = false } = {}) {
  await page.goto(url, { waitUntil: "networkidle" });
  if (ready) await ready();
  // The Next.js development badge is not part of the product.
  await page.addStyleTag({ content: "nextjs-portal { display: none !important; }" });
  // Let web fonts and photographs settle so nothing is caught half-drawn.
  await page.evaluate(() => document.fonts.ready);
  await page.waitForFunction(() => [...document.images].every((image) => image.complete));
  await page.screenshot({ path: path.join(out, `${name}.png`), fullPage });
  console.log(`saved ${name}.png`);
}

await shot("storefront-home", "/");
await shot("storefront-shop", "/shop?sort=bestselling");
await shot("storefront-product", "/products/luma-desk-lamp");

await page.goto("/sign-in?next=%2Fadmin");
await page.getByLabel("Email address").fill(email);
await page.getByLabel("Password", { exact: true }).fill(password);
await page.getByRole("button", { name: "Sign in" }).click();
await page.waitForURL((url) => !url.pathname.startsWith("/sign-in"));

await shot("admin-dashboard", "/admin");
await shot("admin-orders", "/admin/orders");
await shot("admin-analytics", "/admin/analytics");

await browser.close();
