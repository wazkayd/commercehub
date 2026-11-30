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
    expect(screen.getByRole("link", { name: "Overview" })).not.toHaveAttribute("aria-current");
    expect(screen.getAllByRole("link", { current: "page" })).toHaveLength(1);
  });
});
