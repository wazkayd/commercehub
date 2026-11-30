import { wishlistSchema } from "@commercehub/contracts";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { Breadcrumbs } from "@/components/storefront/Breadcrumbs";
import { ProductCard, ProductGridSkeleton } from "@/components/storefront/ProductCard";
import styles from "@/components/storefront/WishlistButton.module.css";
import { WishlistRemoveButton } from "@/components/storefront/WishlistRemoveButton";
import { StatePanel } from "@/components/ui/StatePanel";
import { serverApiGet } from "@/lib/server/api";

export const metadata: Metadata = {
  title: "Your wishlist",
  robots: { index: false, follow: false },
};

export default function WishlistPage() {
  return (
    <>
      <Breadcrumbs items={[{ label: "Home", href: "/" }, { label: "Account", href: "/account" }, { label: "Wishlist" }]} />
      <h1 className={styles.title}>Your wishlist</h1>
      <Suspense fallback={<ProductGridSkeleton count={4} />}>
        <Wishlist />
      </Suspense>
    </>
  );
}

async function Wishlist() {
  const result = await serverApiGet("/wishlist", wishlistSchema);

  if (!result.ok) {
    if (result.reason === "unauthenticated") redirect("/sign-in?next=/account/wishlist");
    return (
      <StatePanel title="We could not load your wishlist" actions={<Link href="/account/wishlist">Try again</Link>}>
        Your saved products are safe. Please try again in a moment.
      </StatePanel>
    );
  }
  if (result.data.items.length === 0) {
    return (
      <StatePanel title="Nothing saved yet" actions={<Link href="/shop">Browse products</Link>}>
        Use the Save button on a product to keep it here for later.
      </StatePanel>
    );
  }

  return (
    <ul className={styles.grid}>
      {result.data.items.map((product) => (
        <li key={product.id} className={styles.item}>
          <ProductCard product={product} />
          <div>
            <WishlistRemoveButton productId={product.id} productName={product.name} />
          </div>
        </li>
      ))}
    </ul>
  );
}
