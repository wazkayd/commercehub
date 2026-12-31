import { Suspense } from "react";
import { CartProvider } from "@/components/cart/CartProvider";
import { StoreFooter } from "@/components/storefront/StoreFooter";
import { SkipLink, StoreHeader, StoreHeaderNav } from "@/components/storefront/StoreHeader";
import { VisitBeacon } from "@/components/storefront/VisitBeacon";
import { WishlistProvider } from "@/components/storefront/WishlistProvider";
import { fetchCategories } from "@/lib/server/storefront";
import styles from "./layout.module.css";

export default function StorefrontLayout({ children }: { children: React.ReactNode }) {
  return (
    // One cart and one wishlist for the whole storefront: the header, cards and pages share them.
    <CartProvider>
      <VisitBeacon />
      <WishlistProvider>
        <div className={styles.page}>
          <SkipLink />
          {/*
            The header shows at once; its Categories menu fills in when the catalogue answers.
            Only the menu row waits, so the search box is never replaced while someone types in it.
          */}
          <StoreHeader
            nav={
              <Suspense fallback={<StoreHeaderNav />}>
                <NavWithCategories />
              </Suspense>
            }
          />
          <main id="main" className={styles.main}>
            {children}
          </main>
          <StoreFooter />
        </div>
      </WishlistProvider>
    </CartProvider>
  );
}

async function NavWithCategories() {
  const result = await fetchCategories();
  return <StoreHeaderNav categories={result.ok ? result.data.items : []} />;
}
