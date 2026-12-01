import { PRODUCT_STATUS_LABEL, type ProductStatus } from "@commercehub/contracts";
import Link from "next/link";
import type { ReactNode } from "react";
import { StatePanel } from "../ui/StatePanel";
import { AdminTopControls } from "./AdminTopControls";
import styles from "./admin.module.css";

interface PageHeaderProps {
  title: string;
  /** Optional link back to the parent list. */
  back?: { href: string; label: string };
  actions?: ReactNode;
}

export function PageHeader({ title, back, actions }: PageHeaderProps) {
  return (
    <div>
      {back ? (
        <Link href={back.href} className={styles.backLink}>
          ← {back.label}
        </Link>
      ) : null}
      <div className={styles.header}>
        <h1 className={styles.title}>{title}</h1>
        <div className={styles.headerEnd}>
          {actions ? <div className={styles.actions}>{actions}</div> : null}
          <AdminTopControls />
        </div>
      </div>
    </div>
  );
}

const STATUS_CLASS: Record<ProductStatus, string | undefined> = {
  ACTIVE: styles.badgeSuccess,
  DRAFT: styles.badgeWarning,
  ARCHIVED: styles.badgeNeutral,
};

export function ProductStatusBadge({ status }: { status: ProductStatus }) {
  return <span className={`${styles.badge} ${STATUS_CLASS[status] ?? ""}`}>{PRODUCT_STATUS_LABEL[status]}</span>;
}

/** What an admin page shows when its data could not be loaded. */
export function LoadFailure({ reason, retryHref, what }: { reason: string; retryHref: string; what: string }) {
  if (reason === "not_found") {
    return (
      <StatePanel title={`This ${what} does not exist`} actions={<Link href={retryHref}>Back to the list</Link>}>
        It may have been removed, or the link may be wrong.
      </StatePanel>
    );
  }
  if (reason === "unauthenticated" || reason === "forbidden") {
    return (
      <StatePanel title="Your session has ended" actions={<Link href="/sign-in?next=/admin">Sign in again</Link>}>
        Sign in with an administrator account to continue.
      </StatePanel>
    );
  }
  return (
    <StatePanel title={`We could not load this ${what}`} actions={<Link href={retryHref}>Try again</Link>}>
      The store service is not responding. Nothing has been lost; please try again in a moment.
    </StatePanel>
  );
}
