import {
  DELIVERY_OPTIONS,
  ORDER_STATUS_LABEL,
  formatMoney,
  orderResponseSchema,
  type Order,
  type OrderStatus,
} from "@commercehub/contracts";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { DateTime } from "@/components/orders/OrderStatusBadge";
import { Breadcrumbs } from "@/components/storefront/Breadcrumbs";
import { Alert } from "@/components/ui/Alert";
import { PanelSkeleton, StatePanel } from "@/components/ui/StatePanel";
import { serverApiGet } from "@/lib/server/api";
import styles from "./page.module.css";

export const metadata: Metadata = {
  title: "Your order",
  robots: { index: false, follow: false },
};

interface OrderPageProps {
  params: Promise<{ reference: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default function OrderPage(props: OrderPageProps) {
  return (
    <Suspense fallback={<PanelSkeleton label="Loading your order" />}>
      <OrderDetails {...props} />
    </Suspense>
  );
}

const STATUS_TONE: Record<OrderStatus, string | undefined> = {
  PENDING_PAYMENT: styles.warning,
  PAID: styles.success,
  PROCESSING: styles.success,
  SHIPPED: styles.success,
  DELIVERED: styles.success,
  CANCELLED: styles.neutral,
};

/** One sentence telling the customer where things stand and what, if anything, to expect next. */
function nextStep(order: Order): string {
  switch (order.status) {
    case "PENDING_PAYMENT":
      return "We are waiting for your payment to be confirmed. Your items are held for 15 minutes.";
    case "PAID":
      return "Payment received. We are getting your order ready and will update this page as it moves.";
    case "PROCESSING":
      return "Your order is being packed.";
    case "SHIPPED":
      return "Your order is on its way.";
    case "DELIVERED":
      return "Your order has been delivered.";
    case "CANCELLED":
      return "This order was cancelled and no payment was kept.";
  }
}

async function OrderDetails({ params, searchParams }: OrderPageProps) {
  const [{ reference }, query] = await Promise.all([params, searchParams]);
  // The API returns the order only to the account or browser that placed it.
  const result = await serverApiGet(`/orders/${encodeURIComponent(reference)}`, orderResponseSchema);

  if (!result.ok) {
    return result.reason === "unavailable" ? (
      <StatePanel headingLevel="h1" title="We could not load this order" actions={<Link href={`/orders/${reference}`}>Try again</Link>}>
        The store is having trouble right now. Your order is safe; please try again in a moment.
      </StatePanel>
    ) : (
      <StatePanel headingLevel="h1" title="We could not find that order" actions={<Link href="/sign-in?next=/account">Sign in</Link>}>
        Orders can be viewed from the account or the browser that placed them. If you ordered while signed in, sign
        in to see it.
      </StatePanel>
    );
  }

  const { order } = result.data;
  const justPlaced = Boolean(query.placed) && order.status !== "CANCELLED" && order.status !== "PENDING_PAYMENT";
  const delivery = DELIVERY_OPTIONS[order.deliveryMethod];

  return (
    <>
      <Breadcrumbs items={[{ label: "Home", href: "/" }, { label: `Order ${order.reference}` }]} />

      {justPlaced ? (
        <div className={styles.confirmation}>
          {/* No email is sent yet, so nothing here promises one. */}
          <Alert tone="success">Thank you. Your payment was received and your order is confirmed.</Alert>
        </div>
      ) : null}

      <div className={styles.header}>
        <div>
          <h1 className={styles.title}>Order {order.reference}</h1>
          <p className={styles.muted}>
            Placed on{" "}
            <time dateTime={order.createdAt}>
              {new Intl.DateTimeFormat("en-NG", { dateStyle: "long", timeStyle: "short", timeZone: "Africa/Lagos" }).format(
                new Date(order.createdAt),
              )}
            </time>
          </p>
        </div>
        <span className={`${styles.badge} ${STATUS_TONE[order.status] ?? ""}`}>{ORDER_STATUS_LABEL[order.status]}</span>
      </div>
      <p className={styles.next}>{nextStep(order)}</p>

      {order.timeline.length > 1 ? (
        <section aria-labelledby="progress-title" className={styles.progress}>
          <h2 id="progress-title" className="visually-hidden">
            Order progress
          </h2>
          <ol className={styles.timeline}>
            {order.timeline.map((entry, index) => (
              <li
                key={`${entry.status}-${entry.at}`}
                className={styles.timelineItem}
                aria-current={index === order.timeline.length - 1 ? "step" : undefined}
              >
                <span className={styles.timelineStatus}>{ORDER_STATUS_LABEL[entry.status]}</span>
                <span className={styles.muted}>
                  <DateTime value={entry.at} />
                </span>
              </li>
            ))}
          </ol>
        </section>
      ) : null}

      <div className={styles.layout}>
        <section className={styles.card} aria-labelledby="items-title">
          <h2 id="items-title" className={styles.cardTitle}>
            Items
          </h2>
          <ul className={styles.items}>
            {order.items.map((item) => (
              <li key={item.sku} className={styles.item}>
                <div>
                  <p className={styles.itemName}>{item.productName}</p>
                  <p className={styles.muted}>
                    {item.optionValue ? `${item.optionName}: ${item.optionValue} · ` : ""}
                    {item.quantity} × {formatMoney(item.unitPriceMinor, order.currency)}
                  </p>
                </div>
                <p className={styles.amount}>{formatMoney(item.lineTotalMinor, order.currency)}</p>
              </li>
            ))}
          </ul>
          <dl className={styles.totals}>
            <div className={styles.row}>
              <dt>Subtotal</dt>
              <dd>{formatMoney(order.subtotalMinor, order.currency)}</dd>
            </div>
{order.discountMinor > 0 ? (
              <div className={styles.row}>
                <dt>Discount{order.discountCode ? ` (${order.discountCode})` : ""}</dt>
                <dd>−{formatMoney(order.discountMinor, order.currency)}</dd>
              </div>
            ) : null}
            <div className={styles.row}>
              <dt>{delivery.label}</dt>
              <dd>{order.deliveryMinor === 0 ? "Free" : formatMoney(order.deliveryMinor, order.currency)}</dd>
            </div>
            <div className={`${styles.row} ${styles.total}`}>
              <dt>Total</dt>
              <dd>{formatMoney(order.totalMinor, order.currency)}</dd>
            </div>
          </dl>
        </section>

        <section className={styles.card} aria-labelledby="delivery-title">
          <h2 id="delivery-title" className={styles.cardTitle}>
            Delivery
          </h2>
          <address className={styles.address}>
            {order.shipping.name}
            <br />
            {order.shipping.line1}
            {order.shipping.line2 ? (
              <>
                <br />
                {order.shipping.line2}
              </>
            ) : null}
            <br />
            {order.shipping.city}, {order.shipping.state}
            <br />
            {order.shipping.phone}
          </address>
          <p className={styles.muted}>
            {delivery.label}, {delivery.estimate}
          </p>
          {order.trackingNumber ? (
            <p>
              <span className={styles.muted}>Tracking number</span>
              <br />
              <strong>{order.trackingNumber}</strong>
            </p>
          ) : null}
          <Link href="/shop" className={styles.link}>
            Continue shopping
          </Link>
        </section>
      </div>
    </>
  );
}
