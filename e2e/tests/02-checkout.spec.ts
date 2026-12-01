import { expect, test } from "@playwright/test";
import { addShownProductToCart, field, fillCheckout, visibleText } from "./helpers";

test.describe("buying as a guest", () => {
  test("a guest can buy a product from product page to paid order", async ({ page }) => {
    // Product page: choose a version and a quantity.
    await page.goto("/products/stone-mug-set");
    await page.getByRole("radio", { name: "Moss" }).check();
    await page.getByRole("button", { name: "Increase quantity" }).click();
    await addShownProductToCart(page);
    await expect(page.getByRole("link", { name: "Cart, 2 items" })).toBeVisible();

    // Cart: totals come from the server.
    await page.getByRole("link", { name: "Cart, 2 items" }).click();
    const line = page.getByRole("list", { name: "Items in your cart" }).getByRole("listitem");
    await expect(line).toContainText("Glaze: Moss");
    await expect(line).toContainText("Line total: ₦37,000.00");
    await page.getByRole("link", { name: "Proceed to checkout" }).click();

    // Checkout: validation first, then a valid submission.
    await expect(page.getByRole("heading", { level: 1, name: "Checkout" })).toBeVisible();
    await page.getByRole("button", { name: /^Pay/ }).click();
    await expect(page.getByRole("main").getByRole("alert")).toContainText("Check the highlighted fields");
    await expect(field(page, "Email address")).toHaveAccessibleDescription(/Enter a valid email address/);

    await fillCheckout(page, { email: "guest.buyer@commercehub.test", name: "Guest Buyer" });
    // ₦37,000 of mugs plus ₦2,500 standard delivery.
    await expect(page.getByRole("button", { name: "Pay ₦39,500.00" })).toBeVisible();
    await page.getByRole("radio", { name: /Express delivery/ }).check();
    await page.getByRole("button", { name: "Pay ₦42,000.00" }).click();

    // Payment page (the stand-in provider), then back to the store.
    await expect(page).toHaveURL(/\/checkout\/simulated-payment\?reference=chp_/);
    await expect(page.getByRole("heading", { level: 1, name: "Pay ₦42,000.00" })).toBeVisible();
    await page.getByRole("button", { name: "Approve payment" }).click();

    // Confirmation: the order is paid and the cart is empty.
    await expect(page).toHaveURL(/\/orders\/CH-[A-Z0-9]{8}/);
    await expect(page.getByRole("status").filter({ hasText: "order is confirmed" })).toBeVisible();
    await expect(visibleText(page, "Paid", { exact: true }).first()).toBeVisible();
    await expect(visibleText(page, "₦42,000.00").last()).toBeVisible();
    await expect(visibleText(page, "Express delivery").first()).toBeVisible();
    await expect(page.getByRole("link", { name: "Cart, 0 items" })).toBeVisible();

    // The same browser can come back to the order; it is not public.
    const orderUrl = page.url().split("?")[0]!;
    await page.goto(orderUrl);
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Order CH-");
  });

  test("an order cannot be opened from a different browser", async ({ page, browser }) => {
    await page.goto("/products/atlas-card-wallet");
    await addShownProductToCart(page);
    await page.goto("/checkout");
    await fillCheckout(page, { email: "private.buyer@commercehub.test", name: "Private Buyer" });
    await page.getByRole("button", { name: /^Pay/ }).click();
    await page.getByRole("button", { name: "Approve payment" }).click();
    await expect(page).toHaveURL(/\/orders\/CH-/);
    const orderUrl = page.url().split("?")[0]!;

    const stranger = await browser.newContext();
    const other = await stranger.newPage();
    await other.goto(orderUrl);

    await expect(other.getByRole("heading", { name: "We could not find that order" })).toBeVisible();
    await expect(other.getByText("5 Test Avenue")).toHaveCount(0);
    await stranger.close();
  });

  test("a declined payment charges nothing and leaves the cart ready to retry", async ({ page }) => {
    await page.goto("/products/pulse-wireless-earbuds");
    await addShownProductToCart(page);
    await page.goto("/checkout");
    await fillCheckout(page, { email: "declined.buyer@commercehub.test", name: "Declined Buyer" });
    await page.getByRole("button", { name: /^Pay/ }).click();
    await page.getByRole("button", { name: "Decline payment" }).click();

    await expect(page.getByRole("heading", { level: 1, name: "Your payment was not completed" })).toBeVisible();
    await expect(visibleText(page, "You have not been charged")).toBeVisible();

    await page.getByRole("link", { name: "Return to your cart" }).click();
    await expect(page.getByRole("list", { name: "Items in your cart" }).getByRole("listitem")).toContainText("Pulse Wireless Earbuds");
    await expect(page.getByRole("link", { name: "Proceed to checkout" })).toBeVisible();
  });

  test("returning from the payment page without paying is not treated as payment", async ({ page }) => {
    await page.goto("/products/atlas-card-wallet");
    await addShownProductToCart(page);
    await page.goto("/checkout");
    await fillCheckout(page, { email: "unpaid.buyer@commercehub.test", name: "Unpaid Buyer" });
    await page.getByRole("button", { name: /^Pay/ }).click();
    await expect(page).toHaveURL(/simulated-payment\?reference=/);
    const reference = new URL(page.url()).searchParams.get("reference")!;

    // Skip the payment page and go straight to where the provider would send a paying customer.
    await page.goto(`/checkout/complete?reference=${reference}`);

    await expect(page.getByRole("heading", { level: 1, name: "Your payment is still being confirmed" })).toBeVisible({ timeout: 30_000 });
    await expect(visibleText(page, "order is confirmed")).toHaveCount(0);
  });

  test("Buy now goes straight to checkout with the item", async ({ page }) => {
    await page.goto("/products/halo-floor-lamp");
    await page.getByRole("button", { name: "Buy now" }).click();

    await expect(page).toHaveURL(/\/checkout$/);
    await expect(page.getByRole("region", { name: /Review and pay/ })).toContainText("Halo Floor Lamp");
  });

  test("the cart cannot hold more of an item than is in stock", async ({ page }) => {
    // The kettle has three in stock.
    await page.goto("/products/brew-pour-over-kettle");
    await expect(visibleText(page, "Low stock")).toBeVisible();
    await page.getByRole("button", { name: "Increase quantity" }).click();
    await page.getByRole("button", { name: "Increase quantity" }).click();

    await expect(page.getByRole("button", { name: "Increase quantity" })).toBeDisabled();
  });
});
