import { attentionSchema, type Attention } from "@commercehub/contracts";
import { Suspense } from "react";
import { SignOutButton } from "@/components/auth/SignOutButton";
import { serverApiGet } from "@/lib/server/api";
import { getAdminSession } from "@/lib/server/session";
import { NotificationBell, UserMenu, type AttentionTask } from "./TopControls";
import styles from "./TopControls.module.css";

/** Turns the waiting-work counts into the links shown under the bell and on the dashboard. */
export function attentionTasks(attention: Attention): AttentionTask[] {
  return [
    { count: attention.toProcess, label: attention.toProcess === 1 ? "order to process" : "orders to process", href: "/admin/orders?status=PAID" },
    { count: attention.toShip, label: attention.toShip === 1 ? "order to ship" : "orders to ship", href: "/admin/orders?status=PROCESSING" },
    { count: attention.refundsDue, label: attention.refundsDue === 1 ? "refund to issue" : "refunds to issue", href: "/admin/orders?status=CANCELLED" },
    { count: attention.lowStock, label: attention.lowStock === 1 ? "item low on stock" : "items low on stock", href: "/admin/inventory?lowStock=true" },
  ].filter((task) => task.count > 0);
}

/** The bell and the account menu at the top right of every workspace page. */
export function AdminTopControls() {
  return (
    <div className={styles.controls}>
      {/* Both depend on the request (who is signed in, what is waiting), so they stream in. */}
      <Suspense fallback={null}>
        <Controls />
      </Suspense>
    </div>
  );
}

async function Controls() {
  const [session, attention] = await Promise.all([getAdminSession(), serverApiGet("/admin/attention", attentionSchema)]);
  if (session.status !== "authenticated") return null;

  return (
    <>
      <NotificationBell tasks={attention.ok ? attentionTasks(attention.data) : []} />
      <UserMenu
        name={session.user.name}
        role={session.user.role === "DEMO_VIEWER" ? "Read-only demo" : "Store Admin"}
        signOut={<SignOutButton variant="text" />}
      />
    </>
  );
}
