import { DELIVERY_OPTIONS, ORDER_STATUS_LABEL, adminOrderResponseSchema, formatMoney } from "@commercehub/contracts";
import type { Metadata } from "next";
import { Suspense } from "react";
import { LoadFailure, PageHeader } from "@/components/admin/AdminPage";
import styles from "@/components/admin/admin.module.css";
import detail from "@/components/admin/detail.module.css";
import { OrderActions } from "@/components/admin/OrderActions";
import { DateTime, OrderStatusBadge, PaymentStatusBadge } from "@/components/orders/OrderStatusBadge";
import { Alert } from "@/components/ui/Alert";
import { PanelSkeleton } from "@/components/ui/StatePanel";
import { serverApiGet } from "@/lib/server/api";

export const metadata: Metadata = { title: "Order" };
export const instant = false;

interface OrderPageProps {
  params: Promise<{ reference: string }>;
}

const BACK = { href: "/admin/orders", label: "Orders" };

export default function AdminOrderPage({ params }: OrderPageProps) {
  return (
    <Suspense
      fallback={
        <>
          <PageHeader title="Order" back={BACK} />
          <PanelSkeleton label="Loading the order" />
        </>
      }
    >
      <OrderDetail params={params} />
    </Suspense>
  );
}

/** Plain-language meaning of the internal reason codes stored with a payment. */
const FAILURE_REASON: Record<string, string> = {
  amount_mismatch: "The amount paid did not match the order total.",
  paid_after_expiry_stock_gone: "Payment arrived after the order expired and the stock had been sold.",
  cancelled_by_merchant: "The order was cancelled after payment.",
  provider_unavailable: "The payment provider could not be reached when the order was placed.",
  expired: "The customer did not complete payment in time.",
};

