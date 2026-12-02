import { expect, test } from "@playwright/test";
import { addShownProductToCart, expectNoAccessibilityViolations, signIn } from "./helpers";

test.describe("accessibility (automated WCAG 2.1 A and AA checks)", () => {
  const publicPages: Array<[string, string, string]> = [
    ["home", "/", "Everyday Essentials, Elevated"],
    ["shop", "/shop", "Shop all products"],
    ["filtered shop", "/shop?category=audio&sale=true", "Audio"],
    ["empty search", "/shop?q=zzzznotaproduct", "Results for “zzzznotaproduct”"],
    ["product", "/products/nova-wireless-headphones", "Nova Wireless Headphones"],
    ["sign in", "/sign-in", "Sign in"],
    ["register", "/register", "Create your account"],
    ["empty cart", "/cart", "Your cart"],
  ];

  for (const [name, url, heading] of publicPages) {
    test(`${name} page`, async ({ page }) => {
      await page.goto(url);
      await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible();
      // Let streamed sections finish, so the scan covers the complete page.
      await page.waitForLoadState("networkidle");
      await expectNoAccessibilityViolations(page);
    });
  }

  test("cart with items, then checkout with validation errors showing", async ({ page }) => {
    await page.goto("/products/atlas-card-wallet");
    await addShownProductToCart(page);

    await page.goto("/cart");
    await expect(page.getByRole("link", { name: "Proceed to checkout" })).toBeVisible();
    await expectNoAccessibilityViolations(page);

    await page.goto("/checkout");
    await page.getByRole("button", { name: /^Pay/ }).click();
    await expect(page.getByRole("main").getByRole("alert")).toBeVisible();
    await expectNoAccessibilityViolations(page);
  });

  test("customer account and order pages", async ({ page }) => {
    await signIn(page, "customer");
    await expect(page.getByRole("region", { name: "Your orders" }).getByRole("listitem").first()).toBeVisible();
    await expectNoAccessibilityViolations(page);

    await page.getByRole("region", { name: "Your orders" }).getByRole("link").first().click();
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Order CH-");
    await expectNoAccessibilityViolations(page);
  });

  const adminPages: Array<[string, string, string | RegExp]> = [
    ["dashboard", "/admin", "Dashboard"],
    ["customers", "/admin/customers", "Customers"],
    ["marketing", "/admin/marketing", "Marketing"],
    ["analytics", "/admin/analytics", "Analytics"],
    ["reports", "/admin/reports", "Reports"],
    ["settings", "/admin/settings", "Settings"],
    ["orders", "/admin/orders", "Orders"],
    ["products", "/admin/products", "Products"],
    ["new product", "/admin/products/new", "Add product"],
    ["categories", "/admin/categories", "Categories"],
    ["inventory", "/admin/inventory", "Inventory"],
  ];

  for (const [name, url, heading] of adminPages) {
    test(`merchant ${name} page`, async ({ page }) => {
      await signIn(page, "admin", url);
      await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible();
      await page.waitForLoadState("networkidle");
      await expectNoAccessibilityViolations(page);
    });
  }

  test("merchant order detail with the status form open", async ({ page }) => {
    await signIn(page, "admin", "/admin/orders");
    await page.getByRole("table").getByRole("link").first().click();
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Order CH-");
    await expectNoAccessibilityViolations(page);
  });

  test("the main journey works with the keyboard alone", async ({ page }) => {
    await page.goto("/");

    // The first Tab stop is the skip link, which moves focus past the header.
    await page.keyboard.press("Tab");
    await expect(page.getByRole("link", { name: "Skip to main content" })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/#main$/);

    // A product version can be chosen and added to the cart without a mouse.
    await page.goto("/products/nova-wireless-headphones");
    await page.getByRole("radio", { name: "Midnight Black" }).focus();
    await page.keyboard.press("ArrowRight");
    await expect(page.getByRole("radio", { name: "Pearl White" })).toBeChecked();

    await page.getByRole("button", { name: "Add to cart" }).focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("status").filter({ hasText: "to your cart" })).toContainText("Pearl White");
  });
});
