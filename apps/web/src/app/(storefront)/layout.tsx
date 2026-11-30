import { CartProvider } from "@/components/cart/CartProvider";
import { StoreFooter } from "@/components/storefront/StoreFooter";
import { StoreHeader } from "@/components/storefront/StoreHeader";
import styles from "./layout.module.css";

export default function StorefrontLayout({ children }: { children: React.ReactNode }) {
  return (
    // One cart for the whole storefront: the header badge, product pages and cart page share it.
    <CartProvider>
      <div className={styles.page}>
        <StoreHeader />
        <main id="main" className={styles.main}>
          {children}
        </main>
        <StoreFooter />
      </div>
    </CartProvider>
  );
}
