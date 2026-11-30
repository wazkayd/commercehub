import type { ReactNode } from "react";
import styles from "./Alert.module.css";

interface AlertProps {
  tone: "danger" | "warning" | "success";
  children: ReactNode;
}

const PREFIX: Record<AlertProps["tone"], string> = {
  danger: "Error",
  warning: "Warning",
  success: "Success",
};

/** An announced message. The tone is stated in words as well as colour. */
export function Alert({ tone, children }: AlertProps) {
  return (
    <div role={tone === "danger" ? "alert" : "status"} className={`${styles.alert} ${styles[tone]}`}>
      <strong className={styles.prefix}>{PREFIX[tone]}:</strong> {children}
    </div>
  );
}
