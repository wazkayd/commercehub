import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { AdminSidebar, isActivePath } from "./AdminSidebar";

const usePathname = vi.hoisted(() => vi.fn<() => string>());
vi.mock("next/navigation", () => ({ usePathname }));

describe("isActivePath", () => {
  it("matches Overview only on the exact /admin path", () => {
    expect(isActivePath("/admin", "/admin")).toBe(true);
    expect(isActivePath("/admin/orders", "/admin")).toBe(false);
  });

  it("matches a section for its own sub-pages", () => {
    expect(isActivePath("/admin/orders/123", "/admin/orders")).toBe(true);
  });

  it("does not match a section that merely shares a prefix", () => {
    expect(isActivePath("/admin/orders-archive", "/admin/orders")).toBe(false);
  });
});

describe("AdminSidebar", () => {
  it("marks exactly the current section with aria-current", () => {
    usePathname.mockReturnValue("/admin/products/new");
    render(<AdminSidebar />);

    expect(screen.getByRole("link", { name: "Products" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("link", { name: "Dashboard" })).not.toHaveAttribute("aria-current");
    expect(screen.getAllByRole("link", { current: "page" })).toHaveLength(1);
  });

  it("lists every section of the workspace", () => {
    usePathname.mockReturnValue("/admin");
    render(<AdminSidebar />);

    const names = screen.getAllByRole("link").map((link) => link.textContent);
    expect(names).toEqual(expect.arrayContaining(["Dashboard", "Orders", "Products", "Inventory", "Customers", "Marketing", "Analytics", "Reports", "Settings"]));
  });

  it("shows how many orders are waiting, in words as well as a number", () => {
    usePathname.mockReturnValue("/admin");
    render(<AdminSidebar ordersWaiting={4} />);

    expect(screen.getByRole("link", { name: /^Orderss*4 waiting$/ })).toBeInTheDocument();
  });

  it("shows no count when nothing is waiting", () => {
    usePathname.mockReturnValue("/admin");
    render(<AdminSidebar />);

    expect(screen.getByRole("link", { name: "Orders" })).toBeInTheDocument();
  });

  it("keeps Products marked while managing categories", () => {
    usePathname.mockReturnValue("/admin/categories");
    render(<AdminSidebar />);

    expect(screen.getByRole("link", { name: "Products" })).toHaveAttribute("aria-current", "page");
  });
});
