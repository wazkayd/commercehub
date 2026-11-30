import { discountPercent, formatMoney } from "@commercehub/contracts";
import styles from "./Price.module.css";

interface PriceProps {
  priceMinor: number;
  compareAtPriceMinor: number | null;
  currency: string;
  /** Prefixes "From" when versions have different prices. */
  from?: boolean;
  size?: "card" | "detail";
}

export function Price({ priceMinor, compareAtPriceMinor, currency, from = false, size = "card" }: PriceProps) {
  const discount = discountPercent(priceMinor, compareAtPriceMinor);

  return (
    <p className={`${styles.price} ${size === "detail" ? styles.detail : ""}`}>
      {from ? <span className={styles.from}>From </span> : null}
      {/* Screen readers hear which number is the current price and which is the old one. */}
      <span className="visually-hidden">{discount ? "Sale price " : "Price "}</span>
      <span className={styles.current}>{formatMoney(priceMinor, currency)}</span>
      {discount && compareAtPriceMinor !== null ? (
        <>
          <span className="visually-hidden">, was </span>
          <s className={styles.compare}>{formatMoney(compareAtPriceMinor, currency)}</s>
          <span className={styles.discount}>
            <span aria-hidden="true">−</span>
            <span className="visually-hidden">, </span>
            {discount}%<span className="visually-hidden"> off</span>
          </span>
        </>
      ) : null}
    </p>
  );
}
