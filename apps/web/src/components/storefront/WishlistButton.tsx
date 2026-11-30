"use client";

import { wishlistStatusSchema } from "@commercehub/contracts";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { ApiRequestError, apiRequest } from "@/lib/api-client";
import { HeartIcon } from "../icons";
import styles from "./WishlistButton.module.css";

interface WishlistButtonProps {
  productId: string;
  productName: string;
  /** Where to return after signing in, e.g. the product page. */
  returnTo: string;
}

type State = "unknown" | "signed-out" | "saved" | "not-saved";

/**
 * Saves a product to the signed-in customer's wishlist. It is a toggle button: its pressed
 * state says whether the product is saved, and it only changes once the server confirms.
 */
export function WishlistButton({ productId, productName, returnTo }: WishlistButtonProps) {
  const router = useRouter();
  const [state, setState] = useState<State>("unknown");
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    apiRequest(`/wishlist/${productId}`, { schema: wishlistStatusSchema })
      .then(({ saved }) => !cancelled && setState(saved ? "saved" : "not-saved"))
      // A 401 simply means nobody is signed in; any other failure is treated the same way,
      // so the button still leads somewhere useful.
      .catch(() => !cancelled && setState("signed-out"));
    return () => {
      cancelled = true;
    };
  }, [productId]);

  async function toggle() {
    if (pending) return;
    if (state === "signed-out" || state === "unknown") {
      router.push(`/sign-in?next=${encodeURIComponent(returnTo)}`);
      return;
    }

    const saving = state !== "saved";
    setPending(true);
    setFailed(false);
    try {
      const { saved } = await apiRequest(`/wishlist/${productId}`, { method: saving ? "PUT" : "DELETE", schema: wishlistStatusSchema });
      setState(saved ? "saved" : "not-saved");
    } catch (error) {
      if (error instanceof ApiRequestError && error.code === "UNAUTHENTICATED") {
        router.push(`/sign-in?next=${encodeURIComponent(returnTo)}`);
        return;
      }
      setFailed(true);
    } finally {
      setPending(false);
    }
  }

  const saved = state === "saved";
  return (
    <span className={styles.wrap}>
      <button
        type="button"
        className={`${styles.button} ${saved ? styles.saved : ""}`}
        onClick={toggle}
        disabled={pending}
        aria-pressed={saved}
        aria-label={`Save ${productName} to your wishlist`}
      >
        <HeartIcon className={styles.icon} />
        <span aria-hidden="true">{saved ? "Saved" : "Save"}</span>
      </button>
      {failed ? (
        <span role="alert" className={styles.error}>
          Could not update your wishlist. Try again.
        </span>
      ) : null}
    </span>
  );
}
