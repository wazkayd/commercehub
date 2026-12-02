import { expect, test } from "@playwright/test";
import { field, visibleText } from "./helpers";

test.describe("browsing the store", () => {
  test("the home page leads into the catalogue", async ({ page }) => {
    await page.goto("/");

    await expect(page.getByRole("heading", { level: 1, name: "Everyday Essentials, Elevated" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "New Arrivals" })).toBeVisible();
    // The best seller leads the featured products.
    await expect(page.getByRole("link", { name: "Stone Mug Set" }).first()).toBeVisible();
    // A draft product never reaches the storefront.
    await expect(visibleText(page, "Ember Scented Candle")).toHaveCount(0);

    await page.getByRole("link", { name: "Shop Collection" }).click();
    await expect(page).toHaveURL(/\/shop$/);
    await expect(page.getByRole("heading", { level: 1, name: "Shop all products" })).toBeVisible();
  });

  test("search finds products and keeps the query in the address bar", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("searchbox", { name: "Search products" }).fill("lamp");
    await page.getByRole("button", { name: "Search" }).click();

    await expect(page).toHaveURL(/\/shop\?q=lamp/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Results for “lamp”");
    await expect(page.getByRole("status")).toHaveText("3 products");
    await expect(page.getByRole("link", { name: "Luma Desk Lamp" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Halo Floor Lamp" })).toBeVisible();
  });

  test("filters narrow the list, show as removable chips, and survive a reload", async ({ page }) => {
    await page.goto("/shop");
    await page.getByRole("navigation", { name: "Categories" }).getByRole("link", { name: /Audio/ }).click();
    await expect(page.getByRole("status")).toHaveText("3 products");

    await field(page, "On sale").check();
    await page.getByRole("button", { name: "Apply filters" }).click();

    await expect(page).toHaveURL(/category=audio/);
    await expect(page).toHaveURL(/sale=true/);
    await expect(page.getByRole("status")).toHaveText("2 products");
    const chips = page.getByRole("list", { name: "Active filters" });
    await expect(chips.getByRole("link", { name: /Audio/ })).toBeVisible();

    await page.reload();
    await expect(page.getByRole("status")).toHaveText("2 products");
    await expect(field(page, "On sale")).toBeChecked();

    await chips.getByRole("link", { name: /On sale/ }).click();
    await expect(page.getByRole("status")).toHaveText("3 products");
  });

  test("sorting by price puts the cheapest product first", async ({ page }) => {
    await page.goto("/shop");
    await field(page, "Sort by").selectOption("price_asc");

    await expect(page).toHaveURL(/sort=price_asc/);
    const first = page.getByRole("article").first();
    await expect(first.getByRole("heading")).toHaveText("Everyday Mug Pair");
  });

  test("a search with no matches explains itself and offers a way out", async ({ page }) => {
    await page.goto("/shop?q=zzzznotaproduct");

    await expect(page.getByRole("heading", { name: "No products match" })).toBeVisible();
    await page.getByRole("link", { name: "Clear all filters" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Shop all products" })).toBeVisible();
  });

  test("the product page shows price, options, availability and real reviews", async ({ page }) => {
    await page.goto("/products/nova-wireless-headphones");

    await expect(page.getByRole("heading", { level: 1, name: "Nova Wireless Headphones" })).toBeVisible();
    await expect(page.getByRole("navigation", { name: "Breadcrumb" })).toContainText("Electronics");
    await expect(page.getByRole("radio", { name: "Midnight Black" })).toBeChecked();
    await expect(visibleText(page, "SKU: NOVA-BLK")).toBeVisible();
    await expect(visibleText(page, "₦89,000.00").first()).toBeVisible();

    // Choosing the other colour changes the version and the photograph.
    await expect(page.getByRole("img", { name: "Black over-ear wireless headphones on a white surface" })).toBeVisible();
    await page.getByRole("radio", { name: "Pearl White" }).check();
    await expect(visibleText(page, "SKU: NOVA-WHT")).toBeVisible();
    await expect(page.getByRole("img", { name: "White wireless headphones on a white background" })).toBeVisible();

    await expect(page.getByRole("heading", { name: "Key Features" })).toBeVisible();
    await expect(page.getByRole("region", { name: /Delivery & Returns/ })).toContainText("Free over ₦100,000");

    const reviews = page.getByRole("region", { name: "Customer reviews" });
    await expect(reviews).toContainText("4.5");
    await expect(reviews).toContainText("Ada O.");
    await expect(reviews).not.toContainText("@");
  });

  test("an out-of-stock product cannot be added to the cart", async ({ page }) => {
    await page.goto("/products/transit-canvas-tote");

    await expect(visibleText(page, "Out of stock", { exact: true }).first()).toBeVisible();
    await expect(page.getByRole("button", { name: "Out of stock" })).toBeDisabled();
    await expect(page.getByRole("button", { name: "Add to cart" })).toHaveCount(0);
  });

  test("an unknown product shows the not-found page", async ({ page }) => {
    await page.goto("/products/this-does-not-exist");

    await expect(page.getByRole("heading", { name: "We could not find that page" })).toBeVisible();
  });
});
