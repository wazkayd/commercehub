import { describe, expect, it } from "vitest";
import { formatCalendarDate, formatCompactMoney, niceScale, tickIndices } from "./chart-scale";

describe("niceScale", () => {
  it.each([
    [87, { max: 100, ticks: [0, 25, 50, 75, 100] }],
    [100, { max: 100, ticks: [0, 25, 50, 75, 100] }],
    [101, { max: 200, ticks: [0, 50, 100, 150, 200] }],
    [17_400_000, { max: 20_000_000, ticks: [0, 5_000_000, 10_000_000, 15_000_000, 20_000_000] }],
    [3, { max: 4, ticks: [0, 1, 2, 3, 4] }],
  ])("rounds %d up to a clean axis", (value, expected) => {
    expect(niceScale(value)).toEqual(expected);
  });

  it("always reaches the maximum value", () => {
    for (const value of [1, 7, 42, 999, 1_001, 123_456, 98_765_432]) {
      expect(niceScale(value).max).toBeGreaterThanOrEqual(value);
    }
  });

  it("still returns a usable axis when there is nothing to plot", () => {
    expect(niceScale(0)).toEqual({ max: 4, ticks: [0, 1, 2, 3, 4] });
  });
});

describe("formatCompactMoney", () => {
  it.each([
    [0, "₦0"],
    [25_000_000, "₦250K"],
    [120_000_000, "₦1.2M"],
    [99_900, "₦999"],
  ])("formats %d minor units as %s", (minor, expected) => {
    expect(formatCompactMoney(minor)).toBe(expected);
  });
});

describe("formatCalendarDate", () => {
  it("shows the same calendar day wherever the viewer is", () => {
    expect(formatCalendarDate("2026-06-09")).toBe("9 Jun");
    expect(formatCalendarDate("2026-01-01", "full")).toBe("Thu, 1 January 2026");
  });
});

describe("tickIndices", () => {
  it("labels every point of a short series", () => {
    expect(tickIndices(7, 7)).toEqual([0, 1, 2, 3, 4, 5, 6]);
    expect(tickIndices(4)).toEqual([0, 1, 2, 3]);
  });

  it("spreads a few labels across a long series, including both ends", () => {
    const ticks = tickIndices(90);

    expect(ticks).toHaveLength(6);
    expect(ticks[0]).toBe(0);
    expect(ticks.at(-1)).toBe(89);
  });
});
