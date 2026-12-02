import type { Cart, StorefrontProduct } from "@commercehub/contracts";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CartProvider } from "../cart/CartProvider";
import { ProductView } from "./ProductView";
import { WishlistProvider } from "./WishlistProvider";

const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));

const emptyCart: Cart = { items: [], itemCount: 0, subtotalMinor: 0, currency: "NGN", needsReview: false };

const product: StorefrontProduct = {
  id: "0193a5b0-7c1e-7000-8000-000000000001",
  slug: "nova-wireless-headphones",
  name: "Nova Wireless Headphones",
  description: "Immersive sound.\n\nForty-hour battery.",
  category: { name: "Headphones", slug: "headphones", parent: { name: "Electronics", slug: "electronics" } },
  optionName: "Colour",
  variants: [
    { id: "0193a5b0-7c1e-7000-8000-00000000000a", sku: "NOVA-RED", optionValue: "Red", priceMinor: 8_000_000, compareAtPriceMinor: null, currency: "NGN", availability: "out_of_stock", maxQuantity: 0 },
    { id: "0193a5b0-7c1e-7000-8000-00000000000b", sku: "NOVA-BLK", optionValue: "Black", priceMinor: 8_900_000, compareAtPriceMinor: 11_900_000, currency: "NGN", availability: "in_stock", maxQuantity: 10 },
    { id: "0193a5b0-7c1e-7000-8000-00000000000c", sku: "NOVA-SLV", optionValue: "Silver", priceMinor: 9_500_000, compareAtPriceMinor: null, currency: "NGN", availability: "low_stock", maxQuantity: 3 },
  ],
  images: [],
  rating: null,
};

const fetchMock = vi.fn<typeof fetch>();

function renderView(view: StorefrontProduct = product) {
  return render(
    <CartProvider initialCart={emptyCart}>
      <WishlistProvider initialIds="signed-out">
        <ProductView product={view} />
      </WishlistProvider>
    </CartProvider>,
  );
}

function signedOut(): Response {
  return new Response(JSON.stringify({ error: { code: "UNAUTHENTICATED", message: "Sign in to continue" } }), {
    status: 401,
    headers: { "content-type": "application/json" },
  });
}

beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
  // Anything the page asks the server for is refused unless a test says otherwise.
  fetchMock.mockImplementation(async () => signedOut());
});

afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

