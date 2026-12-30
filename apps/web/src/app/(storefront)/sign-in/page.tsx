import type { Metadata } from "next";
import { Suspense } from "react";
import { AuthForm } from "@/components/auth/AuthForm";
import { DemoAccess } from "@/components/auth/DemoAccess";
import { fetchDemoAccess } from "@/lib/server/storefront";

export const metadata: Metadata = { title: "Sign in" };

export default function SignInPage() {
  return (
    <>
      {/* The form reads `?next=` from the URL, which is only known at request time. */}
      <Suspense>
        <AuthForm mode="sign-in" />
      </Suspense>
      <Suspense fallback={null}>
        <DemoOffer />
      </Suspense>
    </>
  );
}

/** Shown only where the store has switched the read-only merchant demo on. */
async function DemoOffer() {
  const access = await fetchDemoAccess();
  return access.ok && access.data.enabled ? <DemoAccess /> : null;
}