async function OrderDetail({ params }: OrderPageProps) {
  const { reference } = await params;
  const result = await serverApiGet(`/admin/orders/${encodeURIComponent(reference)}`, adminOrderResponseSchema);
  if (!result.ok) {
    return (
      <>
        <PageHeader title="Order" back={BACK} />
        <LoadFailure reason={result.reason} retryHref="/admin/orders" what="order" />
      </>
    );
  }

  const { order } = result.data;
  const delivery = DELIVERY_OPTIONS[order.deliveryMethod];
  const { payment } = order;

  return (
    <>
      <PageHeader title={`Order ${order.reference}`} back={BACK} actions={<OrderStatusBadge status={order.status} />} />

      <div className={styles.stackLarge}>
        {payment?.status === "REFUND_DUE" ? (
          <Alert tone="danger">
            A refund of {formatMoney(payment.amountMinor, order.currency)} is owed to this customer.{" "}
            {FAILURE_REASON[payment.failureReason ?? ""] ?? ""} Issue it from your payment provider&apos;s dashboard.
          </Alert>
        ) : null}

        <div className={styles.split}>
          <div className={styles.stackLarge}>
            <section className={styles.card} aria-labelledby="items-title">
              <h2 id="items-title" className={styles.cardTitle}>
                Items
              </h2>
              {/* What was bought, as recorded at checkout. Later catalogue edits do not change it. */}
              <div className={styles.tableWrap}>
                <table className={styles.table}>
                  <thead>
                    <tr>
                      <th scope="col">Product</th>
                      <th scope="col">SKU</th>
                      <th scope="col" className={styles.numeric}>
                        Unit price
                      </th>
                      <th scope="col" className={styles.numeric}>
                        Qty
                      </th>
                      <th scope="col" className={styles.numeric}>
                        Total
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {order.items.map((item) => (
                      <tr key={item.sku}>
                        <td data-label="Product">
                          {item.productName}
                          {item.optionValue ? (
                            <span className={styles.muted}>
                              {" "}
                              ({item.optionName}: {item.optionValue})
                            </span>
                          ) : null}
                        </td>
                        <td data-label="SKU">{item.sku}</td>
                        <td data-label="Unit price" className={styles.numeric}>
                          {formatMoney(item.unitPriceMinor, order.currency)}
                        </td>
                        <td data-label="Qty" className={styles.numeric}>
                          {item.quantity}
                        </td>
                        <td data-label="Total" className={styles.numeric}>
                          {formatMoney(item.lineTotalMinor, order.currency)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <dl className={detail.summaryRows}>
                <div>
                  <dt>Subtotal</dt>
                  <dd>{formatMoney(order.subtotalMinor, order.currency)}</dd>
                </div>
    {order.discountMinor > 0 ? (
              <div>
                <dt>Discount{order.discountCode ? ` (${order.discountCode})` : ""}</dt>
                <dd>−{formatMoney(order.discountMinor, order.currency)}</dd>
              </div>
            ) : null}
                <div>
                  <dt>{delivery.label}</dt>
                  <dd>{order.deliveryMinor === 0 ? "Free" : formatMoney(order.deliveryMinor, order.currency)}</dd>
                </div>
                <div className={detail.summaryTotal}>
                  <dt>Total</dt>
                  <dd>{formatMoney(order.totalMinor, order.currency)}</dd>
                </div>
              </dl>
            </section>

            <section className={styles.card} aria-labelledby="history-title">
              <h2 id="history-title" className={styles.cardTitle}>
                History
              </h2>
              <ol className={detail.history}>
                {order.history.map((entry, index) => (
                  <li key={`${entry.at}-${index}`}>
                    <p>
                      <strong>{ORDER_STATUS_LABEL[entry.toStatus]}</strong>
                      <span className={styles.muted}>
                        {" "}
                        · <DateTime value={entry.at} /> · {entry.actorName ?? "System"}
                      </span>
                    </p>
                    {entry.note ? <p className={styles.muted}>{entry.note}</p> : null}
                  </li>
                ))}
              </ol>
            </section>
          </div>

          <div className={styles.stackLarge}>
            <section className={styles.card} aria-labelledby="actions-title">
              <h2 id="actions-title" className={styles.cardTitle}>
                Next step
              </h2>
              <OrderActions reference={order.reference} allowedTransitions={order.allowedTransitions} />
            </section>

            <section className={styles.card} aria-labelledby="customer-title">
              <h2 id="customer-title" className={styles.cardTitle}>
                Customer and delivery
              </h2>
              <address className={detail.address}>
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
                <br />
                {order.email}
              </address>
              <p className={styles.muted}>
                {order.hasAccount ? "Registered customer" : "Guest checkout"} · {delivery.label}
                {order.trackingNumber ? ` · Tracking ${order.trackingNumber}` : ""}
              </p>
            </section>

            <section className={styles.card} aria-labelledby="payment-title">
              <h2 id="payment-title" className={styles.cardTitle}>
                Payment
              </h2>
              {payment ? (
                <dl className={detail.summaryRows}>
                  <div>
                    <dt>Status</dt>
                    <dd>
                      <PaymentStatusBadge status={payment.status} />
                    </dd>
                  </div>
                  <div>
                    <dt>Amount</dt>
                    <dd>{formatMoney(payment.amountMinor, order.currency)}</dd>
                  </div>
                  <div>
                    <dt>Provider</dt>
                    <dd>{payment.provider}</dd>
                  </div>
                  <div>
                    <dt>Reference</dt>
                    <dd className={detail.breakable}>{payment.reference}</dd>
                  </div>
                  {payment.settledAt ? (
                    <div>
                      <dt>Settled</dt>
                      <dd>
                        <DateTime value={payment.settledAt} />
                      </dd>
                    </div>
                  ) : null}
                </dl>
              ) : (
                <p className={styles.muted}>No payment was started for this order.</p>
              )}
              {payment?.failureReason && payment.status !== "REFUND_DUE" ? (
                <p className={styles.muted}>{FAILURE_REASON[payment.failureReason] ?? payment.failureReason}</p>
              ) : null}
              {order.paymentEvents.length > 0 ? (
                <>
                  <h3 className={styles.legend}>Provider notifications</h3>
                  <ul className={detail.history}>
                    {order.paymentEvents.map((event, index) => (
                      <li key={`${event.receivedAt}-${index}`}>
                        {event.type}
                        <span className={styles.muted}>
                          {" "}
                          · {event.outcome} · <DateTime value={event.receivedAt} />
                        </span>
                      </li>
                    ))}
                  </ul>
                </>
              ) : null}
            </section>
          </div>
        </div>
      </div>
    </>
  );
}
