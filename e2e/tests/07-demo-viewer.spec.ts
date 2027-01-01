import { expect, test } from "@playwright/test";
import { expectNoAccessibilityViolations, signIn, visibleText } from "./helpers";

test.describe("read-only merchant demo", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/sign-in");
    await page.getByRole("button", { name: "View the merchant demo" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Dashboard" })).toBeVisible();
  });

  test("one click opens the workspace, which says it is a read-only demo", async ({ page }) => {
    await expect(visibleText(page, "Read-only demo.")).toBeVisible();
    await expect(page.getByRole("button", { name: /^Account menu for Demo Viewer\s*, Read-only demo/ })).toBeVisible();
    await expectNoAccessibilityViolations(page);

    const sidebar = page.getByRole("navigation", { name: "Merchant workspace" });
    for (const section of ["Orders", "Products", "Inventory", "Customers", "Marketing", "Analytics", "Reports", "Settings"]) {
      await sidebar.getByRole("link", { name: new RegExp(`^${section}`) }).click();
      await expect(page.getByRole("heading", { level: 1, name: section })).toBeVisible();
    }
  });

  test("customers' personal details are hidden", async ({ page }) => {
    await page.goto("/admin/orders");
    // Search is by order number only for the demo, and the box says so.
    await expect(page.getByPlaceholder("Order number", { exact: true })).toBeVisible();
    const table = page.getByRole("table");
    await expect(table).toContainText("Ada O.");
    await expect(table).toContainText("a••••@commercehub.test");
    await expect(table).not.toContainText("ada@commercehub.test");
    await expect(table).not.toContainText("Ada Obi");

    await table.getByRole("link").first().click();
    await expect(visibleText(page, "Hidden in the demo").first()).toBeVisible();
    await expectNoAccessibilityViolations(page);

    await page.goto("/admin/customers");
    await expect(page.getByRole("table")).toContainText("Ada O.");
    await expect(page.getByRole("search")).toHaveCount(0);
    await expect(page.getByRole("table")).not.toContainText("ada@commercehub.test");
  });

  test("a change is refused with an explanation, and nothing changes", async ({ page }) => {
    await page.goto("/admin/marketing");
    const row = page.getByRole("row").filter({ hasText: "WELCOME10" });
    await expect(row).toContainText("Active");

    await page.getByRole("button", { name: "Pause WELCOME10" }).click();

    await expect(visibleText(page, /read-only merchant demo/)).toBeVisible();
    await page.reload();
    await expect(page.getByRole("row").filter({ hasText: "WELCOME10" })).toContainText("Active");
  });

  test("signing out ends the demo", async ({ page }) => {
    await page.getByRole("button", { name: /^Account menu for/ }).click();
    await page.getByRole("button", { name: "Sign out" }).filter({ visible: true }).click();
    await expect(page).toHaveURL(/\/$/);

    await page.goto("/admin");
    await expect(page).toHaveURL(/\/sign-in/);
  });
});

test("the shop's footer leads to the merchant demo", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("contentinfo").getByRole("link", { name: "View the merchant demo" }).click();

  await expect(page).toHaveURL(/\/sign-in#merchant-demo$/);
  await expect(page.getByRole("button", { name: "View the merchant demo" })).toBeInViewport();
});

test("the store's own administrator still has the full search boxes", async ({ page }) => {
  await signIn(page, "admin");
  await page.goto("/admin/orders");
  await expect(page.getByPlaceholder("Order number, email or name")).toBeVisible();
  await page.goto("/admin/customers");
  await expect(page.getByPlaceholder("Name or email")).toBeVisible();
});
