import type { Metadata } from "next";
import styles from "./page.module.css";

export const metadata: Metadata = { title: "Overview" };

// Admin pages render only after the access check in the layout, so they are never instant.
// Every page under /admin needs this line (see the layout).
export const instant = false;

export default function AdminOverviewPage() {
  return (
    <>
      <h1 className={styles.title}>Overview</h1>
      <div className={styles.empty}>
        <h2 className={styles.emptyTitle}>No store activity yet</h2>
        <p className={styles.emptyText}>
          Sales, orders and low-stock alerts will appear here once the store has products and orders.
        </p>
      </div>
    </>
  );
}
