import { StoreFooter } from "@/components/storefront/StoreFooter";
import { StoreHeader } from "@/components/storefront/StoreHeader";
import styles from "./layout.module.css";

export default function StorefrontLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className={styles.page}>
      <StoreHeader />
      <main id="main" className={styles.main}>
        {children}
      </main>
      <StoreFooter />
    </div>
  );
}
