import { expect, test } from "@playwright/test";
import { addShownProductToCart, credentials, field, signIn, visibleText } from "./helpers";

test.describe("customer accounts", () => {
  test("a new customer can register, and the cart they built as a guest comes with them", async ({ page }) => {
    await page.goto("/products/atlas-card-wallet");
    await addShownProductToCart(page);

    await page.goto("/register");
    await field(page, "Full name").fill("New Shopper");
    await field(page, "Email address").fill(`new.shopper.${Date.now()}@commercehub.test`);
    await field(page, "Password").fill("a-long-enough-test-password");
    await page.getByRole("button", { name: "Create account" }).click();

    await expect(page).toHaveURL(/\/account$/);
    await expect(visibleText(page, "New Shopper")).toBeVisible();
    await expect(page.getByRole("heading", { name: "No orders yet" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Cart, 1 item" })).toBeVisible();
  });

  test("registration rejects a weak password and a duplicate email with field-level messages", async ({ page }) => {
    await page.goto("/register");
    await field(page, "Full name").fill("Ada Again");
    await field(page, "Email address").fill(credentials.customer.email);
    await field(page, "Password").fill("short");
    await page.getByRole("button", { name: "Create account" }).click();
    await expect(field(page, "Password")).toHaveAccessibleDescription(/at least 10 characters/i);

    await field(page, "Password").fill("a-long-enough-test-password");
    await page.getByRole("button", { name: "Create account" }).click();
    await expect(field(page, "Email address")).toHaveAccessibleDescription(/already exists/);
  });

  test("a wrong password is refused without saying whether the account exists", async ({ page }) => {
    await page.goto("/sign-in");
    await field(page, "Email address").fill(credentials.customer.email);
    await field(page, "Password").fill("definitely-the-wrong-password");
    await page.getByRole("button", { name: "Sign in" }).click();

    await expect(page.getByRole("main").getByRole("alert")).toHaveText(/Incorrect email or password/);
    await expect(page).toHaveURL(/\/sign-in/);
  });

  test("a customer sees their own orders with a progress timeline", async ({ page }) => {
    await signIn(page, "customer");
    await expect(page).toHaveURL(/\/account$/);

    const orders = page.getByRole("region", { name: "Your orders" }).getByRole("listitem");
    await expect(orders.first()).toBeVisible();
    expect(await orders.count()).toBeGreaterThanOrEqual(3);

    await orders.filter({ hasText: "Delivered" }).first().getByRole("link").click();
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Order CH-");
    const timeline = page.getByRole("region", { name: "Order progress" });
    for (const step of ["Awaiting payment", "Paid", "Processing", "Shipped", "Delivered"]) {
      await expect(timeline).toContainText(step);
    }
    await expect(visibleText(page, /Tracking number/)).toBeVisible();
    // Internal notes and staff names never reach the customer.
    await expect(visibleText(page, "Store Admin")).toHaveCount(0);
  });

  test("a customer can save a product, find it on their wishlist, and remove it", async ({ page }) => {
    await signIn(page, "customer", "/products/halo-floor-lamp");
    const save = page.getByRole("button", { name: "Save Halo Floor Lamp to your wishlist" });
    await expect(save).toHaveAttribute("aria-pressed", "false");
    await save.click();
    await expect(save).toHaveAttribute("aria-pressed", "true");

    await page.getByRole("link", { name: "Wishlist" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Your wishlist" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Halo Floor Lamp" })).toBeVisible();

    await page.getByRole("button", { name: "Remove Halo Floor Lamp from your wishlist" }).click();
    await expect(page.getByRole("heading", { name: "Nothing saved yet" })).toBeVisible();
  });

  test("the wishlist asks a visitor to sign in and returns them to the product", async ({ page }) => {
    await page.goto("/products/halo-floor-lamp");
    await page.getByRole("button", { name: "Save Halo Floor Lamp to your wishlist" }).click();

    await expect(page).toHaveURL(/\/sign-in\?next=%2Fproducts%2Fhalo-floor-lamp/);
  });

  test("only a customer who received a product can review it", async ({ page }) => {
    await signIn(page, "customer");

    // Ada has never bought the kettle.
    await page.goto("/products/brew-pour-over-kettle");
    await expect(visibleText(page, "Reviews are written by customers who have received this product.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Post review" })).toHaveCount(0);

    // She received the backpack (ordered a week ago) and has not reviewed it yet.
    await page.goto("/products/voyager-backpack");
    const reviews = page.getByRole("region", { name: "Customer reviews" });
    await reviews.getByRole("radio", { name: "4 stars: very good" }).check();
    await reviews.getByLabel("Your review").fill("Roomy and comfortable. <b>Not bold</b>.");
    await reviews.getByRole("button", { name: "Post review" }).click();

    await expect(reviews.getByText("Thank you. Your review was posted.")).toBeVisible();
    // Shown under her public name, and as text rather than markup.
    const posted = reviews.getByRole("listitem").filter({ hasText: "Roomy and comfortable" });
    await expect(posted).toContainText("Ada O.");
    await expect(posted).toContainText("<b>Not bold</b>");
    await expect(reviews.getByRole("button", { name: "Update review" })).toBeVisible();
  });

  test("a customer cannot open the merchant workspace", async ({ page }) => {
    await signIn(page, "customer");
    await page.goto("/admin");
    await expect(page.getByRole("heading", { level: 1, name: "You do not have access to the merchant workspace" })).toBeVisible();

    await page.goto("/admin/orders");
    await expect(page.getByRole("heading", { level: 1, name: "You do not have access to the merchant workspace" })).toBeVisible();
    await expect(page.getByRole("table")).toHaveCount(0);

    // The API refuses too; the screen is not the only thing in the way.
    const response = await page.request.get("/api/admin/orders");
    expect(response.status()).toBe(403);
  });

  test("a visitor who is not signed in is sent to sign in, then back to where they were going", async ({ page }) => {
    await page.goto("/admin/orders");
    await expect(page).toHaveURL(/\/sign-in\?next=/);

    const response = await page.request.get("/api/admin/orders");
    expect(response.status()).toBe(401);
  });

  test("signing out ends the session", async ({ page }) => {
    await signIn(page, "customer");
    await page.getByRole("button", { name: "Sign out" }).click();
    await expect(page).toHaveURL(/\/$/);

    await page.goto("/account");
    await expect(page).toHaveURL(/\/sign-in\?next=/);
  });
});
