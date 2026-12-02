import type { Cart, CartLine } from "@commercehub/contracts";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CartProvider } from "../cart/CartProvider";
import { CartView } from "../cart/CartView";
import { CheckoutForm } from "./CheckoutForm";
import { PaymentResult } from "./PaymentResult";

// The router object is stable across renders, as Next.js guarantees for the real one.
const navigation = vi.hoisted(() => {
  const replace = vi.fn();
  return { replace, router: { replace }, reference: "chp_abc123456789" as string | null };
});
vi.mock("next/navigation", () => ({
  useRouter: () => navigation.router,
  useSearchParams: () => ({ get: (key: string) => (key === "reference" ? navigation.reference : null) }),
}));

function line(overrides: Partial<CartLine> = {}): CartLine {
  return {
    id: "0193a5b0-7c1e-7000-8000-00000000000b",
    variantId: "0193a5b0-7c1e-7000-8000-00000000000a",
    productName: "Luma Desk Lamp",
    productSlug: "luma-desk-lamp",
    optionName: null,
    optionValue: null,
    sku: "LUMA-01",
    image: null,
    unitPriceMinor: 5_900_000,
    compareAtPriceMinor: null,
    quantity: 1,
    availableQuantity: 10,
    lineTotalMinor: 5_900_000,
    status: "ok",
    priceChangedFromMinor: null,
    ...overrides,
  };
}

function cart(items: CartLine[], overrides: Partial<Cart> = {}): Cart {
  return {
    items,
    itemCount: items.reduce((sum, item) => sum + item.quantity, 0),
    subtotalMinor: items.reduce((sum, item) => sum + item.lineTotalMinor, 0),
    currency: "NGN",
    needsReview: false,
    ...overrides,
  };
}

const fetchMock = vi.fn<typeof fetch>();
const assign = vi.fn();

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

/** Routes mocked requests by path; anything unlisted answers 401 like a signed-out /auth/me. */
function respond(routes: Record<string, () => Response>) {
  fetchMock.mockImplementation(async (input) => {
    const handler = routes[String(input)];
    return handler ? handler() : json(401, { error: { code: "UNAUTHENTICATED", message: "Sign in to continue" } });
  });
}

function checkoutCall() {
  const call = fetchMock.mock.calls.find(([url]) => url === "/api/checkout");
  return call ? (JSON.parse(String(call[1]?.body)) as Record<string, unknown>) : undefined;
}

beforeEach(() => {
  navigation.reference = "chp_abc123456789";
  vi.stubGlobal("fetch", fetchMock);
  vi.stubGlobal("location", { ...window.location, assign });
});

afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function renderCheckout(initial: Cart) {
  return render(
    <CartProvider initialCart={initial}>
      <CheckoutForm />
    </CartProvider>,
  );
}

async function fillAddress(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByLabelText("Email address"), "ada@example.com");
  await user.type(screen.getByLabelText("Phone number"), "+234 801 234 5678");
  await user.type(screen.getByLabelText("Full name"), "Ada Obi");
  await user.type(screen.getByLabelText("Street address"), "12 Marina Road");
  await user.type(screen.getByLabelText("City"), "Lagos");
  await user.selectOptions(screen.getByLabelText("State"), "Lagos");
}

describe("cart to checkout", () => {
  it("offers checkout from a cart that is in order, and withholds it from one that needs review", () => {
    const { unmount } = render(
      <CartProvider initialCart={cart([line()])}>
        <CartView />
      </CartProvider>,
    );
    expect(screen.getByRole("link", { name: "Proceed to checkout" })).toHaveAttribute("href", "/checkout");
    unmount();

    render(
      <CartProvider initialCart={cart([line({ status: "out_of_stock", availableQuantity: 0 })], { needsReview: true })}>
        <CartView />
      </CartProvider>,
    );
    expect(screen.queryByRole("link", { name: "Proceed to checkout" })).not.toBeInTheDocument();
  });
});

