import type { RatingSummary } from "@commercehub/contracts";
import styles from "./Stars.module.css";

interface StarsProps {
  /** Rating from 0 to 5; fractions fill the last star partially. */
  value: number;
  size?: "small" | "medium";
}

const STAR_PATH = "M12 2.5l2.9 6.1 6.6.9-4.8 4.6 1.2 6.6L12 17.6l-5.9 3.1 1.2-6.6L2.5 9.5l6.6-.9L12 2.5z";

/** Five stars with a proportional fill. Decorative: pair it with text that states the number. */
export function Stars({ value, size = "medium" }: StarsProps) {
  const percent = Math.max(0, Math.min(100, (value / 5) * 100));
  const stars = (className: string | undefined) => (
    <span className={className}>
      {Array.from({ length: 5 }, (_, index) => (
        <svg key={index} viewBox="0 0 24 24" className={styles.star} focusable="false">
          <path d={STAR_PATH} />
        </svg>
      ))}
    </span>
  );

  return (
    <span className={`${styles.stars} ${size === "small" ? styles.small : ""}`} aria-hidden="true">
      {stars(styles.track)}
      <span className={styles.fill} style={{ width: `${percent}%` }}>
        {stars(styles.filled)}
      </span>
    </span>
  );
}

/** "★★★★☆ 4.2 (18)" with the same information in words for screen readers. */
export function RatingLine({
  rating,
  size = "medium",
  verbose = false,
}: {
  rating: RatingSummary;
  size?: "small" | "medium";
  /** Writes "(18 reviews)" instead of "(18)", where there is room. */
  verbose?: boolean;
}) {
  const reviews = rating.count === 1 ? "1 review" : `${rating.count} reviews`;
  return (
    <span className={`${styles.line} ${size === "small" ? styles.lineSmall : ""}`}>
      <Stars value={rating.average} size={size} />
      <span className="visually-hidden">
        Rated {rating.average.toFixed(1)} out of 5 from {reviews}
      </span>
      <span aria-hidden="true">
        <span className={styles.average}>{rating.average.toFixed(1)}</span>{" "}
        <span className={styles.count}>({verbose ? reviews : rating.count})</span>
      </span>
    </span>
  );
}