describe("ProductView", () => {
  it("opens on the first version that can be bought, not simply the first one", () => {
    renderView();

    expect(screen.getByRole("radio", { name: "Black" })).toBeChecked();
    expect(screen.getByText("₦89,000.00")).toBeInTheDocument();
    expect(screen.getByText("In stock")).toBeInTheDocument();
    expect(screen.getByText("SKU: NOVA-BLK")).toBeInTheDocument();
  });

  it("updates price, availability and SKU when another version is chosen", async () => {
    renderView();

    await userEvent.setup().click(screen.getByRole("radio", { name: "Silver" }));

    expect(screen.getByText("₦95,000.00")).toBeInTheDocument();
    expect(screen.getByText("Low stock")).toBeInTheDocument();
    expect(screen.getByText("SKU: NOVA-SLV")).toBeInTheDocument();
    expect(screen.queryByText("₦119,000.00")).not.toBeInTheDocument(); // the sale price belonged to Black
  });

  it("marks an out-of-stock version in the picker and blocks adding it", async () => {
    renderView();

    const red = screen.getByRole("radio", { name: /^Red/ });
    expect(red).toHaveAccessibleName(/out of stock/);
    await userEvent.setup().click(red);

    expect(screen.getByRole("button", { name: "Out of stock" })).toBeDisabled();
    expect(screen.queryByRole("button", { name: "Add to cart" })).not.toBeInTheDocument();
  });

  it("adds the chosen version and names it in the confirmation", async () => {
    fetchMock.mockImplementation(async (input) =>
      String(input) === "/api/cart/items"
        ? new Response(JSON.stringify({ cart: { ...emptyCart, itemCount: 1 } }), { status: 201, headers: { "content-type": "application/json" } })
        : signedOut(),
    );
    renderView();
    const user = userEvent.setup();

    await user.click(screen.getByRole("radio", { name: "Silver" }));
    await user.click(screen.getByRole("button", { name: "Add to cart" }));

    expect(await screen.findByRole("status")).toHaveTextContent("Added 1 × Nova Wireless Headphones, Silver to your cart.");
    const addCall = fetchMock.mock.calls.find(([url]) => url === "/api/cart/items")!;
    expect(JSON.parse(String(addCall[1]?.body))).toEqual({ variantId: product.variants[2]!.id, quantity: 1 });
    expect(screen.getByRole("group", { name: "Quantity of Nova Wireless Headphones, Silver" })).toBeInTheDocument();
  });

  it("resets the quantity when the version changes", async () => {
    renderView();
    const user = userEvent.setup();

    await user.click(screen.getByRole("button", { name: "Increase quantity" }));
    await user.click(screen.getByRole("button", { name: "Increase quantity" }));
    expect(screen.getByText("3", { selector: "span" })).toBeInTheDocument();
    await user.click(screen.getByRole("radio", { name: "Silver" }));

    expect(screen.getByRole("button", { name: "Decrease quantity" })).toBeDisabled(); // back at 1
  });

  it("shows no version picker for a product without options and names it plainly", () => {
    renderView({ ...product, optionName: null, variants: [{ ...product.variants[1]!, optionValue: null }] });

    expect(screen.queryByRole("radio")).not.toBeInTheDocument();
    expect(screen.getByRole("group", { name: "Quantity of Nova Wireless Headphones" })).toBeInTheDocument();
  });

  it("shows the first paragraph as the summary and the rest as the description", () => {
    renderView();

    expect(screen.getByText("Immersive sound.")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Description" })).toBeInTheDocument();
    expect(screen.getByText("Forty-hour battery.")).toBeInTheDocument();
  });

  it("lists lines that start with a dash as key features, not as description text", () => {
    renderView({ ...product, description: "Immersive sound.\n\n- Noise cancelling\n- 40 hours of battery" });

    expect(screen.getByRole("heading", { name: "Key Features" })).toBeInTheDocument();
    expect(screen.getByText("Noise cancelling")).toBeInTheDocument();
    expect(screen.getByText("40 hours of battery")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Description" })).not.toBeInTheDocument();
  });

  it("shows the photograph that matches the chosen colour", async () => {
    const image = (n: number, altText: string) => ({ id: `0193a5b0-7c1e-7000-8000-0000000000f${n}`, url: `/media/${n}.jpg`, altText });
    renderView({ ...product, images: [image(1, "Red headphones"), image(2, "Black headphones"), image(3, "Silver headphones")] });

    // Opens on Black, the first colour in stock, so its photograph is the one shown.
    expect(screen.getByRole("img", { name: "Black headphones" })).toBeInTheDocument();

    await userEvent.setup().click(screen.getByRole("radio", { name: "Silver" }));

    expect(screen.getByRole("img", { name: "Silver headphones" })).toBeInTheDocument();
    expect(screen.queryByRole("img", { name: "Black headphones" })).not.toBeInTheDocument();
  });

  it("falls back to text buttons when a version is not a colour it can draw", () => {
    renderView({
      ...product,
      optionName: "Size",
      variants: product.variants.map((variant, index) => ({ ...variant, optionValue: `${40 + index * 2} mm` })),
    });

    expect(screen.getByRole("radio", { name: "42 mm" })).toBeChecked();
  });

  it("states delivery costs from the same rates checkout charges", () => {
    renderView();

    const delivery = screen.getByRole("region", { name: /Delivery & Returns/ });
    expect(delivery).toHaveTextContent("Standard delivery");
    expect(delivery).toHaveTextContent("₦2,500");
    expect(delivery).toHaveTextContent("Free over ₦100,000");
    expect(delivery).toHaveTextContent("₦5,000");
  });
});
