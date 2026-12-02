import { formatMoney, storeInfoSchema } from "@commercehub/contracts";
import type { Metadata } from "next";
import { Suspense } from "react";
import { AccountSettings } from "@/components/admin/AccountSettings";
import { LoadFailure, PageHeader } from "@/components/admin/AdminPage";
import styles from "@/components/admin/panels.module.css";
import { PanelSkeleton } from "@/components/ui/StatePanel";
import { serverApiGet } from "@/lib/server/api";
import { getAdminSession } from "@/lib/server/session";

export const metadata: Metadata = { title: "Settings" };
export const instant = false;

export default function SettingsPage() {
  return (
    <>
      <PageHeader title="Settings" />
      <Suspense fallback={<PanelSkeleton label="Loading settings" />}>
        <Settings />
      </Suspense>
    </>
  );
}

const PAYMENT_MODE = {
  simulated: "Simulated payments. A stand-in payment page approves or declines; no money moves and nothing leaves this server.",
  paystack_test: "Paystack test mode. Payments use Paystack's test cards; no real money is taken.",
} as const;

async function Settings() {
  const [session, store] = await Promise.all([getAdminSession(), serverApiGet("/admin/settings/store", storeInfoSchema)]);
  if (session.status !== "authenticated") return <LoadFailure reason="unauthenticated" retryHref="/admin/settings" what="page" />;
  if (!store.ok) return <LoadFailure reason={store.reason} retryHref="/admin/settings" what="page" />;

  const info = store.data;
  const money = (minor: number) => formatMoney(minor, info.currency).replace(/\.00$/, "");

  return (
    <div className={styles.page}>
      <AccountSettings name={session.user.name} email={session.user.email} />

      <section className={styles.card} aria-labelledby="store-title">
        <h2 id="store-title" className={styles.cardTitle}>
          Store configuration
        </h2>
        <p className={styles.muted}>
          These are set where the store is deployed, not on this page, so they cannot be changed by accident while the store is
          trading.
        </p>
        <dl className={styles.definition}>
          <dt>Currency</dt>
          <dd>{info.currency}</dd>
          <dt>Time zone</dt>
          <dd>{info.timeZone}</dd>
          <dt>Payments</dt>
          <dd>{PAYMENT_MODE[info.paymentMode]}</dd>
          <dt>Time to pay</dt>
          <dd>{info.paymentWindowMinutes} minutes. After that an unpaid order is cancelled and its stock released.</dd>
          {info.delivery.map((option) => (
            <div key={option.label} style={{ display: "contents" }}>
              <dt>{option.label}</dt>
              <dd>
                {money(option.feeMinor)}, {option.estimate}
                {option.freeFromMinor !== null ? `. Free on orders of ${money(option.freeFromMinor)} or more` : ""}
              </dd>
            </div>
          ))}
        </dl>
      </section>
    </div>
  );
}
