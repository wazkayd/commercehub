import { describe, expect, it } from "vitest";
import { discountPercent, formatMoney, minorToDecimalString, parseMoneyToMinor } from "./money";
import { slugify } from "./slug";

describe("parseMoneyToMinor", () => {
  it.each([
    ["1250", 125_000],
    ["1250.5", 125_050],
    ["1250.50", 125_050],
    ["1,250.50", 125_050],
    ["₦ 1,250.50", 125_050],
    ["0.05", 5],
    ["0", 0],
  ])("parses %s as %i minor units", (input, expected) => {
    expect(parseMoneyToMinor(input)).toBe(expected);
  });

  it.each(["", "abc", "-5", "1.999", "1.2.3", "1e5", ".50", "12."])("rejects %j", (input) => {
    expect(parseMoneyToMinor(input)).toBeNull();
  });

  it("is exact where floating-point multiplication is not", () => {
    // 19.99 * 100 === 1998.9999999999998 in floating point.
    expect(parseMoneyToMinor("19.99")).toBe(1999);
    expect(parseMoneyToMinor("0.29")).toBe(29);
  });
});

describe("minorToDecimalString", () => {
  it("round-trips with parseMoneyToMinor", () => {
    for (const minor of [0, 5, 99, 100, 1999, 125_050, 999_999_999]) {
      expect(parseMoneyToMinor(minorToDecimalString(minor))).toBe(minor);
    }
  });
});

describe("formatMoney", () => {
  it("formats naira with grouping and two decimals", () => {
    expect(formatMoney(125_050)).toBe("₦1,250.50");
    expect(formatMoney(5)).toBe("₦0.05");
    expect(formatMoney(8_900_000)).toBe("₦89,000.00");
  });
});

describe("discountPercent", () => {
  it("returns the rounded saving", () => {
    expect(discountPercent(8_900, 11_900)).toBe(25);
  });

  it("returns null when there is no saving", () => {
    expect(discountPercent(8_900, null)).toBeNull();
    expect(discountPercent(8_900, 8_900)).toBeNull();
  });
});

describe("slugify", () => {
  it.each([
    ["Nova Wireless Headphones (2nd Gen)", "nova-wireless-headphones-2nd-gen"],
    ["  Café  Crème  ", "cafe-creme"],
    ["---", ""],
  ])("turns %j into %j", (input, expected) => {
    expect(slugify(input)).toBe(expected);
  });

  it("never ends with a hyphen after truncation", () => {
    expect(slugify(`${"a".repeat(79)} b`)).toBe("a".repeat(79));
  });
});
