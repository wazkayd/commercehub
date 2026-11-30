"use client";

import Link from "next/link";
import { CartIcon } from "../icons";
import { useCart } from "./CartProvider";
import styles from "./CartLink.module.css";

/** Header link to the cart, with a live count of the units in it. */
export function CartLink() {
  const { cart } = useCart();
  const count = cart?.itemCount ?? 0;

  return (
    <Link href="/cart" className={styles.link} aria-label={count === 1 ? "Cart, 1 item" : `Cart, ${count} items`}>
      <CartIcon />
      {count > 0 ? (
        <span className={styles.badge} aria-hidden="true">
          {count > 99 ? "99+" : count}
        </span>
      ) : null}
    </Link>
  );
}
