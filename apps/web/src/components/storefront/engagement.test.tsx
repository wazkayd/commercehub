import type { ProductCard as ProductCardData } from "@commercehub/contracts";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ProductCard } from "./ProductCard";
import { ReviewForm } from "./ReviewForm";
import { RatingLine } from "./Stars";
import { WishlistButton } from "./WishlistButton";

const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));

const PRODUCT_ID = "0193a5b0-7c1e-7000-8000-000000000001";
const fetchMock = vi.fn<typeof fetch>();

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

const unauthenticated = () => json(401, { error: { code: "UNAUTHENTICATED", message: "Sign in to continue" } });

function calls(method: string) {
  return fetchMock.mock.calls.filter(([, init]) => (init?.method ?? "GET") === method);
}

beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

describe("RatingLine", () => {
  it("states the rating in words for screen readers and in figures for everyone else", () => {
    render(<RatingLine rating={{ average: 4.25, count: 18 }} />);

    expect(screen.getByText("Rated 4.3 out of 5 from 18 reviews")).toBeInTheDocument();
    expect(screen.getByText("(18)")).toBeInTheDocument();
  });

  it("uses the singular for one review", () => {
    render(<RatingLine rating={{ average: 5, count: 1 }} />);

    expect(screen.getByText("Rated 5.0 out of 5 from 1 review")).toBeInTheDocument();
  });
});

describe("ProductCard rating", () => {
  const card: ProductCardData = {
    id: PRODUCT_ID,
    slug: "luma-desk-lamp",
    name: "Luma Desk Lamp",
    categoryName: "Home",
    image: null,
    priceMinor: 5_900_000,
    compareAtPriceMinor: null,
    hasPriceRange: false,
    currency: "NGN",
    inStock: true,
    rating: null,
  };

  it("shows no stars at all for a product nobody has reviewed", () => {
    render(<ProductCard product={card} />);

    expect(screen.queryByText(/out of 5/)).not.toBeInTheDocument();
  });

  it("shows the real average once there are reviews", () => {
    render(<ProductCard product={{ ...card, rating: { average: 4.5, count: 2 } }} />);

    expect(screen.getByText("Rated 4.5 out of 5 from 2 reviews")).toBeInTheDocument();
  });
});

describe("WishlistButton", () => {
  const renderButton = () => render(<WishlistButton productId={PRODUCT_ID} productName="Luma Desk Lamp" returnTo="/products/luma-desk-lamp" />);
  const button = () => screen.getByRole("button", { name: "Save Luma Desk Lamp to your wishlist" });

  it("sends a visitor who is not signed in to sign in, and back to the product afterwards", async () => {
    fetchMock.mockResolvedValue(unauthenticated());
    renderButton();
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());

    await userEvent.setup().click(button());

    expect(router.push).toHaveBeenCalledWith("/sign-in?next=%2Fproducts%2Fluma-desk-lamp");
    expect(calls("PUT")).toHaveLength(0);
  });

  it("shows whether the product is already saved", async () => {
    fetchMock.mockResolvedValue(json(200, { saved: true }));
    renderButton();

    await waitFor(() => expect(button()).toHaveAttribute("aria-pressed", "true"));
    expect(button()).toHaveTextContent("Saved");
  });

  it("saves and then removes, changing state only after the server confirms", async () => {
    fetchMock
      .mockResolvedValueOnce(json(200, { saved: false }))
      .mockResolvedValueOnce(json(200, { saved: true }))
      .mockResolvedValueOnce(json(200, { saved: false }));
    renderButton();
    const user = userEvent.setup();
    await waitFor(() => expect(button()).toHaveAttribute("aria-pressed", "false"));

    await user.click(button());
    await waitFor(() => expect(button()).toHaveAttribute("aria-pressed", "true"));
    expect(calls("PUT")[0]![0]).toBe(`/api/wishlist/${PRODUCT_ID}`);

    await user.click(button());
    await waitFor(() => expect(button()).toHaveAttribute("aria-pressed", "false"));
    expect(calls("DELETE")).toHaveLength(1);
  });

  it("keeps its state and says so when saving fails", async () => {
    fetchMock.mockResolvedValueOnce(json(200, { saved: false })).mockResolvedValueOnce(json(500, { error: { code: "INTERNAL_ERROR", message: "x" } }));
    renderButton();
    await waitFor(() => expect(button()).toHaveAttribute("aria-pressed", "false"));

    await userEvent.setup().click(button());

    expect(await screen.findByRole("alert")).toHaveTextContent("Could not update your wishlist");
    expect(button()).toHaveAttribute("aria-pressed", "false");
  });
});

