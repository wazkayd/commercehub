import Link from "next/link";
import { Suspense } from "react";
import { fetchDemoAccess } from "@/lib/server/storefront";
import styles from "./StoreFooter.module.css";

export function StoreFooter() {
  return (
    <footer className={styles.footer}>
      <div className={styles.inner}>
        <p className={styles.brand}>CommerceHub</p>
        <p className={styles.notice}>
          Demonstration store. Products and prices are fictional, and checkout runs in payment test mode: no real
          money is taken.
        </p>
        {/* Depends on the API, so the rest of the footer never waits for it. */}
        <Suspense fallback={null}>
          <MerchantDemoLink />
        </Suspense>
      </div>
    </footer>
  );
}

/** A way into the read-only merchant demo from every shop page, where the store offers it. */
async function MerchantDemoLink() {
  const access = await fetchDemoAccess();
  if (!access.ok || !access.data.enabled) return null;

  return (
    <p className={styles.demo}>
      Curious how the store is run?{" "}
      <Link href="/sign-in#merchant-demo" className={styles.demoLink}>
        View the merchant demo
      </Link>
    </p>
  );
}
