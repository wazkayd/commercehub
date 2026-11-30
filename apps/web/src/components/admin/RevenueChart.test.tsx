import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeAll, describe, expect, it } from "vitest";
import { RevenueChart, type DailyPoint } from "./RevenueChart";

const daily: DailyPoint[] = [
  { date: "2026-06-09", revenueMinor: 0, paidOrders: 0 },
  { date: "2026-06-10", revenueMinor: 5_000_000, paidOrders: 1 },
  { date: "2026-06-11", revenueMinor: 12_400_000, paidOrders: 3 },
  { date: "2026-06-12", revenueMinor: 800_000, paidOrders: 1 },
];

beforeAll(() => {
  // jsdom has no layout engine, so it does not provide ResizeObserver.
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});

function chart() {
  return screen.getByRole("group", { name: /Daily revenue line chart, 4 days/ });
}

describe("RevenueChart", () => {
  it("offers every value in a table, so nothing depends on hovering", async () => {
    render(<RevenueChart daily={daily} currency="NGN" />);

    await userEvent.setup().click(screen.getByText("View as a table"));

    const rows = within(screen.getByRole("table")).getAllByRole("row");
    expect(rows).toHaveLength(5);
    expect(rows[3]).toHaveTextContent("Thu, 11 June 2026");
    expect(rows[3]).toHaveTextContent("₦124,000.00");
    expect(rows[3]).toHaveTextContent("3");
  });

  it("is reachable by keyboard and reads out each day with the arrow keys", async () => {
    render(<RevenueChart daily={daily} currency="NGN" />);
    const user = userEvent.setup();

    await user.tab();
    expect(chart()).toHaveFocus();
    // Focus starts on the most recent day.
    expect(screen.getByRole("status")).toHaveTextContent("₦8,000.00");
    expect(screen.getByRole("status")).toHaveTextContent("1 order · Fri, 12 June 2026");

    await user.keyboard("{ArrowLeft}");
    expect(screen.getByRole("status")).toHaveTextContent("₦124,000.00");
    expect(screen.getByRole("status")).toHaveTextContent("3 orders");

    await user.keyboard("{Home}");
    expect(screen.getByRole("status")).toHaveTextContent("₦0.00");
    await user.keyboard("{ArrowLeft}"); // already at the first day
    expect(screen.getByRole("status")).toHaveTextContent("Tue, 9 June 2026");

    await user.keyboard("{End}{ArrowRight}");
    expect(screen.getByRole("status")).toHaveTextContent("Fri, 12 June 2026");
  });

  it("hides the readout when focus leaves or Escape is pressed", async () => {
    render(<RevenueChart daily={daily} currency="NGN" />);
    const user = userEvent.setup();

    await user.tab();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("status")).not.toBeInTheDocument();

    await user.keyboard("{ArrowLeft}");
    expect(screen.getByRole("status")).toBeInTheDocument();
    fireEvent.blur(chart());
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("says so in words when the period has no sales", () => {
    render(<RevenueChart daily={daily.map((point) => ({ ...point, revenueMinor: 0, paidOrders: 0 }))} currency="NGN" />);

    expect(screen.getByText("No sales were recorded in this period.")).toBeInTheDocument();
  });

  it("labels the axis with compact amounts and short dates", () => {
    const { container } = render(<RevenueChart daily={daily} currency="NGN" />);

    const labels = [...container.querySelectorAll("svg text")].map((node) => node.textContent);
    expect(labels).toEqual(expect.arrayContaining(["₦0", "₦50K", "₦200K", "9 Jun", "12 Jun"]));
  });
});
