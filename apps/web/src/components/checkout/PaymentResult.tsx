"use client";

import { verifyPaymentResponseSchema, type VerifyPaymentResponse } from "@commercehub/contracts";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { ApiRequestError, apiRequest } from "@/lib/api-client";
import { useCart } from "../cart/CartProvider";
import { Button } from "../ui/Button";
import { PanelSkeleton, StatePanel } from "../ui/StatePanel";

type View = { kind: "checking" } | { kind: "result"; result: VerifyPaymentResponse } | { kind: "unknown" } | { kind: "error" };

const AUTO_RETRIES = 4;
const RETRY_DELAY_MS = 2_500;

/**
 * Where the payment provider returns the customer. Arriving here says nothing about whether
 * they paid, so this page asks the store's server, which asks the provider. Only that answer
 * is shown.
 */
export function PaymentResult() {
  const reference = useSearchParams().get("reference") ?? "";
  const router = useRouter();
  const { reload } = useCart();
  const [view, setView] = useState<View>({ kind: "checking" });
  /** Incremented by "Check again" to start a fresh round of checks. */
  const [round, setRound] = useState(0);

  useEffect(() => {
    // One self-contained round of checks. If the component unmounts or a new round starts,
    // this one is cancelled, so two rounds can never run side by side or loop.
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let retries = 0;

    async function check() {
      try {
        const result = await apiRequest("/payments/verify", { method: "POST", body: { reference }, schema: verifyPaymentResponseSchema });
        if (cancelled) return;
        if (result.outcome === "paid") {
          await reload(); // the purchased items have left the cart
          if (!cancelled) router.replace(`/orders/${result.orderReference}?placed=1`);
          return;
        }
        // "pending" usually resolves within seconds; look again a few times before asking the customer to.
        if (result.outcome === "pending" && retries < AUTO_RETRIES) {
          retries += 1;
          timer = setTimeout(() => void check(), RETRY_DELAY_MS);
          return;
        }
        setView({ kind: "result", result });
      } catch (error) {
        if (cancelled) return;
        const missing = error instanceof ApiRequestError && (error.code === "NOT_FOUND" || error.code === "VALIDATION_FAILED");
        setView({ kind: missing ? "unknown" : "error" });
      }
    }

    void check();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [reference, round, reload, router]);

  const recheck = () => {
    setView({ kind: "checking" });
    setRound((current) => current + 1);
  };
  if (view.kind === "checking") return <PanelSkeleton label="Confirming your payment" />;

  if (view.kind === "unknown") {
    return (
      <StatePanel headingLevel="h1" title="We could not find that payment" actions={<Link href="/cart">Return to your cart</Link>}>
        The link may be incomplete, or the payment belongs to a different browser or account.
      </StatePanel>
    );
  }

  if (view.kind === "error") {
    return (
      <StatePanel headingLevel="h1" title="We could not confirm your payment yet" actions={<Button variant="secondary" onClick={recheck}>Check again</Button>}>
        This is a connection problem on our side, not a problem with your payment. Please check again in a moment.
      </StatePanel>
    );
  }

  const { outcome, orderReference } = view.result;

  if (outcome === "pending") {
    return (
      <StatePanel
        headingLevel="h1"
        title="Your payment is still being confirmed"
        actions={
          <>
            <Button variant="secondary" onClick={recheck}>
              Check again
            </Button>
            <Link href={`/orders/${orderReference}`}>View order {orderReference}</Link>
          </>
        }
      >
        We have not received confirmation from the payment provider yet. Your order is held for 15 minutes. If you did
        not finish paying, you can return to your cart and try again.
      </StatePanel>
    );
  }

  if (outcome === "review") {
    return (
      <StatePanel headingLevel="h1" title="Your payment needs attention" actions={<Link href={`/orders/${orderReference}`}>View order {orderReference}</Link>}>
        We received a payment but could not complete order {orderReference}. You will be refunded in full. Please quote
        this order number if you contact us.
      </StatePanel>
    );
  }

  return (
    <StatePanel headingLevel="h1" title="Your payment was not completed" actions={<Link href="/cart">Return to your cart</Link>}>
      You have not been charged, and order {orderReference} has been cancelled. Your items are still in your cart if
      you would like to try again.
    </StatePanel>
  );
}
