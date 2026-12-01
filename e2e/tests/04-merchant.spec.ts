import { expect, test } from "@playwright/test";
import { field, signIn, visibleText } from "./helpers";

test.describe("merchant workspace", () => {
  test.beforeEach(async ({ page }) => {
    await signIn(page, "admin", "/admin");
    await expect(page.getByRole("heading", { level: 1, name: "Dashboard" })).toBeVisible();
  });

  test("the dashboard reports real sales and the work waiting", async ({ page }) => {
    await expect(field(page, "Reporting period")).toHaveValue("30");
    await expect(visibleText(page, "Revenue", { exact: true }).first()).toBeVisible();
    // Conversion is a real figure: paid orders divided by counted visits.
    await expect(visibleText(page, /\d+ paid of \d+ visits/)).toBeVisible();
    await expect(page.getByRole("list", { name: "Chart legend" })).toContainText("Previous period");
    await expect(page.getByRole("group", { name: /Daily revenue line chart, 30 days/ })).toBeVisible();

    const attention = page.getByRole("region", { name: "Needs your attention" });
    await expect(attention.getByRole("link", { name: /to process/ })).toBeVisible();
    await expect(attention.getByRole("link", { name: /refund to issue/ })).toBeVisible();
    await expect(page.getByRole("region", { name: "Low Stock" })).toContainText("Brew Pour-Over Kettle");

    // The chart's figures are also available as a table.
    await visibleText(page, "View as a table").click();
    await expect(page.getByRole("table", { name: "Daily revenue and paid orders" }).getByRole("row")).toHaveCount(31);

    await field(page, "Reporting period").selectOption("7");
    await expect(page).toHaveURL(/days=7/);
    await expect(page.getByRole("group", { name: /Daily revenue line chart, 7 days/ })).toBeVisible();
  });

  test("an order moves from paid to processing to shipped, and the customer can see it", async ({ page }) => {
    await page.getByRole("navigation", { name: "Merchant workspace" }).getByRole("link", { name: "Orders" }).click();
    await field(page, "Status").selectOption("PAID");
    await page.getByRole("button", { name: "Apply" }).click();
    await expect(page).toHaveURL(/status=PAID/);

    await page.getByRole("table").getByRole("link").first().click();
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Order CH-");
    const reference = (await page.getByRole("heading", { level: 1 }).innerText()).replace("Order ", "").trim();

    // Only the valid next steps are offered.
    await expect(page.getByRole("button", { name: "Mark as shipped" })).toHaveCount(0);
    await page.getByRole("button", { name: "Start processing" }).click();
    await page.getByRole("button", { name: "Confirm" }).click();
    await expect(visibleText(page, "Order is now processing.")).toBeVisible();

    await page.getByRole("button", { name: "Mark as shipped" }).click();
    await field(page, "Tracking number").fill("E2E-TRACK-001");
    await field(page, "Internal note").fill("Packed by the end-to-end test");
    await page.getByRole("button", { name: "Confirm" }).click();
    await expect(visibleText(page, "Order is now shipped.")).toBeVisible();

    const history = page.getByRole("region", { name: "History" });
    await expect(history).toContainText("Processing");
    await expect(history).toContainText("Shipped");
    await expect(history).toContainText("Packed by the end-to-end test");
    await expect(page.getByRole("button", { name: "Cancel order" })).toHaveCount(0); // too late to cancel once shipped
    await expect(visibleText(page, "E2E-TRACK-001")).toBeVisible();

    // It no longer appears among orders waiting to be processed.
    await page.goto("/admin/orders?status=PAID");
    await expect(page.getByRole("link", { name: reference })).toHaveCount(0);
  });

  test("cancelling a paid order needs a reason and records the refund owed", async ({ page }) => {
    await page.goto("/admin/orders?status=PAID");
    await page.getByRole("table").getByRole("link").first().click();

    await page.getByRole("button", { name: "Cancel order" }).click();
    await expect(visibleText(page, /needing a refund/)).toBeVisible();
    await page.getByRole("button", { name: "Cancel this order" }).click();
    await expect(field(page, "Reason for cancelling")).toHaveAccessibleDescription(/Give a reason for cancelling/);

    await field(page, "Reason for cancelling").fill("Customer asked to cancel (end-to-end test)");
    await page.getByRole("button", { name: "Cancel this order" }).click();

    await expect(page.getByRole("main").getByRole("alert").filter({ hasText: "A refund of" })).toBeVisible();
    await expect(visibleText(page, "Refund due")).toBeVisible();
    await expect(visibleText(page, "No further action is available for this order.")).toBeVisible();
  });

  test("stock can be adjusted, and the change is recorded in the item's history", async ({ page }) => {
    await page.getByRole("navigation", { name: "Merchant workspace" }).getByRole("link", { name: "Inventory" }).click();
    await field(page, "Search").fill("TRANSIT");
    await page.getByRole("button", { name: "Apply" }).click();

    const row = page.getByRole("row").filter({ hasText: "TRANSIT-01" });
    await expect(row).toContainText("Low");
    await row.getByRole("button", { name: /Adjust stock for Transit Canvas Tote/ }).click();

    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Units received").fill("12");
    await dialog.getByLabel("Note").fill("Restocked by the end-to-end test");
    await dialog.getByRole("button", { name: "Save adjustment" }).click();

    await expect(visibleText(page, "Transit Canvas Tote now has 12 in stock.")).toBeVisible();
    await expect(row).not.toContainText("Low");

    await row.getByRole("link", { name: /Stock history for Transit Canvas Tote/ }).click();
    const latest = page.getByRole("table").getByRole("row").nth(1);
    await expect(latest).toContainText("Restock");
    await expect(latest).toContainText("+12");
    await expect(latest).toContainText("Restocked by the end-to-end test");

    // The storefront now sells it.
    await page.goto("/products/transit-canvas-tote");
    await expect(page.getByRole("button", { name: "Add to cart" })).toBeVisible();
  });

  test("removing more stock than exists is refused", async ({ page }) => {
    await page.goto("/admin/inventory?q=BREW-01");
    await page.getByRole("button", { name: /Adjust stock for Brew Pour-Over Kettle/ }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Reason").selectOption("DAMAGE");
    await dialog.getByLabel("Units to remove").fill("500");
    await dialog.getByRole("button", { name: "Save adjustment" }).click();

    await expect(dialog.getByLabel("Units to remove")).toHaveAccessibleDescription(/you cannot remove 500/);
    await expect(dialog).toBeVisible();
  });

  test("a new product can be created as a draft, then published to the storefront", async ({ page }) => {
    await page.goto("/admin/products/new");
    await field(page, "Name").fill("Orbit Desk Clock");
    await field(page, "Description").fill("A quiet, minimalist desk clock.");
    await field(page, "Category").selectOption({ label: "Home & Living" });
    await field(page, "SKU").fill("orbit-01");
    await field(page, "Price (₦)").fill("24,500");
    await field(page, "Opening stock").fill("8");
    await page.getByRole("button", { name: "Create product" }).click();

    await expect(visibleText(page, "Product created. You can now add images.")).toBeVisible();
    await expect(field(page, "Web address")).toHaveValue("orbit-desk-clock");
    await expect(field(page, "SKU")).toHaveValue("ORBIT-01");
    await expect(field(page, "In stock")).toHaveValue("8");

    // Still a draft: the public cannot see it.
    const draft = await page.request.get("/api/products/orbit-desk-clock");
    expect(draft.status()).toBe(404);

    await field(page, "Status").selectOption("ACTIVE");
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(visibleText(page, "Changes saved.")).toBeVisible();

    await page.goto("/products/orbit-desk-clock");
    await expect(page.getByRole("heading", { level: 1, name: "Orbit Desk Clock" })).toBeVisible();
    await expect(visibleText(page, "₦24,500.00")).toBeVisible();
  });

  test("the product form reports a SKU that is already in use on the right field", async ({ page }) => {
    await page.goto("/admin/products/new");
    await field(page, "Name").fill("Duplicate SKU Product");
    await field(page, "Category").selectOption({ label: "Home & Living" });
    await field(page, "SKU").fill("LUMA-01");
    await field(page, "Price (₦)").fill("1000");
    await page.getByRole("button", { name: "Create product" }).click();

    await expect(field(page, "SKU")).toHaveAccessibleDescription(/already used by another product/);
    await expect(page).toHaveURL(/\/admin\/products\/new$/);
  });

  test("a category that still has products cannot be deleted", async ({ page }) => {
    await page.goto("/admin/categories");
    await page.getByRole("button", { name: "Delete Audio" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Delete category" }).click();

    await expect(page.getByRole("dialog").getByRole("alert")).toContainText(/products in this category/);
    await page.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();
    await expect(page.getByRole("row").filter({ hasText: "Audio" })).toBeVisible();
  });
});
