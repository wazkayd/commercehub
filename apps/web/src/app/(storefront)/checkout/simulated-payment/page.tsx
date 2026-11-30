import type { Metadata } from "next";
import { Suspense } from "react";
import { SimulatedPayment } from "@/components/checkout/SimulatedPayment";
import styles from "../checkout.module.css";

export const metadata: Metadata = {
  title: "Simulated payment",
  robots: { index: false, follow: false },
};

export default function SimulatedPaymentPage() {
  return (
    <div className={styles.narrow}>
      <Suspense>
        <SimulatedPayment />
      </Suspense>
    </div>
  );
}
