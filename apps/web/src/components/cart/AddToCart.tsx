"use client";

import type { StorefrontVariant } from "@commercehub/contracts";
import Link from "next/link";
import { useState } from "react";
import { ApiRequestError } from "@/lib/api-client";
import { Alert } from "../ui/Alert";
import { Button } from "../ui/Button";
import { useCart } from "./CartProvider";
import { QuantityStepper } from "./QuantityStepper";
import styles from "./AddToCart.module.css";

interface AddToCartProps {
  variant: StorefrontVariant;
  /** For accessible names and the confirmation message: "Nova Headphones, Black". */
  itemLabel: string;
}

/**
 * Quantity picker and add button for one variant. The parent remounts this component
 * (with a `key`) when the selected variant changes, which resets quantity and messages.
 */
export function AddToCart({ variant, itemLabel }: AddToCartProps) {
  const { cart, addItem } = useCart();
  const [quantity, setQuantity] = useState(1);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [added, setAdded] = useState<number | null>(null);

  // What is already in the cart counts towards the limit, so the stepper never offers
  // a quantity the server would refuse.
  const inCart = cart?.items.find((line) => line.variantId === variant.id)?.quantity ?? 0;
  const remaining = Math.max(0, variant.maxQuantity - inCart);
  const soldOut = variant.availability === "out_of_stock";
  const shownQuantity = Math.min(quantity, Math.max(1, remaining));

  async function handleAdd() {
    if (pending) return;
    setPending(true);
    setError(null);
    setAdded(null);
    try {
      await addItem(variant.id, shownQuantity);
      setAdded(shownQuantity);
      setQuantity(1);
    } catch (caught) {
      setError(caught instanceof ApiRequestError ? caught.message : "Could not add this to your cart. Please try again.");
    } finally {
      setPending(false);
    }
  }

  if (soldOut) {
    return (
      <Button disabled fullWidth>
        Out of stock
      </Button>
    );
  }

  return (
    <div className={styles.wrap}>
      {remaining === 0 ? (
        <p className={styles.note}>
          You have the most you can order of this item in your cart. <Link href="/cart">View cart</Link>
        </p>
      ) : (
        <div className={styles.row}>
          <QuantityStepper value={shownQuantity} max={remaining} onChange={setQuantity} itemLabel={itemLabel} disabled={pending} />
          <Button onClick={handleAdd} pending={pending} className={styles.add}>
            Add to cart
          </Button>
        </div>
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
