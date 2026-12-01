"use client";

import { useRouter } from "next/navigation";
import { useId } from "react";
import styles from "./RangeSelect.module.css";

interface RangeSelectProps {
  value: number;
  options: number[];
  defaultValue: number;
  /** The page whose `days` parameter this sets. */
  basePath?: string;
}

/** Chooses the reporting period. The choice lives in the URL, so it can be shared and survives a reload. */
export function RangeSelect({ value, options, defaultValue, basePath = "/admin" }: RangeSelectProps) {
  const router = useRouter();
  const id = useId();
  return (
    <span className={styles.wrap}>
      <label htmlFor={id} className="visually-hidden">
        Reporting period
      </label>
      <select
        id={id}
        className={styles.select}
        value={value}
        onChange={(event) => {
          const days = Number(event.target.value);
          router.push(days === defaultValue ? basePath : `${basePath}?days=${days}`);
        }}
      >
        {options.map((days) => (
          <option key={days} value={days}>
            Last {days} Days
          </option>
        ))}
      </select>
    </span>
  );
}
