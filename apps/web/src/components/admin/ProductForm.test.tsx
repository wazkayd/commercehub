import type { AdminCategory, AdminProduct } from "@commercehub/contracts";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ProductForm } from "./ProductForm";

const router = vi.hoisted(() => ({ replace: vi.fn(), refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));

const CATEGORY_ID = "0193a5b0-7c1e-7000-8000-00000000000a";
const PRODUCT_ID = "0193a5b0-7c1e-7000-8000-00000000000b";
const VARIANT_ID = "0193a5b0-7c1e-7000-8000-00000000000c";

const categories: AdminCategory[] = [
  { id: CATEGORY_ID, name: "Audio", slug: "audio", description: null, parentId: null, sortOrder: 0, productCount: 0, childCount: 0 },
];

const existing: AdminProduct = {
  id: PRODUCT_ID,
  name: "Luma Desk Lamp",
  slug: "luma-desk-lamp",
  description: "",
  status: "ACTIVE",
  category: { id: CATEGORY_ID, name: "Audio" },
  optionName: null,
  variants: [
    { id: VARIANT_ID, sku: "LUMA-01", optionValue: null, priceMinor: 5_900_050, compareAtPriceMinor: null, currency: "NGN", stockOnHand: 16, isActive: true },
  ],
  images: [],
  createdAt: "2026-11-30T10:00:00.000Z",
  updatedAt: "2026-11-30T10:00:00.000Z",
};

const fetchMock = vi.fn<typeof fetch>();

function productResponse(product: AdminProduct, status = 200): Response {
  return new Response(JSON.stringify({ product }), { status, headers: { "content-type": "application/json" } });
}

function sentBody(): Record<string, unknown> {
  return JSON.parse(String(fetchMock.mock.calls[0]![1]?.body)) as Record<string, unknown>;
}

beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

describe("ProductForm: creating", () => {
  it("sends prices as integer minor units and opens the new product", async () => {
    fetchMock.mockResolvedValue(productResponse(existing, 201));
    render(<ProductForm categories={categories} />);
    const user = userEvent.setup();

    await user.type(screen.getByLabelText("Name"), "Luma Desk Lamp");
    await user.selectOptions(screen.getByLabelText("Category"), CATEGORY_ID);
    await user.type(screen.getByLabelText("SKU"), "luma-01");
    await user.type(screen.getByLabelText("Price (₦)"), "59,000.50");
    await user.type(screen.getByLabelText("Compare-at price (₦)"), "79000");
    await user.type(screen.getByLabelText("Opening stock"), "16");
    await user.click(screen.getByRole("button", { name: "Create product" }));

    await waitFor(() => expect(router.replace).toHaveBeenCalledWith(`/admin/products/${PRODUCT_ID}?created=1`));
    expect(fetchMock.mock.calls[0]![0]).toBe("/api/admin/products");
    expect(sentBody()).toMatchObject({
      name: "Luma Desk Lamp",
      categoryId: CATEGORY_ID,
      status: "DRAFT",
      optionName: null,
      variants: [{ sku: "LUMA-01", optionValue: null, priceMinor: 5_900_050, compareAtPriceMinor: 7_900_000, initialStock: 16 }],
    });
  });

  it("reports an unparseable price on its own field and sends nothing", async () => {
    render(<ProductForm categories={categories} />);
    const user = userEvent.setup();

    await user.type(screen.getByLabelText("Name"), "Luma Desk Lamp");
    await user.selectOptions(screen.getByLabelText("Category"), CATEGORY_ID);
    await user.type(screen.getByLabelText("SKU"), "LUMA-01");
    await user.type(screen.getByLabelText("Price (₦)"), "12.345");
    await user.click(screen.getByRole("button", { name: "Create product" }));

    expect(screen.getByLabelText("Price (₦)")).toHaveAccessibleDescription(/Enter an amount/);
    expect(screen.getByRole("alert")).toHaveTextContent("Check the highlighted fields");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("requires a compare-at price above the price", async () => {
    render(<ProductForm categories={categories} />);
    const user = userEvent.setup();

    await user.type(screen.getByLabelText("Name"), "Luma Desk Lamp");
    await user.selectOptions(screen.getByLabelText("Category"), CATEGORY_ID);
    await user.type(screen.getByLabelText("SKU"), "LUMA-01");
    await user.type(screen.getByLabelText("Price (₦)"), "100");
    await user.type(screen.getByLabelText("Compare-at price (₦)"), "90");
    await user.click(screen.getByRole("button", { name: "Create product" }));

    expect(screen.getByLabelText("Compare-at price (₦)")).toHaveAccessibleDescription(/must be higher than the price/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("supports several versions with an option name, and removing one", async () => {
    fetchMock.mockResolvedValue(productResponse(existing, 201));
    render(<ProductForm categories={categories} />);
    const user = userEvent.setup();

    await user.type(screen.getByLabelText("Name"), "Nova Headphones");
    await user.selectOptions(screen.getByLabelText("Category"), CATEGORY_ID);
    await user.click(screen.getByRole("checkbox", { name: /several versions/ }));
    await user.type(screen.getByLabelText("Option name"), "Colour");
    await user.click(screen.getByRole("button", { name: "Add another version" }));
    await user.click(screen.getByRole("button", { name: "Add another version" }));

    const groups = screen.getAllByRole("group");
    expect(groups).toHaveLength(3);
    for (const [index, value] of ["Black", "Silver", "Sand"].entries()) {
      const group = within(groups[index]!);
      await user.type(group.getByLabelText("Value"), value);
      await user.type(group.getByLabelText("SKU"), `NOVA-${index}`);
      await user.type(group.getByLabelText("Price (₦)"), "89000");
    }
    await user.click(screen.getByRole("button", { name: "Remove version 2, Silver" }));
    await user.click(screen.getByRole("button", { name: "Create product" }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(sentBody()).toMatchObject({
      optionName: "Colour",
      variants: [
        { sku: "NOVA-0", optionValue: "Black", priceMinor: 8_900_000 },
        { sku: "NOVA-2", optionValue: "Sand", priceMinor: 8_900_000 },
      ],
    });
  });

  it("shows a server-side SKU clash on the right row", async () => {
    const message = "This SKU is already used by another product";
    fetchMock.mockResolvedValue(
      new Response(
        JSON.stringify({ error: { code: "VALIDATION_FAILED", message: "Request validation failed", issues: [{ path: "variants.0.sku", message }] } }),
        { status: 400, headers: { "content-type": "application/json" } },
      ),
    );
    render(<ProductForm categories={categories} />);
    const user = userEvent.setup();

    await user.type(screen.getByLabelText("Name"), "Luma Desk Lamp");
    await user.selectOptions(screen.getByLabelText("Category"), CATEGORY_ID);
    await user.type(screen.getByLabelText("SKU"), "LUMA-01");
    await user.type(screen.getByLabelText("Price (₦)"), "100");
    await user.click(screen.getByRole("button", { name: "Create product" }));

    await waitFor(() => expect(screen.getByLabelText("SKU")).toHaveAccessibleDescription(message));
    expect(screen.getByRole("button", { name: "Create product" })).toBeEnabled();
  });
});

describe("ProductForm: editing", () => {
  it("prefills exact amounts, keeps the variant id and shows stock as read-only", async () => {
    fetchMock.mockResolvedValue(productResponse(existing));
    render(<ProductForm categories={categories} product={existing} />);
    const user = userEvent.setup();

    expect(screen.getByLabelText("Price (₦)")).toHaveValue("59000.50");
    expect(screen.getByLabelText("In stock")).toBeDisabled();
    expect(screen.getByLabelText("In stock")).toHaveValue("16");
    expect(screen.queryByLabelText("Opening stock")).not.toBeInTheDocument();

    await user.clear(screen.getByLabelText("Price (₦)"));
    await user.type(screen.getByLabelText("Price (₦)"), "61000");
    await user.click(screen.getByRole("button", { name: "Save changes" }));

    expect(await screen.findByText("Changes saved.")).toBeInTheDocument();
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe(`/api/admin/products/${PRODUCT_ID}`);
    expect(init?.method).toBe("PUT");
    expect(sentBody()).toMatchObject({ variants: [{ id: VARIANT_ID, sku: "LUMA-01", priceMinor: 6_100_000 }] });
    expect(router.refresh).toHaveBeenCalled();
  });
});
