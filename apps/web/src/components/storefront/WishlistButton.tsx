"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { HeartIcon } from "../icons";
import styles from "./WishlistHeart.module.css";
import { useWishlist } from "./WishlistProvider";

interface WishlistButtonProps {
  productId: string;
  productName: string;
  /** Where to return after signing in, e.g. the product page. */
  returnTo: string;
  /** "card" is the small round button on a product card; "detail" sits beside Add to Cart. */
  variant?: "card" | "detail";
}

/**
 * Saves a product to the signed-in customer's wishlist. It is a toggle button: its pressed
 * state says whether the product is saved, and it only changes once the server confirms.
 */
export function WishlistButton({ productId, productName, returnTo, variant = "detail" }: WishlistButtonProps) {
  const router = useRouter();
  const { isSaved, toggle } = useWishlist();
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  const saved = isSaved(productId);

  async function handleClick() {
    if (pending) return;
    setPending(true);
    setFailed(false);
    try {
      if ((await toggle(productId)) === "signed-out") {
        router.push(`/sign-in?next=${encodeURIComponent(returnTo)}`);
      }
    } catch {
      setFailed(true);
    } finally {
      setPending(false);
    }
  }

  return (
    <span className={`${styles.wrap} ${variant === "card" ? styles.onCard : ""}`}>
      <button
        type="button"
        className={`${styles.button} ${variant === "card" ? styles.card : styles.detail} ${saved ? styles.saved : ""}`}
        onClick={handleClick}
        disabled={pending}
        aria-pressed={saved}
        aria-label={`Save ${productName} to your wishlist`}
      >
        <HeartIcon className={styles.icon} width={variant === "card" ? 18 : 22} height={variant === "card" ? 18 : 22} />
      </button>
      {failed ? (
        <span role="alert" className={styles.error}>
          Could not update your wishlist. Try again.
        </span>
      ) : null}
    </span>
  );
}
