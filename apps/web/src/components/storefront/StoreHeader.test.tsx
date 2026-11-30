import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { StoreHeader } from "./StoreHeader";

describe("StoreHeader", () => {
  it("exposes a labelled search form that submits to the shop page", () => {
    render(<StoreHeader />);

    const search = screen.getByRole("search");
    expect(search).toHaveAttribute("action", "/shop");
    expect(within(search).getByRole("searchbox", { name: "Search products" })).toHaveAttribute("name", "q");
  });

  it("gives every icon-only link an accessible name", () => {
    render(<StoreHeader />);

    expect(screen.getByRole("link", { name: "Account" })).toHaveAttribute("href", "/account");
    expect(screen.getByRole("link", { name: "Wishlist" })).toHaveAttribute("href", "/account/wishlist");
    expect(screen.getByRole("link", { name: "Cart, 0 items" })).toHaveAttribute("href", "/cart");
  });

  it("announces the cart count in the link name and uses the singular for one item", () => {
    const { rerender } = render(<StoreHeader cartCount={1} />);
    expect(screen.getByRole("link", { name: "Cart, 1 item" })).toBeInTheDocument();

    rerender(<StoreHeader cartCount={3} />);
    expect(screen.getByRole("link", { name: "Cart, 3 items" })).toHaveTextContent("3");
  });

  it("caps the visible badge at 99+ while keeping the exact count for screen readers", () => {
    render(<StoreHeader cartCount={120} />);

    expect(screen.getByRole("link", { name: "Cart, 120 items" })).toHaveTextContent("99+");
  });

  it("provides a skip link to the main content", () => {
    render(<StoreHeader />);

    expect(screen.getByRole("link", { name: "Skip to main content" })).toHaveAttribute("href", "#main");
  });
});
