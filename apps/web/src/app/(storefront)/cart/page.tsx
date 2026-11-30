import type { Metadata } from "next";
import { CartView } from "@/components/cart/CartView";
import { Breadcrumbs } from "@/components/storefront/Breadcrumbs";
import styles from "./page.module.css";

export const metadata: Metadata = {
  title: "Your cart",
  // A cart is personal and has no value in search results.
  robots: { index: false, follow: false },
};

export default function CartPage() {
  return (
    <>
      <Breadcrumbs items={[{ label: "Home", href: "/" }, { label: "Cart" }]} />
      <h1 className={styles.title}>Your cart</h1>
      <CartView />
    </>
  );
}
