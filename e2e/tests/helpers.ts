import AxeBuilder from "@axe-core/playwright";
import { expect, type Locator, type Page } from "@playwright/test";
import { credentials } from "../env";

export { credentials };

/**
 * A form control found by its exact label, among visible elements only.
 * Next.js keeps the page you just left in the document, hidden, so that going back is
 * instant. A plain label lookup can therefore match a control on that hidden page.
 */
export function field(page: Page, label: string): Locator {
  return page.getByLabel(label, { exact: true }).filter({ visible: true });
}

/** Text on the page the visitor is actually looking at, ignoring the hidden previous page. */
export function visibleText(page: Page, text: string | RegExp, options?: { exact?: boolean }): Locator {
  return page.getByText(text, options).filter({ visible: true });
}

export async function signIn(page: Page, who: keyof typeof credentials, next?: string): Promise<void> {
  await page.goto(next ? `/sign-in?next=${encodeURIComponent(next)}` : "/sign-in");
  await field(page, "Email address").fill(credentials[who].email);
  await field(page, "Password").fill(credentials[who].password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL((url) => !url.pathname.startsWith("/sign-in"));
}

/** Adds the product currently shown to the cart and waits for the server's confirmation. */
export async function addShownProductToCart(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Add to cart" }).click();
  await expect(page.getByRole("status").filter({ hasText: "to your cart" })).toBeVisible();
}

export async function fillCheckout(page: Page, details: { email?: string; name?: string } = {}): Promise<void> {
  if (details.email) await field(page, "Email address").fill(details.email);
  await field(page, "Phone number").fill("+234 800 000 0155");
  if (details.name) await field(page, "Full name").fill(details.name);
  await field(page, "Street address").fill("5 Test Avenue");
  await field(page, "City").fill("Lagos");
  await field(page, "State").selectOption("Lagos");
}

/**
 * Fails if the page has accessibility violations that automated checks can find, against
 * WCAG 2.1 A and AA. Automated checks catch only part of what matters; they complement,
 * not replace, testing with a keyboard and a screen reader.
 */
export async function expectNoAccessibilityViolations(page: Page): Promise<void> {
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    // Next.js's own development/route announcer element is outside the app's control.
    .exclude("next-route-announcer")
    .analyze();

  const summary = results.violations.map((violation) => ({
    rule: violation.id,
    impact: violation.impact,
    help: violation.help,
    where: violation.nodes.slice(0, 3).map((node) => node.target.join(" ")),
  }));
  expect(summary, "accessibility violations").toEqual([]);
}
