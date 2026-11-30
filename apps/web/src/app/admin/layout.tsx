import type { Metadata } from "next";
import { AdminSidebar } from "@/components/admin/AdminSidebar";
import styles from "./layout.module.css";

export const metadata: Metadata = {
  title: {
    default: "Merchant workspace",
    template: "%s · CommerceHub Merchant",
  },
  // The workspace is private; keep it out of search results.
  robots: { index: false, follow: false },
};

// Access control is enforced by the API and added to this layout in the identity capability.
// Hiding navigation is never treated as authorization.
export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className={styles.shell}>
      <AdminSidebar />
      <main id="main" className={styles.main}>
        {children}
      </main>
    </div>
  );
}
