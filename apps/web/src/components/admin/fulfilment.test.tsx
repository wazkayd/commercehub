import type { InventoryItem } from "@commercehub/contracts";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { InventoryTable } from "./InventoryTable";
import { OrderActions } from "./OrderActions";

const router = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));

const fetchMock = vi.fn<typeof fetch>();

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

function sent() {
  const [url, init] = fetchMock.mock.calls.at(-1)!;
  return { url, body: JSON.parse(String(init?.body)) as Record<string, unknown> };
}

const adminOrder = (status: string) => ({
  order: {
    reference: "CH-7K2M9QXD",
    status,
    email: "ada@example.com",
    currency: "NGN",
    subtotalMinor: 5_900_000,
    discountMinor: 0,
    discountCode: null,
    deliveryMinor: 250_000,
    totalMinor: 6_150_000,
    deliveryMethod: "STANDARD",
    shipping: { name: "Ada Obi", phone: "+234 801 234 5678", line1: "12 Marina Road", line2: null, city: "Lagos", state: "Lagos" },
    items: [],
    trackingNumber: null,
    createdAt: "2026-11-30T10:00:00.000Z",
    paidAt: "2026-11-30T10:01:00.000Z",
    hasAccount: false,
    payment: null,
    paymentEvents: [],
    history: [],
    allowedTransitions: [],
  },
});

