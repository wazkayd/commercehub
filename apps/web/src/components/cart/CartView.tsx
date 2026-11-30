"use client";

import { formatMoney, type CartLine } from "@commercehub/contracts";
import Image from "next/image";
import Link from "next/link";
import { useState } from "react";
import { ApiRequestError } from "@/lib/api-client";
import { Alert } from "../ui/Alert";
import { Button } from "../ui/Button";
import { PanelSkeleton, StatePanel } from "../ui/StatePanel";
import { useCart } from "./CartProvider";
import { QuantityStepper } from "./QuantityStepper";
import styles from "./CartView.module.css";

function lineLabel(line: CartLine): string {
  return line.optionValue ? `${line.productName}, ${line.optionValue}` : line.productName;
}

/** Plain-language explanation of why a line needs attention, or null when it does not. */
function lineNotice(line: CartLine, currency: string): string | null {
  switch (line.status) {
    case "unavailable":
      return "This item is no longer sold.";
    case "out_of_stock":
      return "This item is out of stock.";
    case "insufficient_stock":
      return `Only ${line.availableQuantity} available. You asked for ${line.quantity}.`;
    case "ok":
      return line.priceChangedFromMinor === null
        ? null
        : `The price changed from ${formatMoney(line.priceChangedFromMinor, currency)} to ${formatMoney(line.unitPriceMinor, currency)}.`;
  }
}

export function CartView() {
  const { cart, status, reload, setQuantity, removeItem, acceptChanges } = useCart();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [accepting, setAccepting] = useState(false);

  if (status === "loading" && !cart) return <PanelSkeleton label="Loading your cart" />;

  if (!cart) {
    return (
      <StatePanel
        title="We could not load your cart"
        actions={
          <Button variant="secondary" onClick={() => void reload()}>
            Try again
          </Button>
        }
      >
        Your items are safe. Check your connection and try again.
      </StatePanel>
    );
  }

  if (cart.items.length === 0) {
    return (
      <StatePanel title="Your cart is empty" actions={<Link href="/shop">Browse products</Link>}>
        When you add something, it will appear here.
      </StatePanel>
    );
  }

  /** Runs one cart action for a line, blocking further input on it until the server answers. */
  async function run(lineId: string, action: () => Promise<unknown>) {
    setBusyId(lineId);
    setError(null);
    try {
      await action();
    } catch (caught) {
      setError(caught instanceof ApiRequestError ? caught.message : "Could not update your cart. Please try again.");
      // The cart may have moved on (stock sold, item removed elsewhere); show the real state.
      await reload();
    } finally {
      setBusyId(null);
    }
  }

  async function handleAccept() {
    setAccepting(true);
    setError(null);
    try {
      await acceptChanges();
    } catch (caught) {
      setError(caught instanceof ApiRequestError ? caught.message : "Could not update your cart. Please try again.");
    } finally {
      setAccepting(false);
    }
  }

  const { currency } = cart;

  return (
    <div className={styles.layout}>
      <div className={styles.main}>
        {error ? <Alert tone="danger">{error}</Alert> : null}

        {cart.needsReview ? (
          <div className={styles.review}>
            <Alert tone="warning">Some items have changed since you added them. Review the notes below.</Alert>
            <div>
              <Button variant="secondary" onClick={handleAccept} pending={accepting}>
                Update cart
              </Button>
            </div>
          </div>
        ) : null}

        <ul className={styles.lines} aria-label="Items in your cart">
          {cart.items.map((line) => {
            const label = lineLabel(line);
            const notice = lineNotice(line, currency);
            const buyable = line.status === "ok" || line.status === "insufficient_stock";
            return (
              <li key={line.id} className={styles.line} aria-busy={busyId === line.id || undefined}>
                <div className={styles.media}>
                  {line.image ? (
                    <Image src={line.image.url} alt="" width={88} height={88} unoptimized className={styles.image} />
                  ) : null}
                </div>

                <div className={styles.details}>
                  <Link href={`/products/${line.productSlug}`} className={styles.name}>
                    {line.productName}
                  </Link>
                  {line.optionValue ? (
                    <p className={styles.option}>
                      {line.optionName}: {line.optionValue}
                    </p>
                  ) : null}
                  <p className={styles.unit}>{formatMoney(line.unitPriceMinor, currency)} each</p>
                  {notice ? <p className={styles.notice}>{notice}</p> : null}

                  <div className={styles.controls}>
                    {buyable ? (
                      <QuantityStepper
                        value={line.quantity}
                        max={Math.max(line.availableQuantity, 1)}
                        onChange={(quantity) => void run(line.id, () => setQuantity(line.id, quantity))}
                        itemLabel={label}
                        disabled={busyId !== null}
                      />
                    ) : null}
                    <Button
                      variant="text"
                      onClick={() => void run(line.id, () => removeItem(line.id))}
                      disabled={busyId !== null}
                      aria-label={`Remove ${label} from your cart`}
                    >
                      Remove
                    </Button>
                  </div>
                </div>

                <p className={styles.total}>
                  <span className="visually-hidden">Line total: </span>
                  {formatMoney(line.lineTotalMinor, currency)}
                </p>
              </li>
            );
          })}
        </ul>
      </div>

      <section className={styles.summary} aria-labelledby="summary-title">
        <h2 id="summary-title" className={styles.summaryTitle}>
          Order summary
        </h2>
        <dl className={styles.rows}>
          <div className={styles.row}>
            <dt>Subtotal ({cart.itemCount === 1 ? "1 item" : `${cart.itemCount} items`})</dt>
            {/* Announced when a quantity change alters the total. */}
            <dd aria-live="polite">{formatMoney(cart.subtotalMinor, currency)}</dd>
          </div>
          <div className={styles.row}>
            <dt>Delivery</dt>
            <dd className={styles.muted}>Calculated at checkout</dd>
          </div>
        </dl>
        {cart.needsReview ? (
          <p className={styles.blocked}>Update your cart above before checking out.</p>
        ) : (
          <Link href="/checkout" className={styles.checkout}>
            Proceed to checkout
          </Link>
        )}
        <Link href="/shop" className={styles.continue}>
          Continue shopping
        </Link>
      </section>
    </div>
  );
}
