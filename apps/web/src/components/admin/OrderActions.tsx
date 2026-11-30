"use client";

import {
  ORDER_STATUS_LABEL,
  TRANSITION_ACTION_LABEL,
  adminOrderResponseSchema,
  orderTransitionSchema,
  type OrderStatus,
} from "@commercehub/contracts";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { ApiRequestError, apiRequest } from "@/lib/api-client";
import { Alert } from "../ui/Alert";
import { Button } from "../ui/Button";
import { TextAreaField } from "../ui/FormFields";
import { TextField } from "../ui/TextField";
import styles from "./admin.module.css";

interface OrderActionsProps {
  reference: string;
  /** The moves the server says are open right now. */
  allowedTransitions: OrderStatus[];
}

/**
 * The merchant's next steps for an order. Only moves the server listed are offered, and the
 * server checks again when one is submitted, so a stale screen cannot force an invalid change.
 */
export function OrderActions({ reference, allowedTransitions }: OrderActionsProps) {
  const router = useRouter();
  const [selected, setSelected] = useState<OrderStatus | null>(null);
  const [pending, setPending] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [done, setDone] = useState<string | null>(null);

  if (allowedTransitions.length === 0) {
    return <p className={styles.muted}>No further action is available for this order.</p>;
  }

  function choose(status: OrderStatus) {
    setSelected(status);
    setFormError(null);
    setFieldErrors({});
    setDone(null);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected || pending) return;

    const values = Object.fromEntries(new FormData(event.currentTarget));
    const parsed = orderTransitionSchema.safeParse({ status: selected, note: values.note, trackingNumber: values.trackingNumber });
    if (!parsed.success) {
      const errors: Record<string, string> = {};
      for (const issue of parsed.error.issues) errors[issue.path.join(".")] ??= issue.message;
      setFieldErrors(errors);
      return;
    }

    setPending(true);
    setFormError(null);
    setFieldErrors({});
    try {
      await apiRequest(`/admin/orders/${reference}/status`, { method: "POST", body: parsed.data, schema: adminOrderResponseSchema });
      setDone(`Order is now ${ORDER_STATUS_LABEL[selected].toLowerCase()}.`);
      setSelected(null);
      router.refresh();
    } catch (error) {
      if (error instanceof ApiRequestError) {
        setFieldErrors(error.fieldErrors());
        setFormError(error.issues.length > 0 ? null : error.message);
        // Someone else may have moved the order; show its real state.
        if (error.code === "CONFLICT") router.refresh();
      } else {
        setFormError("Something went wrong. Please try again.");
      }
    } finally {
      setPending(false);
    }
  }

  const cancelling = selected === "CANCELLED";

  return (
    <div className={styles.stack}>
      {done ? <Alert tone="success">{done}</Alert> : null}

      {selected === null ? (
        <div className={styles.actions}>
          {allowedTransitions.map((status) => (
            <Button key={status} variant={status === "CANCELLED" ? "secondary" : "primary"} onClick={() => choose(status)}>
              {TRANSITION_ACTION_LABEL[status] ?? ORDER_STATUS_LABEL[status]}
            </Button>
          ))}
        </div>
      ) : (
        <form onSubmit={handleSubmit} noValidate className={styles.stack}>
          <h3 className={styles.legend}>{TRANSITION_ACTION_LABEL[selected] ?? ORDER_STATUS_LABEL[selected]}</h3>
          {formError ? <Alert tone="danger">{formError}</Alert> : null}
          {cancelling ? (
            <Alert tone="warning">
              The customer has paid. Cancelling returns the items to stock and marks the payment as needing a refund,
              which you must issue yourself. This cannot be undone.
            </Alert>
          ) : null}

          {selected === "SHIPPED" ? (
            <TextField
              label="Tracking number"
              name="trackingNumber"
              hint="Optional. Shown to the customer."
              autoComplete="off"
              error={fieldErrors.trackingNumber}
            />
          ) : null}
          <TextAreaField
            label={cancelling ? "Reason for cancelling" : "Internal note"}
            name="note"
            rows={3}
            hint={cancelling ? "Required. Kept in the order history; not shown to the customer." : "Optional. Not shown to the customer."}
            error={fieldErrors.note}
          />

          <div className={styles.actions}>
            <Button type="submit" pending={pending}>
              {cancelling ? "Cancel this order" : "Confirm"}
            </Button>
            <Button variant="secondary" onClick={() => setSelected(null)} disabled={pending}>
              Back
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}