describe("CheckoutForm", () => {
  it("sends the customer back to the cart when it is empty or needs review", () => {
    respond({});
    const { unmount } = renderCheckout(cart([]));
    expect(screen.getByRole("heading", { name: "Your cart is empty" })).toBeInTheDocument();
    unmount();

    renderCheckout(cart([line()], { needsReview: true }));
    expect(screen.getByRole("link", { name: "Review your cart" })).toHaveAttribute("href", "/cart");
    expect(screen.queryByRole("button", { name: /^Pay/ })).not.toBeInTheDocument();
  });

  it("shows the delivery fee and total for the chosen method", async () => {
    respond({});
    renderCheckout(cart([line()]));

    expect(screen.getByRole("button", { name: "Pay ₦61,500.00" })).toBeInTheDocument(); // 59,000 + 2,500 standard
    await userEvent.setup().click(screen.getByRole("radio", { name: /Express delivery/ }));

    expect(screen.getByRole("button", { name: "Pay ₦64,000.00" })).toBeInTheDocument();
  });

  it("shows standard delivery as free once the subtotal passes the threshold", () => {
    respond({});
    renderCheckout(cart([line({ quantity: 2, lineTotalMinor: 11_800_000 })]));

    expect(screen.getByRole("radio", { name: /Standard delivery.*Free/ })).toBeChecked();
    expect(screen.getByRole("button", { name: "Pay ₦118,000.00" })).toBeInTheDocument();
  });

  it("validates before submitting and ties each error to its field", async () => {
    respond({});
    renderCheckout(cart([line()]));

    await userEvent.setup().click(screen.getByRole("button", { name: /^Pay/ }));

    expect(screen.getByLabelText("Email address")).toHaveAccessibleDescription(/Enter a valid email address/);
    expect(screen.getByLabelText("State")).toHaveAccessibleDescription("Choose a state");
    expect(screen.getByRole("alert")).toHaveTextContent("Check the highlighted fields");
    expect(checkoutCall()).toBeUndefined();
  });

  it("submits contact, address and delivery choice only, then leaves for the payment page", async () => {
    respond({
      "/api/checkout": () =>
        json(201, {
          order: {
            reference: "CH-7K2M9QXD",
            status: "PENDING_PAYMENT",
            email: "ada@example.com",
            currency: "NGN",
            subtotalMinor: 5_900_000,
            discountMinor: 0,
            discountCode: null,
            deliveryMinor: 500_000,
            totalMinor: 6_400_000,
            deliveryMethod: "EXPRESS",
            shipping: { name: "Ada Obi", phone: "+234 801 234 5678", line1: "12 Marina Road", line2: null, city: "Lagos", state: "Lagos" },
            items: [],
            trackingNumber: null,
            timeline: [{ status: "PENDING_PAYMENT", at: "2026-11-30T10:00:00.000Z" }],
            createdAt: "2026-11-30T10:00:00.000Z",
            paidAt: null,
          },
          paymentUrl: "https://checkout.example/pay/abc",
        }),
    });
    renderCheckout(cart([line()]));
    const user = userEvent.setup();

    await fillAddress(user);
    await user.click(screen.getByRole("radio", { name: /Express delivery/ }));
    await user.click(screen.getByRole("button", { name: /^Pay/ }));

    await waitFor(() => expect(assign).toHaveBeenCalledWith("https://checkout.example/pay/abc"));
    const body = checkoutCall()!;
    expect(body).toMatchObject({
      email: "ada@example.com",
      fullName: "Ada Obi",
      phone: "+234 801 234 5678",
      addressLine1: "12 Marina Road",
      city: "Lagos",
      state: "Lagos",
      deliveryMethod: "EXPRESS",
    });
    expect(body.idempotencyKey).toMatch(/^[0-9a-f-]{36}$/);
    // Nothing about what is being bought or what it costs is sent by the browser.
    expect(Object.keys(body).some((key) => /price|total|amount|item/i.test(key))).toBe(false);
  });

  it("reuses the same idempotency key when the customer retries after a failure", async () => {
    let calls = 0;
    respond({
      "/api/checkout": () => {
        calls += 1;
        return json(503, { error: { code: "SERVICE_UNAVAILABLE", message: "We could not start your payment. You have not been charged. Please try again." } });
      },
    });
    renderCheckout(cart([line()]));
    const user = userEvent.setup();
    await fillAddress(user);

    await user.click(screen.getByRole("button", { name: /^Pay/ }));
    expect(await screen.findByRole("alert")).toHaveTextContent("You have not been charged");
    await user.click(screen.getByRole("button", { name: /^Pay/ }));
    await waitFor(() => expect(calls).toBe(2));

    const keys = fetchMock.mock.calls
      .filter(([url]) => url === "/api/checkout")
      .map(([, init]) => (JSON.parse(String(init?.body)) as { idempotencyKey: string }).idempotencyKey);
    expect(keys[0]).toBe(keys[1]);
    expect(assign).not.toHaveBeenCalled();
  });

  it("prefills name and email for a signed-in customer", async () => {
    respond({
      "/api/auth/me": () =>
        json(200, { user: { id: "0193a5b0-7c1e-7000-8000-000000000001", email: "ada@example.com", name: "Ada Obi", role: "CUSTOMER" } }),
    });
    renderCheckout(cart([line()]));

    await waitFor(() => expect(screen.getByLabelText("Email address")).toHaveValue("ada@example.com"));
    expect(screen.getByLabelText("Full name")).toHaveValue("Ada Obi");
  });
});

