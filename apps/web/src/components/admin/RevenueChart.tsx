"use client";

import { formatMoney } from "@commercehub/contracts";
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { formatCalendarDate, formatCompactMoney, niceScale, tickIndices } from "@/lib/chart-scale";
import styles from "./RevenueChart.module.css";

export interface DailyPoint {
  date: string;
  revenueMinor: number;
  paidOrders: number;
}

interface RevenueChartProps {
  daily: DailyPoint[];
  /** The same number of days immediately before, drawn as a dashed comparison line. */
  previous?: Array<{ date: string; revenueMinor: number }>;
  currency: string;
}

const HEIGHT = 260;
const MARGIN = { top: 12, right: 16, bottom: 30, left: 56 };

/**
 * Daily revenue as a line, optionally with the previous period behind it. The two series
 * differ in colour and in stroke (solid against dashed), and a legend names them, so the
 * comparison never rests on colour alone. Both share one axis: they are the same measure.
 * Exact values are reachable three ways: hovering, arrow keys when focused, and the table below.
 */
export function RevenueChart({ daily, previous, currency }: RevenueChartProps) {
  const frameRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(720);
  const [active, setActive] = useState<number | null>(null);

  // Draw at the container's real pixel width so text and strokes are never scaled.
  useEffect(() => {
    const frame = frameRef.current;
    if (!frame) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setWidth(Math.max(280, Math.round(entry.contentRect.width)));
    });
    observer.observe(frame);
    return () => observer.disconnect();
  }, []);

  const plotWidth = width - MARGIN.left - MARGIN.right;
  const plotHeight = HEIGHT - MARGIN.top - MARGIN.bottom;
  // Compared day for day: the first day of this period against the first day of the last.
  const earlier = previous && previous.length === daily.length ? previous : null;
  const scale = niceScale(Math.max(...daily.map((point) => point.revenueMinor), ...(earlier ?? []).map((point) => point.revenueMinor), 0));
  const hasSales = daily.some((point) => point.revenueMinor > 0);

  const x = (index: number) => MARGIN.left + (daily.length <= 1 ? plotWidth / 2 : (index / (daily.length - 1)) * plotWidth);
  const y = (value: number) => MARGIN.top + plotHeight - (value / scale.max) * plotHeight;
  const baseline = y(0);

  const line = daily.map((point, index) => `${index === 0 ? "M" : "L"}${x(index).toFixed(1)},${y(point.revenueMinor).toFixed(1)}`).join(" ");
  const earlierLine = (earlier ?? [])
    .map((point, index) => `${index === 0 ? "M" : "L"}${x(index).toFixed(1)},${y(point.revenueMinor).toFixed(1)}`)
    .join(" ");
  const area = daily.length > 0 ? `${line} L${x(daily.length - 1).toFixed(1)},${baseline} L${x(0).toFixed(1)},${baseline} Z` : "";

  const lastIndex = daily.length - 1;
  const shown = active ?? null;
  const point = shown === null ? null : daily[shown];

  function handlePointer(event: PointerEvent<SVGRectElement>) {
    const bounds = event.currentTarget.getBoundingClientRect();
    const ratio = bounds.width === 0 ? 0 : (event.clientX - bounds.left) / bounds.width;
    setActive(Math.min(lastIndex, Math.max(0, Math.round(ratio * lastIndex))));
  }

  function handleKey(event: KeyboardEvent<HTMLDivElement>) {
    const moves: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1 };
    if (event.key === "Home") setActive(0);
    else if (event.key === "End") setActive(lastIndex);
    else if (event.key === "Escape") setActive(null);
    else if (event.key in moves) setActive((current) => Math.min(lastIndex, Math.max(0, (current ?? lastIndex) + (moves[event.key] ?? 0))));
    else return;
    event.preventDefault();
  }

  // Keep the tooltip inside the chart by flipping it to the other side of the crosshair near the right edge.
  const tooltipOnLeft = shown !== null && x(shown) > width * 0.6;

  return (
    <div className={styles.wrap}>
      {!hasSales ? <p className={styles.empty}>No sales were recorded in this period.</p> : null}

      {earlier ? (
        <ul className={styles.legend} aria-label="Chart legend">
          <li>
            <span className={styles.legendLine} aria-hidden="true" /> This period
          </li>
          <li>
            <span className={`${styles.legendLine} ${styles.legendDashed}`} aria-hidden="true" /> Previous period
          </li>
        </ul>
      ) : null}

      <div
        ref={frameRef}
        className={styles.frame}
        tabIndex={0}
        role="group"
        aria-label={`Daily revenue line chart, ${daily.length} days. Use the left and right arrow keys to read each day.`}
        onKeyDown={handleKey}
        onFocus={() => setActive((current) => current ?? lastIndex)}
        onBlur={() => setActive(null)}
      >
        <svg width={width} height={HEIGHT} role="presentation" aria-hidden="true" className={styles.svg}>
          {scale.ticks.map((tick) => (
            <g key={tick}>
              <line x1={MARGIN.left} x2={width - MARGIN.right} y1={y(tick)} y2={y(tick)} className={styles.grid} />
              <text x={MARGIN.left - 8} y={y(tick)} className={styles.yLabel}>
                {formatCompactMoney(tick, currency)}
              </text>
            </g>
          ))}

          {/* Seven labels on a wide chart, so a 7-day view names every day. */}
          {tickIndices(daily.length, width < 480 ? 4 : 7).map((index) => (
            <text
              key={index}
              x={x(index)}
              y={HEIGHT - 8}
              className={styles.xLabel}
              textAnchor={index === 0 ? "start" : index === lastIndex ? "end" : "middle"}
            >
              {formatCalendarDate(daily[index]!.date)}
            </text>
          ))}

          {earlier ? <path d={earlierLine} className={styles.earlierLine} /> : null}

          {hasSales ? (
            <>
              <path d={area} className={styles.area} />
              <path d={line} className={styles.line} />
              {/* End marker: where the series stands today. */}
              <circle cx={x(lastIndex)} cy={y(daily[lastIndex]!.revenueMinor)} r={4} className={styles.dot} />
            </>
          ) : (
            <line x1={MARGIN.left} x2={width - MARGIN.right} y1={baseline} y2={baseline} className={styles.line} />
          )}

          {shown !== null && point ? (
            <>
              <line x1={x(shown)} x2={x(shown)} y1={MARGIN.top} y2={baseline} className={styles.crosshair} />
              <circle cx={x(shown)} cy={y(point.revenueMinor)} r={5} className={styles.dot} />
            </>
          ) : null}

          {/* The whole plot is the hit target: the pointer only has to be near a day, not on the line. */}
          <rect
            x={MARGIN.left}
            y={MARGIN.top}
            width={Math.max(plotWidth, 0)}
            height={plotHeight}
            fill="transparent"
            onPointerMove={handlePointer}
            onPointerDown={handlePointer}
            onPointerLeave={() => setActive(null)}
          />
        </svg>

        {shown !== null && point ? (
          <div
            className={styles.tooltip}
            style={tooltipOnLeft ? { right: width - x(shown) + 12 } : { left: x(shown) + 12 }}
            role="status"
            aria-live="polite"
          >
            <span className={styles.tooltipValue}>
              <span className={styles.key} aria-hidden="true" />
              {formatMoney(point.revenueMinor, currency)}
            </span>
            <span className={styles.tooltipMeta}>
              {point.paidOrders === 1 ? "1 order" : `${point.paidOrders} orders`} · {formatCalendarDate(point.date, "full")}
            </span>
            {earlier && earlier[shown] ? (
              <span className={styles.tooltipMeta}>
                <span className={`${styles.key} ${styles.keyEarlier}`} aria-hidden="true" />
                {formatMoney(earlier[shown].revenueMinor, currency)} on {formatCalendarDate(earlier[shown].date)}, previous period
              </span>
            ) : null}
          </div>
        ) : null}
      </div>

      <details className={styles.details}>
        <summary className={styles.summary}>View as a table</summary>
        <div className={styles.tableScroll}>
          <table className={styles.table}>
            <caption className="visually-hidden">Daily revenue and paid orders</caption>
            <thead>
              <tr>
                <th scope="col">Date</th>
                <th scope="col" className={styles.numeric}>
                  Revenue
                </th>
                <th scope="col" className={styles.numeric}>
                  Paid orders
                </th>
                {earlier ? (
                  <th scope="col" className={styles.numeric}>
                    Previous period
                  </th>
                ) : null}
              </tr>
            </thead>
            <tbody>
              {daily.map((row, index) => (
                <tr key={row.date}>
                  <th scope="row">{formatCalendarDate(row.date, "full")}</th>
                  <td className={styles.numeric}>{formatMoney(row.revenueMinor, currency)}</td>
                  <td className={styles.numeric}>{row.paidOrders}</td>
                  {earlier ? <td className={styles.numeric}>{formatMoney(earlier[index]!.revenueMinor, currency)}</td> : null}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}
