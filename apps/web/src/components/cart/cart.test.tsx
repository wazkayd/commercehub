import type { Cart, CartLine, StorefrontVariant } from "@commercehub/contracts";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AddToCart } from "./AddToCart";
import { CartLink } from "./CartLink";
import { CartProvider } from "./CartProvider";
import { CartView } from "./CartView";

const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));

const VARIANT_ID = "0193a5b0-7c1e-7000-8000-00000000000a";
const LINE_ID = "0193a5b0-7c1e-7000-8000-00000000000b";

function line(overrides: Partial<CartLine> = {}): CartLine {
  return {
    id: LINE_ID,
    variantId: VARIANT_ID,
    productName: "Nova Wireless Headphones",
    productSlug: "nova-wireless-headphones",
    optionName: "Colour",
    optionValue: "Black",
    sku: "NOVA-BLK",
    image: null,
    unitPriceMinor: 8_900_000,
    compareAtPriceMinor: null,
    quantity: 2,
    availableQuantity: 10,
    lineTotalMinor: 17_800_000,
    status: "ok",
    priceChangedFromMinor: null,
    ...overrides,
  };
}

function cart(items: CartLine[] = [], overrides: Partial<Cart> = {}): Cart {
  return {
    items,
    itemCount: items.reduce((sum, item) => sum + item.quantity, 0),
    subtotalMinor: items.reduce((sum, item) => sum + item.lineTotalMinor, 0),
    currency: "NGN",
    needsReview: items.some((item) => item.status !== "ok" || item.priceChangedFromMinor !== null),
    ...overrides,
  };
}

const variant: StorefrontVariant = {
  id: VARIANT_ID,
  sku: "NOVA-BLK",
  optionValue: "Black",
  priceMinor: 8_900_000,
  compareAtPriceMinor: null,
  currency: "NGN",
  availability: "in_stock",
  maxQuantity: 10,
};

const fetchMock = vi.fn<typeof fetch>();

