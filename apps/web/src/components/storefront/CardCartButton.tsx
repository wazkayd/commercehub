"use client";

import Link from "next/link";
import { useState } from "react";
import { CartIcon, CheckIcon } from "../icons";
import { useCart } from "../cart/CartProvider";
import styles from "./CardCartButton.module.css";

interface CardCartButtonProps {
  productName: string;
  productSlug: string;
  /** The only version of the product, when it can be added without choosing anything. */
  variantId: string | null;
  inStock: boolean;
}

/**
 * The cart button on a product card. One version in stock: it adds one to the cart. A choice
 * of versions: it leads to the product page, and says so. Out of stock: it is not shown.
 */
export function CardCartButton({ productName, productSlug, variantId, inStock }: CardCartButtonProps) {
  const { addItem } = useCart();
  const [state, setState] = useState<"idle" | "adding" | "added" | "failed">("idle");

  if (!inStock) return null;

  if (!variantId) {
    return (
      <Link href={`/products/${productSlug}`} className={styles.button} aria-label={`Choose options for ${productName}`}>
        <CartIcon width={18} height={18} />
      </Link>
    );
  }

  async function add() {
    if (state === "adding") return;
    setState("adding");
    try {
      await addItem(variantId!, 1);
      setState("added");
    } catch {
      // Usually the per-item limit or the last unit just sold; the product page explains which.
      setState("failed");
    }
  }

  return (
    <>
      <button
        type="button"
        className={`${styles.button} ${state === "added" ? styles.added : ""}`}
        onClick={add}
        disabled={state === "adding"}
        aria-label={`Add ${productName} to cart`}
      >
        {state === "added" ? <CheckIcon width={18} height={18} /> : <CartIcon width={18} height={18} />}
      </button>
      <span aria-live="polite" className="visually-hidden">
        {state === "added" ? `Added ${productName} to your cart` : ""}
        {state === "failed" ? `Could not add ${productName}. Open the product to see why.` : ""}
      </span>
      {state === "failed" ? (
        <span className={styles.failed} aria-hidden="true">
          Not added
        </span>
      ) : null}
    </>
  );
}
