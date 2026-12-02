"use client";

import type { StorefrontVariant } from "@commercehub/contracts";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { ApiRequestError } from "@/lib/api-client";
import { CartIcon } from "../icons";
import { Alert } from "../ui/Alert";
import { Button } from "../ui/Button";
import { useCart } from "./CartProvider";
import { QuantityStepper } from "./QuantityStepper";
import styles from "./AddToCart.module.css";

interface AddToCartProps {
  variant: StorefrontVariant;
  /** For accessible names and the confirmation message: "Nova Headphones, Black". */
  itemLabel: string;
  /** Shown beside the add button, e.g. the wishlist heart. */
  aside?: ReactNode;
}

/**
 * Quantity picker and add button for one variant. The parent remounts this component
 * (with a `key`) when the selected variant changes, which resets quantity and messages.
 */
export function AddToCart({ variant, itemLabel, aside }: AddToCartProps) {
  const { cart, addItem } = useCart();
  const router = useRouter();
  const [quantity, setQuantity] = useState(1);
  /** Which button is working: adding to the cart, or adding and heading to checkout. */
  const [pending, setPending] = useState<"add" | "buy" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [added, setAdded] = useState<number | null>(null);

  // What is already in the cart counts towards the limit, so the stepper never offers
  // a quantity the server would refuse.
  const inCart = cart?.items.find((line) => line.variantId === variant.id)?.quantity ?? 0;
  const remaining = Math.max(0, variant.maxQuantity - inCart);
  const soldOut = variant.availability === "out_of_stock";
  const shownQuantity = Math.min(quantity, Math.max(1, remaining));

  /**
   * "Buy now" is "add to cart, then go straight to checkout". The item goes through the same
   * server-side stock and price checks, and checkout covers the whole cart.
   */
  async function handleAdd(mode: "add" | "buy") {
    if (pending) return;
    setPending(mode);
    setError(null);
    setAdded(null);
    try {
      await addItem(variant.id, shownQuantity);
      if (mode === "buy") {
        router.push("/checkout");
        return; // stay busy until the checkout page takes over
      }
      setAdded(shownQuantity);
      setQuantity(1);
      setPending(null);
    } catch (caught) {
      setError(caught instanceof ApiRequestError ? caught.message : "Could not add this to your cart. Please try again.");
      setPending(null);
    }
  }

  if (soldOut) {
    return (
      <div className={styles.row}>
        <Button disabled className={styles.add}>
          Out of stock
        </Button>
        {aside}
      </div>
    );
  }

  return (
    <div className={styles.wrap}>
      {remaining === 0 ? (
        <>
          <p className={styles.note}>
            You have the most you can order of this item in your cart. <Link href="/cart">View cart</Link> or{" "}
            <Link href="/checkout">go to checkout</Link>.
          </p>
          {aside}
        </>
      ) : (
        <>
          <div className={styles.quantity}>
            <span className={styles.label} aria-hidden="true">
              Quantity
            </span>
            <QuantityStepper value={shownQuantity} max={remaining} onChange={setQuantity} itemLabel={itemLabel} disabled={pending !== null} />
          </div>
          <div className={styles.row}>
            <Button onClick={() => void handleAdd("add")} pending={pending === "add"} disabled={pending !== null} className={`${styles.add} ${styles.title}`}>
              {pending === "add" ? null : <CartIcon width={18} height={18} />}
              Add to cart
            </Button>
            {aside}
          </div>
          <Button
            variant="secondary"
            onClick={() => void handleAdd("buy")}
            pending={pending === "buy"}
            disabled={pending !== null}
            fullWidth
            className={styles.title}
          >
            Buy now
          </Button>
        </>
      )}

      {error ? <Alert tone="danger">{error}</Alert> : null}
      {added !== null ? (
        <Alert tone="success">
          Added {added} × {itemLabel} to your cart. <Link href="/cart">View cart</Link>
        </Alert>
      ) : null}
    </div>
  );
}