function respondWith(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

function lastRequest() {
  const [url, init] = fetchMock.mock.calls.at(-1)!;
  return { url, method: init?.method, body: init?.body ? (JSON.parse(String(init.body)) as unknown) : undefined };
}

beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

describe("CartProvider", () => {
  it("loads the cart from the server and shows its count in the header link", async () => {
    fetchMock.mockResolvedValue(respondWith({ cart: cart([line({ quantity: 3 })]) }));

    render(
      <CartProvider>
        <CartLink />
      </CartProvider>,
    );

    expect(await screen.findByRole("link", { name: "Cart, 3 items" })).toBeInTheDocument();
    expect(fetchMock.mock.calls[0]![0]).toBe("/api/cart");
  });
});

describe("AddToCart", () => {
  function renderAdd(initial: Cart = cart(), currentVariant: StorefrontVariant = variant) {
    return render(
      <CartProvider initialCart={initial}>
        <CartLink />
        <AddToCart variant={currentVariant} itemLabel="Nova Wireless Headphones, Black" />
      </CartProvider>,
    );
  }

  it("sends only the variant and quantity, then confirms and updates the header count", async () => {
    fetchMock.mockResolvedValue(respondWith({ cart: cart([line({ quantity: 3, lineTotalMinor: 26_700_000 })]) }, 201));
    renderAdd();
    const user = userEvent.setup();

    await user.click(screen.getByRole("button", { name: "Increase quantity" }));
    await user.click(screen.getByRole("button", { name: "Increase quantity" }));
    await user.click(screen.getByRole("button", { name: "Add to cart" }));

    expect(await screen.findByRole("status")).toHaveTextContent("Added 3 × Nova Wireless Headphones, Black to your cart.");
    expect(lastRequest()).toEqual({ url: "/api/cart/items", method: "POST", body: { variantId: VARIANT_ID, quantity: 3 } });
    expect(screen.getByRole("link", { name: "Cart, 3 items" })).toBeInTheDocument();
  });

  it("Buy now adds the item and goes straight to checkout", async () => {
    fetchMock.mockResolvedValue(respondWith({ cart: cart([line({ quantity: 1, lineTotalMinor: 8_900_000 })]) }, 201));
    renderAdd();

    await userEvent.setup().click(screen.getByRole("button", { name: "Buy now" }));

    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/checkout"));
    expect(lastRequest()).toEqual({ url: "/api/cart/items", method: "POST", body: { variantId: VARIANT_ID, quantity: 1 } });
  });

  it("Buy now stays on the page and explains when the item cannot be added", async () => {
    fetchMock.mockResolvedValue(respondWith({ error: { code: "CONFLICT", message: "This item is out of stock" } }, 409));
    renderAdd();

    await userEvent.setup().click(screen.getByRole("button", { name: "Buy now" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("This item is out of stock");
    expect(router.push).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Buy now" })).toBeEnabled();
  });

  it("shows the server's reason when the add is refused", async () => {
    fetchMock.mockResolvedValue(respondWith({ error: { code: "CONFLICT", message: "Only 3 available" } }, 409));
    renderAdd();

    await userEvent.setup().click(screen.getByRole("button", { name: "Add to cart" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Only 3 available");
    expect(screen.getByRole("button", { name: "Add to cart" })).toBeEnabled();
  });

  it("limits the stepper to what can still be added on top of the cart's quantity", async () => {
    renderAdd(cart([line({ quantity: 8 })]));
    const user = userEvent.setup();

    await user.click(screen.getByRole("button", { name: "Increase quantity" }));

    expect(screen.getByRole("button", { name: "Increase quantity" })).toBeDisabled(); // 8 in cart + 2 = limit
  });

  it("replaces the controls with a note once the cart holds the maximum", () => {
    renderAdd(cart([line({ quantity: 10 })]));

    expect(screen.queryByRole("button", { name: "Add to cart" })).not.toBeInTheDocument();
    expect(screen.getByText(/most you can order/)).toBeInTheDocument();
  });

  it("offers no way to add an out-of-stock version", () => {
    renderAdd(cart(), { ...variant, availability: "out_of_stock", maxQuantity: 0 });

    expect(screen.getByRole("button", { name: "Out of stock" })).toBeDisabled();
    expect(screen.queryByRole("button", { name: "Add to cart" })).not.toBeInTheDocument();
  });
});

describe("CartView", () => {
  function renderCart(initial: Cart) {
    return render(
      <CartProvider initialCart={initial}>
        <CartView />
      </CartProvider>,
    );
  }

  it("shows an empty state with a way back to the shop", () => {
    renderCart(cart());

    expect(screen.getByRole("heading", { name: "Your cart is empty" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Browse products" })).toHaveAttribute("href", "/shop");
  });

  it("lists each line with its option, unit price, line total and the subtotal", () => {
    renderCart(cart([line()]));

    const item = screen.getByRole("listitem");
    expect(within(item).getByRole("link", { name: "Nova Wireless Headphones" })).toHaveAttribute("href", "/products/nova-wireless-headphones");
    expect(item).toHaveTextContent("Colour: Black");
    expect(item).toHaveTextContent("₦89,000.00 each");
    expect(item).toHaveTextContent("Line total: ₦178,000.00");
    expect(screen.getByText("Subtotal (2 items)")).toBeInTheDocument();
  });

  it("changes a quantity through the server and shows the totals it returns", async () => {
    fetchMock.mockResolvedValue(respondWith({ cart: cart([line({ quantity: 3, lineTotalMinor: 26_700_000 })]) }));
    renderCart(cart([line()]));

    await userEvent.setup().click(screen.getByRole("button", { name: "Increase quantity" }));

    await waitFor(() => expect(screen.getByText("Subtotal (3 items)")).toBeInTheDocument());
    expect(lastRequest()).toEqual({ url: `/api/cart/items/${LINE_ID}`, method: "PATCH", body: { quantity: 3 } });
    expect(screen.getByRole("listitem")).toHaveTextContent("Line total: ₦267,000.00");
  });

  it("removes a line", async () => {
    fetchMock.mockResolvedValue(respondWith({ cart: cart() }));
    renderCart(cart([line()]));

    await userEvent.setup().click(screen.getByRole("button", { name: "Remove Nova Wireless Headphones, Black from your cart" }));

    expect(await screen.findByRole("heading", { name: "Your cart is empty" })).toBeInTheDocument();
    expect(lastRequest()).toMatchObject({ url: `/api/cart/items/${LINE_ID}`, method: "DELETE" });
  });

  it("explains a refused change and reloads the real cart", async () => {
    fetchMock
      .mockResolvedValueOnce(respondWith({ error: { code: "CONFLICT", message: "Only 2 available" } }, 409))
      .mockResolvedValueOnce(respondWith({ cart: cart([line()]) }));
    renderCart(cart([line()]));

    await userEvent.setup().click(screen.getByRole("button", { name: "Increase quantity" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Only 2 available");
    expect(fetchMock.mock.calls.at(-1)![0]).toBe("/api/cart");
  });

  it.each([
    [{ status: "insufficient_stock" as const, quantity: 5, availableQuantity: 2 }, "Only 2 available. You asked for 5."],
    [{ status: "out_of_stock" as const, availableQuantity: 0, lineTotalMinor: 0 }, "This item is out of stock."],
    [{ status: "unavailable" as const, availableQuantity: 0, lineTotalMinor: 0 }, "This item is no longer sold."],
    [{ priceChangedFromMinor: 7_900_000 }, "The price changed from ₦79,000.00 to ₦89,000.00."],
  ])("explains a line that needs attention: %j", (overrides, message) => {
    renderCart(cart([line(overrides)]));

    expect(screen.getByRole("listitem")).toHaveTextContent(message);
    expect(screen.getByRole("status")).toHaveTextContent("Some items have changed");
  });

  it("hides the quantity control for a line that cannot be bought, but keeps Remove", () => {
    renderCart(cart([line({ status: "out_of_stock", availableQuantity: 0, lineTotalMinor: 0 })]));

    expect(screen.queryByRole("button", { name: "Increase quantity" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Remove/ })).toBeInTheDocument();
  });

  it("updates the cart to match the catalogue when asked", async () => {
    fetchMock.mockResolvedValue(respondWith({ cart: cart([line({ quantity: 2 })]) }));
    renderCart(cart([line({ status: "insufficient_stock", quantity: 5, availableQuantity: 2 })]));

    await userEvent.setup().click(screen.getByRole("button", { name: "Update cart" }));

    await waitFor(() => expect(screen.queryByText(/Some items have changed/)).not.toBeInTheDocument());
    expect(lastRequest()).toMatchObject({ url: "/api/cart/accept-changes", method: "POST" });
  });
});
