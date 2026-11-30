"use client";

import { PRODUCT_SORT_LABEL, productSortSchema, type ProductSort } from "@commercehub/contracts";
import { useRouter } from "next/navigation";
import { useId, useState, type ReactNode } from "react";
import styles from "./ShopControls.module.css";

interface SortSelectProps {
  value: ProductSort;
  /** The URL for each sort order, computed on the server from the current filters. */
  hrefs: Record<ProductSort, string>;
}

export function SortSelect({ value, hrefs }: SortSelectProps) {
  const router = useRouter();
  const id = useId();

  return (
    <div className={styles.sort}>
      <label htmlFor={id} className={styles.sortLabel}>
        Sort by
      </label>
      <select
        id={id}
        className={styles.select}
        value={value}
        onChange={(event) => {
          const sort = productSortSchema.safeParse(event.target.value);
          if (sort.success) router.push(hrefs[sort.data]);
        }}
      >
        {productSortSchema.options.map((sort) => (
          <option key={sort} value={sort}>
            {PRODUCT_SORT_LABEL[sort]}
          </option>
        ))}
      </select>
    </div>
  );
}

/**
 * On small screens the filters collapse behind a button; on wide screens they are always
 * visible and the button is hidden (see the CSS), so the open state only matters on mobile.
 */
export function FilterDrawer({ activeCount, children }: { activeCount: number; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const panelId = useId();

  return (
    <div className={styles.drawer}>
      <button
        type="button"
        className={styles.toggle}
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((current) => !current)}
      >
        {open ? "Hide filters" : "Show filters"}
        {activeCount > 0 ? <span className={styles.count}> ({activeCount} applied)</span> : null}
      </button>
      <div id={panelId} className={`${styles.panel} ${open ? styles.panelOpen : ""}`}>
        {children}
      </div>
    </div>
  );
}
