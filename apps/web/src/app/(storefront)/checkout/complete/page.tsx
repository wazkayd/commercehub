import type { Metadata } from "next";
import { Suspense } from "react";
import { PaymentResult } from "@/components/checkout/PaymentResult";
import { PanelSkeleton } from "@/components/ui/StatePanel";
import styles from "../checkout.module.css";

export const metadata: Metadata = {
  title: "Confirming payment",
  robots: { index: false, follow: false },
};

export default function CheckoutCompletePage() {
  return (
    <div className={styles.narrow}>
      <Suspense fallback={<PanelSkeleton label="Confirming your payment" />}>
        <PaymentResult />
      </Suspense>
    </div>
  );
}