describe("ReviewForm", () => {
  const renderForm = () => render(<ReviewForm slug="luma-desk-lamp" productName="Luma Desk Lamp" />);

  it("invites a signed-out visitor to sign in, without showing a form", async () => {
    fetchMock.mockResolvedValue(unauthenticated());
    renderForm();

    const link = await screen.findByRole("link", { name: "Sign in" });
    expect(link).toHaveAttribute("href", "/sign-in?next=%2Fproducts%2Fluma-desk-lamp%23reviews");
    expect(screen.queryByRole("button", { name: "Post review" })).not.toBeInTheDocument();
  });

  it("explains that only customers who received the product can review it", async () => {
    fetchMock.mockResolvedValue(json(200, { status: "not_purchased", review: null }));
    renderForm();

    expect(await screen.findByText("Reviews are written by customers who have received this product.")).toBeInTheDocument();
    expect(screen.queryByRole("radio")).not.toBeInTheDocument();
  });

  it("requires a rating before posting", async () => {
    fetchMock.mockResolvedValue(json(200, { status: "eligible", review: null }));
    renderForm();

    await userEvent.setup().click(await screen.findByRole("button", { name: "Post review" }));

    expect(screen.getByText("Choose a rating")).toBeInTheDocument();
    expect(calls("PUT")).toHaveLength(0);
  });

  it("posts a rating and text, then reloads the page's reviews", async () => {
    fetchMock
      .mockResolvedValueOnce(json(200, { status: "eligible", review: null }))
      .mockResolvedValueOnce(json(200, { status: "reviewed", review: { rating: 4, body: "Good light" } }));
    renderForm();
    const user = userEvent.setup();

    await user.click(await screen.findByRole("radio", { name: "4 stars: very good" }));
    await user.type(screen.getByLabelText("Your review"), "Good light");
    await user.click(screen.getByRole("button", { name: "Post review" }));

    expect(await screen.findByText("Thank you. Your review was posted.")).toBeInTheDocument();
    const [url, init] = calls("PUT")[0]!;
    expect(url).toBe("/api/products/luma-desk-lamp/reviews/mine");
    expect(JSON.parse(String(init?.body))).toEqual({ rating: 4, body: "Good light" });
    expect(router.refresh).toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Update review" })).toBeInTheDocument();
  });

  it("opens with the customer's existing review and lets them delete it", async () => {
    fetchMock
      .mockResolvedValueOnce(json(200, { status: "reviewed", review: { rating: 2, body: "Flickers" } }))
      .mockResolvedValueOnce(json(200, { status: "eligible", review: null }));
    renderForm();
    const user = userEvent.setup();

    expect(await screen.findByRole("radio", { name: "2 stars: fair" })).toBeChecked();
    expect(screen.getByLabelText("Your review")).toHaveValue("Flickers");

    await user.click(screen.getByRole("button", { name: "Delete review" }));

    expect(await screen.findByText("Your review was removed.")).toBeInTheDocument();
    expect(calls("DELETE")).toHaveLength(1);
    expect(screen.getByRole("button", { name: "Post review" })).toBeInTheDocument();
  });

  it("shows the server's refusal if eligibility changed in the meantime", async () => {
    const message = "Only customers who have received this product can review it";
    fetchMock
      .mockResolvedValueOnce(json(200, { status: "eligible", review: null }))
      .mockResolvedValueOnce(json(403, { error: { code: "FORBIDDEN", message } }));
    renderForm();
    const user = userEvent.setup();

    await user.click(await screen.findByRole("radio", { name: "5 stars: excellent" }));
    await user.click(screen.getByRole("button", { name: "Post review" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(message);
    expect(screen.getByRole("button", { name: "Post review" })).toBeEnabled();
  });
});
