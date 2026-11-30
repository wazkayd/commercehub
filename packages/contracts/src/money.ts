/**
 * Money is always an integer count of minor units (kobo for NGN). These helpers convert
 * at the edges (form input and display) using string and integer arithmetic only, so no
 * amount is ever held as a fractional floating-point number.
 */

/** Largest price a single item may have: 10,000,000.00 in major units. */
export const MAX_PRICE_MINOR = 1_000_000_000;

const MONEY_INPUT = /^(\d+)(?:\.(\d{1,2}))?$/;

/**
 * Parses what a person types ("1250", "1,250.5", "₦ 1,250.50") into minor units.
 * Returns null for anything that is not a non-negative amount with at most two decimals.
 */
export function parseMoneyToMinor(input: string): number | null {
  const cleaned = input.replace(/[₦,\s]/g, "");
  const match = MONEY_INPUT.exec(cleaned);
  if (!match) return null;

  const major = Number(match[1]);
  const minor = Number((match[2] ?? "").padEnd(2, "0"));
  const total = major * 100 + minor;
  return Number.isSafeInteger(total) ? total : null;
}

/** Minor units as a plain decimal string for an input field: 125050 -> "1250.50". */
export function minorToDecimalString(minor: number): string {
  const sign = minor < 0 ? "-" : "";
  const absolute = Math.abs(minor);
  return `${sign}${Math.trunc(absolute / 100)}.${String(absolute % 100).padStart(2, "0")}`;
}

/** Minor units as a display string: 125050 -> "₦1,250.50". */
export function formatMoney(minor: number, currency = "NGN"): string {
  const formatter = new Intl.NumberFormat("en-NG", {
    style: "currency",
    currency,
    currencyDisplay: "narrowSymbol",
    minimumFractionDigits: 2,
  });
  // Format the integer major part and append the minor part ourselves, so the result is
  // exact for any safe integer rather than depending on a float division.
  const absolute = Math.abs(minor);
  const parts = formatter.formatToParts(Math.trunc(absolute / 100));
  const fraction = String(absolute % 100).padStart(2, "0");
  const text = parts.map((part) => (part.type === "fraction" ? fraction : part.value)).join("");
  return minor < 0 ? `-${text}` : text;
}

/** Whole-number percentage saved, for a "-25%" badge. Null when the item is not on sale. */
export function discountPercent(priceMinor: number, compareAtPriceMinor: number | null): number | null {
  if (compareAtPriceMinor === null || compareAtPriceMinor <= priceMinor) return null;
  return Math.round(((compareAtPriceMinor - priceMinor) * 100) / compareAtPriceMinor);
}
