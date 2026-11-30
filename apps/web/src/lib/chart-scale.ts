import { formatMoney } from "@commercehub/contracts";

/**
 * Rounds a maximum up to a clean axis top (1, 2, 2.5 or 5 times a power of ten) and
 * returns evenly spaced ticks from zero to it, so axis labels are round numbers.
 */
export function niceScale(maxValue: number, tickCount = 4): { max: number; ticks: number[] } {
  if (maxValue <= 0) return { max: tickCount, ticks: Array.from({ length: tickCount + 1 }, (_, index) => index) };

  const roughStep = maxValue / tickCount;
  const magnitude = 10 ** Math.floor(Math.log10(roughStep));
  const step = [1, 2, 2.5, 5, 10].map((factor) => factor * magnitude).find((candidate) => candidate >= roughStep) ?? 10 * magnitude;
  return { max: step * tickCount, ticks: Array.from({ length: tickCount + 1 }, (_, index) => step * index) };
}

/** Axis-label money: "₦0", "₦250K", "₦1.2M". Exact amounts belong in tooltips and tables. */
export function formatCompactMoney(minor: number, currency = "NGN"): string {
  const major = minor / 100;
  const symbol = formatMoney(0, currency).replace(/[\d.,\s]/g, "");
  const compact = new Intl.NumberFormat("en-NG", { notation: "compact", maximumFractionDigits: 1 }).format(major);
  return `${symbol}${compact}`;
}

const DAY = new Intl.DateTimeFormat("en-NG", { day: "numeric", month: "short", timeZone: "UTC" });
const FULL_DAY = new Intl.DateTimeFormat("en-NG", { weekday: "short", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

/** Formats a calendar date (YYYY-MM-DD) without shifting it across time zones. */
export function formatCalendarDate(date: string, style: "short" | "full" = "short"): string {
  const [year, month, day] = date.split("-").map(Number);
  const value = new Date(Date.UTC(year ?? 1970, (month ?? 1) - 1, day ?? 1));
  return (style === "full" ? FULL_DAY : DAY).format(value);
}

/** Indices for about `target` evenly spaced x-axis labels, always including both ends. */
export function tickIndices(length: number, target = 6): number[] {
  if (length <= target) return Array.from({ length }, (_, index) => index);
  const step = (length - 1) / (target - 1);
  return [...new Set(Array.from({ length: target }, (_, index) => Math.round(index * step)))];
}
