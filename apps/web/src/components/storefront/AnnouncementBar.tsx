"use client";

import { DELIVERY_OPTIONS, formatMoney } from "@commercehub/contracts";
import Link from "next/link";
import { useState } from "react";
import { ChevronLeftIcon, ChevronRightIcon, PercentTagIcon } from "../icons";
import styles from "./AnnouncementBar.module.css";

const freeFrom = DELIVERY_OPTIONS.STANDARD.freeFromMinor;

/** Each set is shown together. The delivery threshold comes from the same constant checkout uses. */
const MESSAGES: Array<Array<{ text: string; href: string }>> = [
  [
    { text: "New Season Sale: up to 25% off selected items", href: "/shop?sale=true" },
    ...(freeFrom ? [{ text: `Free delivery on orders over ${formatMoney(freeFrom, "NGN").replace(/.00$/, "")}`, href: "/shop" }] : []),
  ],
  [
    { text: "Just in: see this month’s new arrivals", href: "/shop?sort=newest" },
    { text: "Easy returns within 30 days", href: "/shop" },
  ],
];

/**
 * The strip above the header. It never moves on its own, so there is nothing to pause:
 * the arrows are the only way to change the message.
 */
export function AnnouncementBar() {
  const [index, setIndex] = useState(0);
  const step = (change: number) => setIndex((current) => (current + change + MESSAGES.length) % MESSAGES.length);

  return (
    <section aria-label="Store announcements" className={styles.bar}>
      <button type="button" className={styles.arrow} onClick={() => step(-1)} aria-label="Previous announcement">
        <ChevronLeftIcon width={16} height={16} />
      </button>
      <p className={styles.messages} aria-live="polite">
        <PercentTagIcon width={16} height={16} className={styles.icon} />
        {MESSAGES[index]!.map((message, position) => (
          <span key={message.text} className={position > 0 ? styles.second : undefined}>
            <Link href={message.href} className={styles.link}>
              {message.text}
            </Link>
          </span>
        ))}
      </p>
      <button type="button" className={styles.arrow} onClick={() => step(1)} aria-label="Next announcement">
        <ChevronRightIcon width={16} height={16} />
      </button>
    </section>
  );
}
