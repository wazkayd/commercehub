import { expect, test } from "@playwright/test";
import { addShownProductToCart, expectNoAccessibilityViolations, field, fillCheckout, signIn, visibleText } from "./helpers";

test.describe("storefront, as redesigned", () => {
  test("the header menus lead to categories, best sellers and the sale", async ({ page }) => {
    await page.goto("/");
    const nav = page.getByRole("navigation", { name: "Main" });

    await nav.getByRole("button", { name: "Categories" }).click();
    await nav.getByRole("link", { name: "Lighting" }).click();
    await expect(page).toHaveURL(/category=lighting/);
    await expect(page.getByRole("status")).toHaveText("3 products");

    await nav.getByRole("link", { name: "Best Sellers" }).click();
    await expect(page).toHaveURL(/sort=bestselling/);
    await expect(page.getByRole("article").first().getByRole("heading")).toHaveText("Stone Mug Set");

    await nav.getByRole("button", { name: "Shop" }).click();
    await page.keyboard.press("Escape");
    await expect(nav.getByRole("button", { name: "Shop" })).toHaveAttribute("aria-expanded", "false");
    await expect(nav.getByRole("button", { name: "Shop" })).toBeFocused();
  });

  test("the hero changes slide only when asked, and the announcement can be changed", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1, name: "Everyday Essentials, Elevated" })).toBeVisible();

    await page.getByRole("button", { name: /^Slide 2 of 4/ }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Comfort in the Details" })).toBeVisible();
    await expect(page.getByRole("button", { name: /^Slide 2 of 4/ })).toHaveAttribute("aria-current", "true");

    const announcements = page.getByRole("region", { name: "Store announcements" });
    await expect(announcements).toContainText("Free delivery on orders over ₦100,000");
    await announcements.getByRole("button", { name: "Next announcement" }).click();
    await expect(announcements).toContainText("Easy returns within 30 days");
  });

  test("a product with one version can be added straight from its card", async ({ page }) => {
    await page.goto("/shop?q=wallet");
    await expect(page.getByRole("link", { name: "Cart, 0 items" })).toBeVisible();

    await page.getByRole("button", { name: "Add Atlas Card Wallet to cart" }).click();

    await expect(page.getByRole("link", { name: "Cart, 1 item" })).toBeVisible();
    // A product with a choice of versions sends the customer to choose.
    await page.goto("/shop?q=nova");
    await page.getByRole("link", { name: "Choose options for Nova Wireless Headphones" }).click();
    await expect(page).toHaveURL(/\/products\/nova-wireless-headphones$/);
  });

  test("the product photograph can be opened larger and closed with Escape", async ({ page }) => {
    await page.goto("/products/luma-desk-lamp");

    await page.getByRole("button", { name: "View larger image" }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toBeHidden();
    await expect(page.getByRole("button", { name: "View larger image" })).toBeFocused();
  });

  test("a discount code lowers the amount paid, and the order records it", async ({ page }) => {
    await page.goto("/products/luma-desk-lamp");
    await addShownProductToCart(page);
    await page.goto("/checkout");
    await fillCheckout(page, { email: "bargain.hunter@commercehub.test", name: "Bargain Hunter" });
    await expect(page.getByRole("button", { name: "Pay ₦61,500.00" })).toBeVisible();

    // A code that cannot be used says why, and changes nothing.
    await field(page, "Discount code").fill("HARMATTAN");
    await page.getByRole("button", { name: "Apply" }).click();
    await expect(field(page, "Discount code")).toHaveAccessibleDescription("That code has expired.");
    await expect(page.getByRole("button", { name: "Pay ₦61,500.00" })).toBeVisible();

    await field(page, "Discount code").fill("welcome10");
    await page.getByRole("button", { name: "Apply" }).click();
    await expect(visibleText(page, "Discount (WELCOME10)")).toBeVisible();
    await expectNoAccessibilityViolations(page);

    // ₦59,000 less 10%, plus ₦2,500 delivery.
    await page.getByRole("button", { name: "Pay ₦55,600.00" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Pay ₦55,600.00" })).toBeVisible();
    await page.getByRole("button", { name: "Approve payment" }).click();

    await expect(page).toHaveURL(/\/orders\/CH-[A-Z0-9]{8}/);
    await expect(visibleText(page, "Discount (WELCOME10)")).toBeVisible();
    await expect(visibleText(page, "−₦5,900.00")).toBeVisible();
    await expect(visibleText(page, "₦55,600.00").last()).toBeVisible();
  });
});

test.describe("merchant workspace, new sections", () => {
  test.beforeEach(async ({ page }) => {
    await signIn(page, "admin", "/admin");
    await expect(page.getByRole("heading", { level: 1, name: "Dashboard" })).toBeVisible();
  });

  const sidebar = (page: import("@playwright/test").Page) => page.getByRole("navigation", { name: "Merchant workspace" });

  test("the sidebar reaches every section, and the bell lists what is waiting", async ({ page }) => {
    for (const section of ["Orders", "Products", "Inventory", "Customers", "Marketing", "Analytics", "Reports", "Settings"]) {
      await sidebar(page).getByRole("link", { name: new RegExp(`^${section}`) }).click();
      await expect(page.getByRole("heading", { level: 1, name: section })).toBeVisible();
    }
    await expect(sidebar(page).getByRole("link", { name: /^Orders \d+ waiting$/ })).toBeVisible();

    await page.getByRole("button", { name: /^Notifications, \d+ waiting$/ }).click();
    await page.getByRole("link", { name: /orders? to process/ }).filter({ visible: true }).first().click();
    await expect(page).toHaveURL(/\/admin\/orders\?status=PAID/);
  });

  test("customers are listed with what they have spent, and can be searched", async ({ page }) => {
    await page.goto("/admin/customers");
    const rows = page.getByRole("table").getByRole("row");
    // The demo customers are listed; accounts created by earlier tests may be too.
    await expect(page.getByRole("table")).toContainText("ada@commercehub.test");
    await expect(page.getByRole("table")).toContainText("kemi@commercehub.test");
    await expect(page.getByRole("table")).not.toContainText("admin@");

    await field(page, "Search").fill("tunde");
    await page.getByRole("button", { name: "Search" }).click();
    await expect(rows).toHaveCount(2);
    await expect(page.getByRole("table")).toContainText("tunde@commercehub.test");
  });

  test("a discount code can be created, paused and deleted", async ({ page }) => {
    await page.goto("/admin/marketing");
    await expect(page.getByRole("row").filter({ hasText: "HARMATTAN" })).toContainText("Expired");
    await expect(page.getByRole("row").filter({ hasText: "FESTIVE15" })).toContainText("Scheduled");

    await page.getByRole("button", { name: "New discount code" }).click();
    await field(page, "Code").fill("e2e-test");
    await field(page, "Percentage").fill("95");
    await page.getByRole("button", { name: "Create code" }).click();
    await expect(field(page, "Percentage")).toHaveAccessibleDescription(/from 1 to 90|at most 90%/);

    await field(page, "Percentage").fill("12");
    await page.getByRole("button", { name: "Create code" }).click();
    const row = page.getByRole("row").filter({ hasText: "E2E-TEST" });
    await expect(row).toContainText("12% off");
    await expect(row).toContainText("Active");

    await page.getByRole("button", { name: "Pause E2E-TEST" }).click();
    await expect(row).toContainText("Paused");

    await page.getByRole("button", { name: "Delete E2E-TEST" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Delete code" }).click();
    await expect(row).toHaveCount(0);
  });

  test("reports cover a chosen date range and download as CSV", async ({ page }) => {
    await page.goto("/admin/reports");
    await expect(page.getByRole("region", { name: "Sales by category" })).toContainText("Electronics");
    await expect(page.getByRole("region", { name: "Sales by product" })).toContainText("Stone Mug Set");

    const download = page.waitForEvent("download");
    await page.getByRole("link", { name: /^Orders \(CSV\)/ }).click();
    const file = await download;
    expect(file.suggestedFilename()).toMatch(/^commercehub-orders_\d{4}-\d{2}-\d{2}_to_\d{4}-\d{2}-\d{2}\.csv$/);

    // A reversed range is explained, and the page falls back to the last 30 days.
    await page.goto("/admin/reports?from=2026-12-01&to=2026-01-01");
    await expect(page.getByRole("status").filter({ hasText: "must not be before the start date" })).toBeVisible();
  });

  test("analytics shows the path from visits to paid orders", async ({ page }) => {
    await page.goto("/admin/analytics");
    await expect(visibleText(page, "Visits", { exact: true }).first()).toBeVisible();
    await expect(page.getByRole("region", { name: "This period and the last" })).toContainText("Conversion (paid orders ÷ visits)");

    await field(page, "Reporting period").selectOption("90");
    await expect(page).toHaveURL(/\/admin\/analytics\?days=90/);
    await expect(page.getByRole("group", { name: /Daily revenue line chart, 90 days/ })).toBeVisible();
  });

  test("the administrator can rename their account; a wrong current password changes nothing", async ({ page }) => {
    await page.goto("/admin/settings");
    await field(page, "Name").fill("Store Owner");
    await page.getByRole("button", { name: "Save name" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Your name has been updated" })).toBeVisible();
    await expect(page.getByRole("button", { name: /^Account menu for Store Owner/ })).toBeVisible();

    await field(page, "Current password").fill("definitely-not-the-password");
    await field(page, "New password").fill("another-long-password");
    await field(page, "Confirm new password").fill("another-long-password");
    await page.getByRole("button", { name: "Change password" }).click();
    await expect(field(page, "Current password")).toHaveAccessibleDescription("That is not your current password");

    // Put the name back for the tests that follow.
    await field(page, "Name").fill("Store Admin");
    await page.getByRole("button", { name: "Save name" }).click();
    await expect(page.getByRole("button", { name: /^Account menu for Store Admin/ })).toBeVisible();
    await expect(page.getByRole("region", { name: "Store configuration" })).toContainText("Simulated payments");
  });

  test("signing out is in the account menu", async ({ page }) => {
    await page.getByRole("button", { name: /^Account menu for/ }).click();
    await page.getByRole("button", { name: "Sign out" }).filter({ visible: true }).click();

    await expect(page).toHaveURL(/\/$/);
    await page.goto("/admin");
    await expect(page).toHaveURL(/\/sign-in\?next=(%2F|\/)admin/);
  });
});

test.describe("visit counting", () => {
  test("a browser session is counted once, however many pages it opens", async ({ page }) => {
    const visits: string[] = [];
    page.on("request", (request) => {
      if (request.url().endsWith("/api/visits")) visits.push(request.method());
    });

    // Wait for the first page to report the visit before moving on: a request sent in the
    // instant a page is left still reaches the server, but the test cannot always observe it.
    const counted = page.waitForRequest((request) => request.url().endsWith("/api/visits"));
    await page.goto("/");
    await counted;
    await page.goto("/shop");
    await page.goto("/products/luma-desk-lamp");
    await page.waitForLoadState("networkidle");

    expect(visits).toEqual(["POST"]);
  });
});