describe("discount code at checkout", () => {
  const applied = { code: "WELCOME10", type: "PERCENT", value: 10, discountMinor: 590_000 };

  it("applies a code, shows what it takes off, and sends only the code when paying", async () => {
    respond({
      "/api/checkout/discount": () => json(200, applied),
      "/api/checkout": () => json(503, { error: { code: "SERVICE_UNAVAILABLE", message: "Try again." } }),
    });
    renderCheckout(cart([line()]));
    const user = userEvent.setup();
    await fillAddress(user);

    await user.type(screen.getByLabelText("Discount code"), "welcome10");
    await user.click(screen.getByRole("button", { name: "Apply" }));

    expect(await screen.findByText("Discount (WELCOME10)")).toBeInTheDocument();
    expect(screen.getByText("−₦5,900.00")).toBeInTheDocument();
    // ₦59,000 less ₦5,900, plus ₦2,500 standard delivery.
    expect(screen.getByRole("button", { name: "Pay ₦55,600.00" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /^Pay/ }));
    await waitFor(() => expect(checkoutCall()).toBeDefined());
    expect(checkoutCall()).toMatchObject({ discountCode: "WELCOME10" });
    expect(Object.keys(checkoutCall()!).some((key) => /minor|amount|total/i.test(key))).toBe(false);
  });

  it("applies the code when Enter is pressed in its box, without submitting the checkout", async () => {
    respond({ "/api/checkout/discount": () => json(200, applied) });
    renderCheckout(cart([line()]));

    await userEvent.setup().type(screen.getByLabelText("Discount code"), "WELCOME10{Enter}");

    expect(await screen.findByText("Discount (WELCOME10)")).toBeInTheDocument();
    expect(checkoutCall()).toBeUndefined();
  });

  it("shows the store's reason when a code is refused, and leaves the total alone", async () => {
    respond({
      "/api/checkout/discount": () =>
        json(400, { error: { code: "VALIDATION_FAILED", message: "Request validation failed", issues: [{ path: "discountCode", message: "That code has expired." }] } }),
    });
    renderCheckout(cart([line()]));
    const user = userEvent.setup();

    await user.type(screen.getByLabelText("Discount code"), "OLD");
    await user.click(screen.getByRole("button", { name: "Apply" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("That code has expired.");
    expect(screen.getByLabelText("Discount code")).toHaveAccessibleDescription("That code has expired.");
    expect(screen.getByRole("button", { name: "Pay ₦61,500.00" })).toBeInTheDocument();
  });

  it("can be removed again, restoring the full total", async () => {
    respond({ "/api/checkout/discount": () => json(200, applied) });
    renderCheckout(cart([line()]));
    const user = userEvent.setup();
    await user.type(screen.getByLabelText("Discount code"), "WELCOME10");
    await user.click(screen.getByRole("button", { name: "Apply" }));
    await screen.findByText("Discount (WELCOME10)");

    await user.click(screen.getByRole("button", { name: "Remove discount code WELCOME10" }));

    expect(screen.queryByText("Discount (WELCOME10)")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Pay ₦61,500.00" })).toBeInTheDocument();
  });

  it("takes the code off if the store refuses it at the moment of paying", async () => {
    respond({
      "/api/checkout/discount": () => json(200, applied),
      "/api/checkout": () =>
        json(400, { error: { code: "VALIDATION_FAILED", message: "Request validation failed", issues: [{ path: "discountCode", message: "That code has just reached its usage limit." }] } }),
    });
    renderCheckout(cart([line()]));
    const user = userEvent.setup();
    await fillAddress(user);
    await user.type(screen.getByLabelText("Discount code"), "WELCOME10");
    await user.click(screen.getByRole("button", { name: "Apply" }));
    await screen.findByText("Discount (WELCOME10)");

    await user.click(screen.getByRole("button", { name: /^Pay/ }));

    expect(await screen.findByText("That code has just reached its usage limit.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Pay ₦61,500.00" })).toBeInTheDocument();
  });
});

describe("PaymentResult", () => {
  function renderResult() {
    return render(
      <CartProvider initialCart={cart([line()])}>
        <PaymentResult />
      </CartProvider>,
    );
  }

  it("asks the server about the payment rather than trusting the return itself", async () => {
    respond({
      "/api/payments/verify": () => json(200, { outcome: "paid", orderReference: "CH-7K2M9QXD" }),
      "/api/cart": () => json(200, { cart: cart([]) }),
    });
    renderResult();

    await waitFor(() => expect(navigation.replace).toHaveBeenCalledWith("/orders/CH-7K2M9QXD?placed=1"));
    const verify = fetchMock.mock.calls.find(([url]) => url === "/api/payments/verify")!;
    expect(JSON.parse(String(verify[1]?.body))).toEqual({ reference: "chp_abc123456789" });
  });

  it("tells the customer plainly when payment failed, and that they were not charged", async () => {
    respond({ "/api/payments/verify": () => json(200, { outcome: "failed", orderReference: "CH-7K2M9QXD" }) });
    renderResult();

    expect(await screen.findByRole("heading", { name: "Your payment was not completed" })).toBeInTheDocument();
    expect(screen.getByText(/You have not been charged/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Return to your cart" })).toHaveAttribute("href", "/cart");
    expect(navigation.replace).not.toHaveBeenCalled();
  });

  it("never shows success while the provider has not confirmed", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    respond({ "/api/payments/verify": () => json(200, { outcome: "pending", orderReference: "CH-7K2M9QXD" }) });
    renderResult();

    await vi.advanceTimersByTimeAsync(15_000);

    expect(await screen.findByRole("heading", { name: "Your payment is still being confirmed" })).toBeInTheDocument();
    expect(fetchMock.mock.calls.filter(([url]) => url === "/api/payments/verify").length).toBe(5); // first try + 4 retries
    expect(navigation.replace).not.toHaveBeenCalled();
  });

  it("explains a payment that needs a refund", async () => {
    respond({ "/api/payments/verify": () => json(200, { outcome: "review", orderReference: "CH-7K2M9QXD" }) });
    renderResult();

    expect(await screen.findByRole("heading", { name: "Your payment needs attention" })).toBeInTheDocument();
    expect(screen.getByText(/refunded in full/)).toBeInTheDocument();
  });

  it("handles an unknown reference and a server failure differently", async () => {
    respond({ "/api/payments/verify": () => json(404, { error: { code: "NOT_FOUND", message: "Payment not found" } }) });
    const { unmount } = renderResult();
    expect(await screen.findByRole("heading", { name: "We could not find that payment" })).toBeInTheDocument();
    unmount();

    respond({ "/api/payments/verify": () => json(500, { error: { code: "INTERNAL_ERROR", message: "Something went wrong." } }) });
    renderResult();
    expect(await screen.findByRole("heading", { name: "We could not confirm your payment yet" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Check again" })).toBeInTheDocument();
  });
});
