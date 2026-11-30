import { ORDER_STATUS_LABEL, PAYMENT_STATUS_LABEL, type OrderStatus, type PaymentStatus } from "@commercehub/contracts";
import styles from "./OrderStatusBadge.module.css";

const ORDER_TONE: Record<OrderStatus, string | undefined> = {
  PENDING_PAYMENT: styles.warning,
  PAID: styles.info,
  PROCESSING: styles.info,
  SHIPPED: styles.info,
  DELIVERED: styles.success,
  CANCELLED: styles.neutral,
};

const PAYMENT_TONE: Record<PaymentStatus, string | undefined> = {
  INITIALIZED: styles.warning,
  SUCCEEDED: styles.success,
  FAILED: styles.neutral,
  REFUND_DUE: styles.danger,
};

/** Status is always written out; colour only reinforces it. */
export function OrderStatusBadge({ status }: { status: OrderStatus }) {
  return <span className={`${styles.badge} ${ORDER_TONE[status] ?? ""}`}>{ORDER_STATUS_LABEL[status]}</span>;
}

export function PaymentStatusBadge({ status }: { status: PaymentStatus }) {
  return <span className={`${styles.badge} ${PAYMENT_TONE[status] ?? ""}`}>{PAYMENT_STATUS_LABEL[status]}</span>;
}

const DATE_TIME = new Intl.DateTimeFormat("en-NG", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Lagos" });
const DATE = new Intl.DateTimeFormat("en-NG", { dateStyle: "medium", timeZone: "Africa/Lagos" });

/** A timestamp in the store's time zone, machine-readable for assistive tech and search. */
export function DateTime({ value, dateOnly = false }: { value: string; dateOnly?: boolean }) {
  return <time dateTime={value}>{(dateOnly ? DATE : DATE_TIME).format(new Date(value))}</time>;
}
