"use client";

import { formatMoney, simulatedOutcomeResponseSchema, simulatedPaymentSchema } from "@commercehub/contracts";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import type { z } from "zod";
import { apiRequest } from "@/lib/api-client";
import { Alert } from "../ui/Alert";
import { Button } from "../ui/Button";
import { PanelSkeleton, StatePanel } from "../ui/StatePanel";
import styles from "./SimulatedPayment.module.css";

type Payment = z.infer<typeof simulatedPaymentSchema>;

/**
 * Stands in for the payment provider's hosted page when no Paystack key is configured.
 * It only records which outcome was chosen and sends the browser back to the store;
 * the store then confirms the result with the provider on the server, as it would for real.
 */
export function SimulatedPayment() {
  const reference = useSearchParams().get("reference") ?? "";
  const [payment, setPayment] = useState<Payment | "missing" | null>(null);
  const [choosing, setChoosing] = useState<"success" | "failure" | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    apiRequest(`/simulated-payments/${encodeURIComponent(reference)}`, { schema: simulatedPaymentSchema })
      .then((result) => !cancelled && setPayment(result))
      .catch(() => !cancelled && setPayment("missing"));
    return () => {
      cancelled = true;
    };
  }, [reference]);

  async function choose(outcome: "success" | "failure") {
    setChoosing(outcome);
    setError(null);
    try {
      const { redirectUrl } = await apiRequest(`/simulated-payments/${encodeURIComponent(reference)}`, {
        method: "POST",
        body: { outcome },
        schema: simulatedOutcomeResponseSchema,
      });
      window.location.assign(redirectUrl);
    } catch {
      setChoosing(null);
      setError("Could not record your choice. Please try again.");
    }
  }

  if (payment === null) return <PanelSkeleton label="Loading the payment" />;
  if (payment === "missing") {
    return (
      <StatePanel headingLevel="h1" title="This payment is no longer available" actions={<Link href="/cart">Return to your cart</Link>}>
        It may have expired. You have not been charged.
      </StatePanel>
    );
  }

  return (
    <div className={styles.card}>
      <p className={styles.banner}>Simulated payment page · No real money is taken</p>
      <h1 className={styles.title}>Pay {formatMoney(payment.amountMinor, payment.currency)}</h1>
      <dl className={styles.details}>
        <div>
          <dt>Paying as</dt>
          <dd>{payment.email}</dd>
        </div>
        <div>
          <dt>Reference</dt>
          <dd>{payment.reference}</dd>
        </div>
      </dl>
      <p className={styles.text}>
        Choose how this test payment should end. With a Paystack test key configured, customers see Paystack&apos;s own
        page here instead.
      </p>
      {error ? <Alert tone="danger">{error}</Alert> : null}
      <div className={styles.actions}>
        <Button onClick={() => void choose("success")} pending={choosing === "success"} disabled={choosing !== null} fullWidth>
          Approve payment
        </Button>
        <Button
          variant="secondary"
          onClick={() => void choose("failure")}
          pending={choosing === "failure"}
          disabled={choosing !== null}
          fullWidth
        >
          Decline payment
        </Button>
      </div>
    </div>
  );
}
