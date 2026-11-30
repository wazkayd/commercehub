"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { apiRequest } from "@/lib/api-client";
import { AUTH_CHANGED_EVENT } from "../cart/CartProvider";
import { Button } from "../ui/Button";

interface SignOutButtonProps {
  variant?: "secondary" | "text";
  className?: string;
}

export function SignOutButton({ variant = "secondary", className }: SignOutButtonProps) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);

  async function signOut() {
    setPending(true);
    setFailed(false);
    try {
      await apiRequest("/auth/logout", { method: "POST" });
      window.dispatchEvent(new Event(AUTH_CHANGED_EVENT));
      router.replace("/");
      router.refresh();
    } catch {
      // Never pretend the session ended when the server did not confirm it.
      setPending(false);
      setFailed(true);
    }
  }

  return (
    <>
      <Button variant={variant} pending={pending} onClick={signOut} className={className}>
        Sign out
      </Button>
      {failed ? <span role="alert">Could not sign out. Try again.</span> : null}
    </>
  );
}
