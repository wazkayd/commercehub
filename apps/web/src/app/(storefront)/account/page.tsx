import { formatMoney, orderListSchema } from "@commercehub/contracts";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { SignOutButton } from "@/components/auth/SignOutButton";
import { DateTime, OrderStatusBadge } from "@/components/orders/OrderStatusBadge";
import { PanelSkeleton, StatePanel } from "@/components/ui/StatePanel";
import { serverApiGet } from "@/lib/server/api";
import { getCurrentUser } from "@/lib/server/session";
import styles from "./page.module.css";

export const metadata: Metadata = { title: "Your account" };

export default function AccountPage() {
  return (
    <>
      <h1 className={styles.title}>Your account</h1>
      {/* The session is read at request time, so this part streams in behind the boundary. */}
      <Suspense fallback={<PanelSkeleton label="Loading your account" />}>
        <AccountDetails />
      </Suspense>
    </>
  );
}

async function AccountDetails() {
  const session = await getCurrentUser();

  if (session.status === "anonymous") redirect("/sign-in?next=/account");
  if (session.status !== "authenticated") {
    return (
      <StatePanel title="We could not load your account" actions={<Link href="/account">Try again</Link>}>
        The store is having trouble right now. Your account is safe; please try again in a moment.
      </StatePanel>
    );
  }

  const { user } = session;
  return (
    <div className={styles.layout}>
      <div className={styles.card}>
        <dl className={styles.details}>
          <div>
            <dt>Name</dt>
            <dd>{user.name}</dd>
          </div>
          <div>
            <dt>Email</dt>
            <dd>{user.email}</dd>
          </div>
        </dl>
        <div className={styles.actions}>
          {user.role !== "CUSTOMER" ? (
            <Link href="/admin" className={styles.link}>
              Open merchant workspace
            </Link>
          ) : null}
          <SignOutButton />
        </div>
      </div>

      <section aria-labelledby="orders-title">
        <h2 id="orders-title" className={styles.sectionTitle}>
          Your orders
        </h2>
        <Suspense fallback={<PanelSkeleton label="Loading your orders" />}>
          <OrderHistory />
        </Suspense>
      </section>
    </div>
  );
}

async function OrderHistory() {
  // The API returns only the signed-in customer's own orders.
  const result = await serverApiGet("/orders?pageSize=50", orderListSchema);

  if (!result.ok) {
    return (
      <StatePanel title="We could not load your orders" actions={<Link href="/account">Try again</Link>}>
        Your orders are safe. Please try again in a moment.
      </StatePanel>
    );
  }
  if (result.data.items.length === 0) {
    return (
      <StatePanel title="No orders yet" actions={<Link href="/shop">Browse products</Link>}>
        When you place an order, you can follow it here.
      </StatePanel>
    );
  }

  return (
    <ul className={styles.orders}>
      {result.data.items.map((order) => (
        <li key={order.reference} className={styles.order}>
          <div>
            <Link href={`/orders/${order.reference}`} className={styles.orderLink}>
              Order {order.reference}
            </Link>
            <p className={styles.muted}>
              <DateTime value={order.createdAt} dateOnly /> · {order.firstItemName}
              {order.itemCount > 1 ? ` and ${order.itemCount - 1} more` : ""}
            </p>
          </div>
          <div className={styles.orderMeta}>
            <OrderStatusBadge status={order.status} />
            <span className={styles.amount}>{formatMoney(order.totalMinor, order.currency)}</span>
          </div>
        </li>
      ))}
    </ul>
  );
}
