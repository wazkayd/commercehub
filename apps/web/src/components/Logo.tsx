import Link from "next/link";
import { BagIcon } from "./icons";
import styles from "./Logo.module.css";

interface LogoProps {
  href: string;
  /** Small caption under the wordmark, e.g. "Merchant Portal". */
  caption?: string;
  tone?: "brand" | "inverse";
}

export function Logo({ href, caption, tone = "brand" }: LogoProps) {
  return (
    <Link href={href} className={`${styles.logo} ${tone === "inverse" ? styles.inverse : ""}`}>
      <BagIcon width={26} height={26} />
      <span className={styles.text}>
        <span className={styles.wordmark}>CommerceHub</span>
        {caption ? <span className={styles.caption}>{caption}</span> : null}
      </span>
    </Link>
  );
}
