import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { SignOutButton } from "@/components/auth/SignOutButton";
import { PanelSkeleton, StatePanel } from "@/components/ui/StatePanel";
import { getCurrentUser } from "@/lib/server/session";
import styles from "./page.module.css";

export const metadata: Metadata = { title: "Your account" };

export default function AccountPage() {
  return (
    <>
      <h1 className={styles.title}>Your account</h1>
      {/* The session is read at request time, so this part streams in behind the boundary. */}
      <Suspense fallback={<PanelSkeleton label="Loading your account" />}>
        <AccountDetails />
      </Suspense>
    </>
  );
}

async function AccountDetails() {
  const session = await getCurrentUser();

  if (session.status === "anonymous") redirect("/sign-in?next=/account");
  if (session.status !== "authenticated") {
    return (
      <StatePanel title="We could not load your account" actions={<Link href="/account">Try again</Link>}>
        The store is having trouble right now. Your account is safe; please try again in a moment.
      </StatePanel>
    );
  }

  const { user } = session;
  return (
    <div className={styles.card}>
      <dl className={styles.details}>
        <div>
          <dt>Name</dt>
          <dd>{user.name}</dd>
        </div>
        <div>
          <dt>Email</dt>
          <dd>{user.email}</dd>
        </div>
      </dl>
      <div className={styles.actions}>
        {user.role === "ADMIN" ? (
          <Link href="/admin" className={styles.link}>
            Open merchant workspace
          </Link>
        ) : null}
        <SignOutButton />
      </div>
    </div>
  );
}