beforeAll(() => {
  // jsdom does not implement the dialog element's modal methods.
  HTMLDialogElement.prototype.showModal = function showModal() {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function close() {
    this.removeAttribute("open");
  };
});

beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

describe("OrderActions", () => {
  it("offers only the moves the server allows", () => {
    render(<OrderActions reference="CH-7K2M9QXD" allowedTransitions={["PROCESSING", "CANCELLED"]} />);

    expect(screen.getByRole("button", { name: "Start processing" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Cancel order" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Mark as shipped" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /paid/i })).not.toBeInTheDocument();
  });

  it("says so when nothing more can be done", () => {
    render(<OrderActions reference="CH-7K2M9QXD" allowedTransitions={[]} />);

    expect(screen.getByText("No further action is available for this order.")).toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("ships with a tracking number and refreshes the page", async () => {
    fetchMock.mockResolvedValue(json(200, adminOrder("SHIPPED")));
    render(<OrderActions reference="CH-7K2M9QXD" allowedTransitions={["SHIPPED", "CANCELLED"]} />);
    const user = userEvent.setup();

    await user.click(screen.getByRole("button", { name: "Mark as shipped" }));
    await user.type(screen.getByLabelText("Tracking number"), "GIG-12345");
    await user.click(screen.getByRole("button", { name: "Confirm" }));

    expect(await screen.findByText("Order is now shipped.")).toBeInTheDocument();
    expect(sent()).toEqual({
      url: "/api/admin/orders/CH-7K2M9QXD/status",
      body: { status: "SHIPPED", note: null, trackingNumber: "GIG-12345" },
    });
    expect(router.refresh).toHaveBeenCalled();
  });

  it("warns about the refund and requires a reason before cancelling", async () => {
    render(<OrderActions reference="CH-7K2M9QXD" allowedTransitions={["PROCESSING", "CANCELLED"]} />);
    const user = userEvent.setup();

    await user.click(screen.getByRole("button", { name: "Cancel order" }));
    expect(screen.getByText(/needing a refund/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Cancel this order" }));

    expect(screen.getByLabelText("Reason for cancelling")).toHaveAccessibleDescription(/Give a reason for cancelling/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("lets the merchant back out of a move without changing anything", async () => {
    render(<OrderActions reference="CH-7K2M9QXD" allowedTransitions={["PROCESSING", "CANCELLED"]} />);
    const user = userEvent.setup();

    await user.click(screen.getByRole("button", { name: "Cancel order" }));
    await user.click(screen.getByRole("button", { name: "Back" }));

    expect(screen.getByRole("button", { name: "Start processing" })).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("explains when someone else already moved the order, and reloads it", async () => {
    const message = "This order was just updated by someone else. Reload to see its current status.";
    fetchMock.mockResolvedValue(json(409, { error: { code: "CONFLICT", message } }));
    render(<OrderActions reference="CH-7K2M9QXD" allowedTransitions={["PROCESSING"]} />);
    const user = userEvent.setup();

    await user.click(screen.getByRole("button", { name: "Start processing" }));
    await user.click(screen.getByRole("button", { name: "Confirm" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(message);
    expect(router.refresh).toHaveBeenCalled();
  });
});

describe("InventoryTable", () => {
  const item = (overrides: Partial<InventoryItem> = {}): InventoryItem => ({
    variantId: "0193a5b0-7c1e-7000-8000-00000000000a",
    productId: "0193a5b0-7c1e-7000-8000-00000000000b",
    productName: "Luma Desk Lamp",
    optionValue: null,
    sku: "LUMA-01",
    stockOnHand: 20,
    lowStockThreshold: 5,
    isLow: false,
    isSellable: true, imageUrl: null,
    ...overrides,
  });

  async function openAdjust(user: ReturnType<typeof userEvent.setup>) {
    await user.click(screen.getByRole("button", { name: "Adjust stock for Luma Desk Lamp" }));
    return within(screen.getByRole("dialog"));
  }

  it("flags low stock in words, and marks items that are not on sale", () => {
    render(
      <InventoryTable
        items={[
          item({ stockOnHand: 3, isLow: true }),
          item({ variantId: "0193a5b0-7c1e-7000-8000-00000000000c", sku: "OLD-01", productName: "Old Kettle", stockOnHand: 0, isLow: true, isSellable: false }),
        ]}
      />,
    );

    const rows = screen.getAllByRole("row");
    expect(within(rows[1]!).getByText("Low")).toBeInTheDocument();
    expect(within(rows[2]!).getByText("Not on sale")).toBeInTheDocument();
    expect(within(rows[2]!).queryByText("Low")).not.toBeInTheDocument(); // not worth a warning if it is not sold
  });

  it("records a restock as a positive change", async () => {
    fetchMock.mockResolvedValue(json(201, { item: item({ stockOnHand: 32 }) }));
    render(<InventoryTable items={[item()]} />);
    const user = userEvent.setup();
    const dialog = await openAdjust(user);

    await user.type(dialog.getByLabelText("Units received"), "12");
    await user.click(dialog.getByRole("button", { name: "Save adjustment" }));

    expect(await screen.findByText("Luma Desk Lamp now has 32 in stock.")).toBeInTheDocument();
    expect(sent().body).toEqual({ variantId: item().variantId, quantityDelta: 12, reason: "RESTOCK", note: null });
    expect(router.refresh).toHaveBeenCalled();
  });

  it("records damage as a negative change from a plain count", async () => {
    fetchMock.mockResolvedValue(json(201, { item: item({ stockOnHand: 18 }) }));
    render(<InventoryTable items={[item()]} />);
    const user = userEvent.setup();
    const dialog = await openAdjust(user);

    await user.selectOptions(dialog.getByLabelText("Reason"), "DAMAGE");
    await user.type(dialog.getByLabelText("Units to remove"), "2");
    await user.click(dialog.getByRole("button", { name: "Save adjustment" }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(sent().body).toMatchObject({ quantityDelta: -2, reason: "DAMAGE" });
  });

  it("requires an explanation for a correction", async () => {
    render(<InventoryTable items={[item()]} />);
    const user = userEvent.setup();
    const dialog = await openAdjust(user);

    await user.selectOptions(dialog.getByLabelText("Reason"), "CORRECTION");
    await user.type(dialog.getByLabelText(/Change in units/), "-3");
    await user.click(dialog.getByRole("button", { name: "Save adjustment" }));

    expect(dialog.getByLabelText("Note")).toHaveAccessibleDescription(/Explain the correction/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each(["", "abc", "1.5", "-4"])("rejects %j as a restock quantity", async (typed) => {
    render(<InventoryTable items={[item()]} />);
    const user = userEvent.setup();
    const dialog = await openAdjust(user);

    if (typed) await user.type(dialog.getByLabelText("Units received"), typed);
    await user.click(dialog.getByRole("button", { name: "Save adjustment" }));

    expect(dialog.getByLabelText("Units received")).toHaveAccessibleDescription("Enter a whole number");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("shows the server's message when more is removed than exists", async () => {
    const message = "Only 20 in stock; you cannot remove 50";
    fetchMock.mockResolvedValue(
      json(400, { error: { code: "VALIDATION_FAILED", message: "Request validation failed", issues: [{ path: "quantityDelta", message }] } }),
    );
    render(<InventoryTable items={[item()]} />);
    const user = userEvent.setup();
    const dialog = await openAdjust(user);

    await user.selectOptions(dialog.getByLabelText("Reason"), "DAMAGE");
    await user.type(dialog.getByLabelText("Units to remove"), "50");
    await user.click(dialog.getByRole("button", { name: "Save adjustment" }));

    await waitFor(() => expect(dialog.getByLabelText("Units to remove")).toHaveAccessibleDescription(message));
  });
});
