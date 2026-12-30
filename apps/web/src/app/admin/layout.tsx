import { attentionSchema } from "@commercehub/contracts";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense, type ReactNode } from "react";
import { AdminSidebar } from "@/components/admin/AdminSidebar";
import { SignOutButton } from "@/components/auth/SignOutButton";
import { serverApiGet } from "@/lib/server/api";
import { PanelSkeleton, StatePanel } from "@/components/ui/StatePanel";
import { getAdminSession } from "@/lib/server/session";
import styles from "./layout.module.css";

export const metadata: Metadata = {
  title: {
    default: "Merchant workspace",
    template: "%s · CommerceHub Merchant",
  },
  // The workspace is private; keep it out of search results.
  robots: { index: false, follow: false },
};

// Every admin screen waits on a per-request access check, so it can never be served from a
// prerendered shell. Opting out tells Next.js not to validate this segment for instant navigation.
export const instant = false;

export default function AdminLayout({ children }: { children: ReactNode }) {
  return (
    <Suspense
      fallback={
        <div className={styles.standalone}>
          <PanelSkeleton label="Checking your access" />
        </div>
      }
    >
      <AdminGate>{children}</AdminGate>
    </Suspense>
  );
}

/**
 * Decides what a visitor to /admin sees. This is a courtesy for honest users, not the
 * security boundary: every admin API endpoint checks the role itself, so nothing here
 * can be bypassed into real data. Admin pages must load their data from those endpoints.
 */
async function AdminGate({ children }: { children: ReactNode }) {
  const session = await getAdminSession();

  if (session.status === "anonymous") redirect("/sign-in?next=/admin");

  if (session.status === "forbidden") {
    return (
      <div className={styles.standalone}>
        <StatePanel
          headingLevel="h1"
          title="You do not have access to the merchant workspace"
          actions={
            <>
              <Link href="/">Back to the store</Link>
              <SignOutButton variant="text" />
            </>
          }
        >
          This area is for store administrators. If you manage this store, sign out and sign in with your
          administrator account.
        </StatePanel>
      </div>
    );
  }

  if (session.status === "unavailable") {
    return (
      <div className={styles.standalone}>
        <StatePanel headingLevel="h1" title="The workspace is unavailable" actions={<Link href="/admin">Try again</Link>}>
          We could not confirm your access because the store service is not responding. Please try again in a
          moment.
        </StatePanel>
      </div>
    );
  }

  // The count beside "Orders". If it cannot be loaded the badge is simply left out.
  const attention = await serverApiGet("/admin/attention", attentionSchema);
  const ordersWaiting = attention.ok ? attention.data.toProcess + attention.data.toShip : 0;

  return (
    <div className={styles.shell}>
      <AdminSidebar ordersWaiting={ordersWaiting} />
      <main id="main" className={styles.main}>
        {session.status === "authenticated" && session.user.role === "DEMO_VIEWER" ? (
          <p className={styles.demoNotice}>
            <strong>Read-only demo.</strong> Look around freely: nothing you press here changes the store, and
            customers&rsquo; names, contact details and addresses are hidden.
          </p>
        ) : null}
        {children}
      </main>
    </div>
  );
}
