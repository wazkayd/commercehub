import { expect, test, type Page } from "@playwright/test";
import { addShownProductToCart, expectNoAccessibilityViolations, field, fillCheckout, signIn, visibleText } from "./helpers";

/** The page must never be wider than the screen: no sideways scrolling to read content. */
async function expectNoHorizontalScroll(page: Page): Promise<void> {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow, "horizontal overflow in pixels").toBeLessThanOrEqual(1);
}

test.describe("on a phone", () => {
  for (const url of ["/", "/shop", "/products/nova-wireless-headphones", "/cart", "/sign-in"]) {
    test(`${url} fits the screen`, async ({ page }) => {
      await page.goto(url);
      await page.waitForLoadState("networkidle");
      await expectNoHorizontalScroll(page);
    });
  }

  test("shop filters open from a button and apply", async ({ page }) => {
    await page.goto("/shop");
    const toggle = page.getByRole("button", { name: "Show filters" });
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await expect(field(page, "On sale")).toBeHidden();

    await toggle.click();
    await expect(page.getByRole("button", { name: "Hide filters" })).toHaveAttribute("aria-expanded", "true");
    await field(page, "On sale").check();
    await page.getByRole("button", { name: "Apply filters" }).click();

    await expect(page).toHaveURL(/sale=true/);
    await expect(page.getByRole("button", { name: /Show filters.*1 applied/ })).toBeVisible();
    await expectNoHorizontalScroll(page);
    await expectNoAccessibilityViolations(page);
  });

  test("a purchase can be completed on a phone", async ({ page }) => {
    await page.goto("/products/atlas-card-wallet");
    await addShownProductToCart(page);
    await page.goto("/checkout");
    await expectNoHorizontalScroll(page);

    await fillCheckout(page, { email: "phone.buyer@commercehub.test", name: "Phone Buyer" });
    await page.getByRole("button", { name: /^Pay/ }).click();
    await page.getByRole("button", { name: "Approve payment" }).click();

    await expect(page).toHaveURL(/\/orders\/CH-/);
    await expect(visibleText(page, "Paid", { exact: true }).first()).toBeVisible();
    await expectNoHorizontalScroll(page);
  });

  test("merchant tables become readable stacked rows instead of scrolling sideways", async ({ page }) => {
    await signIn(page, "admin", "/admin/orders");
    await expect(page.getByRole("heading", { level: 1, name: "Orders" })).toBeVisible();
    await expectNoHorizontalScroll(page);

    await page.goto("/admin/inventory");
    await expect(page.getByRole("heading", { level: 1, name: "Inventory" })).toBeVisible();
    await expectNoHorizontalScroll(page);
  });
});
