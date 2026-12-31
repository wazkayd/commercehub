"use client";

import { authResponseSchema } from "@commercehub/contracts";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ApiRequestError, apiRequest } from "@/lib/api-client";
import { AUTH_CHANGED_EVENT } from "../cart/CartProvider";
import { Alert } from "../ui/Alert";
import { Button } from "../ui/Button";
import styles from "./DemoAccess.module.css";

/**
 * One click into the merchant workspace for someone evaluating the project. The account
 * behind it can read everything and change nothing; the API enforces that, not this button.
 */
export function DemoAccess() {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const card = useRef<HTMLElement>(null);

  // The card arrives after the page does, too late for the browser to scroll to it by itself
  // when the shop footer links here.
  useEffect(() => {
    if (window.location.hash === "#merchant-demo") card.current?.scrollIntoView({ block: "center" });
  }, []);

  async function enter() {
    setPending(true);
    setError(null);
    try {
      await apiRequest("/auth/demo", { method: "POST", schema: authResponseSchema });
      window.dispatchEvent(new Event(AUTH_CHANGED_EVENT));
      router.replace("/admin");
      router.refresh();
      // Stay pending: the page is about to change.
    } catch (caught) {
      setPending(false);
      setError(caught instanceof ApiRequestError ? caught.message : "Something went wrong. Please try again.");
    }
  }

  return (
    <section ref={card} id="merchant-demo" className={styles.card} aria-labelledby="demo-access-title">
      <h2 id="demo-access-title" className={styles.title}>
        Just looking around?
      </h2>
      <p className={styles.text}>
        See the merchant workspace without an account: orders, products, stock, analytics and reports. The demo is
        read-only, and customers&rsquo; personal details are hidden.
      </p>
      {error ? <Alert tone="danger">{error}</Alert> : null}
      <Button variant="secondary" pending={pending} fullWidth onClick={enter}>
        View the merchant demo
      </Button>
    </section>
  );
}
