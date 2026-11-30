import type { ReactNode } from "react";
import styles from "./StatePanel.module.css";

interface StatePanelProps {
  title: string;
  children: ReactNode;
  /** Links or buttons that let the visitor move on. */
  actions?: ReactNode;
  headingLevel?: "h1" | "h2";
}

/** Shared layout for empty, error and permission-denied states. */
export function StatePanel({ title, children, actions, headingLevel: Heading = "h2" }: StatePanelProps) {
  return (
    <div className={styles.panel}>
      <Heading className={styles.title}>{title}</Heading>
      <p className={styles.text}>{children}</p>
      {actions ? <div className={styles.actions}>{actions}</div> : null}
    </div>
  );
}

export function PanelSkeleton({ label }: { label: string }) {
  return (
    <div className={styles.panel} role="status" aria-live="polite">
      <span className="visually-hidden">{label}</span>
      <span className={`${styles.bar} ${styles.barShort}`} aria-hidden="true" />
      <span className={styles.bar} aria-hidden="true" />
      <span className={`${styles.bar} ${styles.barMedium}`} aria-hidden="true" />
    </div>
  );
}
