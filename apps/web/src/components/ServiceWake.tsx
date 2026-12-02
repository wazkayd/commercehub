"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import styles from "./ServiceWake.module.css";

const CHECK_TIMEOUT_MS = 4_000;
const RETRY_EVERY_MS = 4_000;

async function serviceIsUp(): Promise<boolean> {
  try {
    const response = await fetch("/api/health/live", { cache: "no-store", signal: AbortSignal.timeout(CHECK_TIMEOUT_MS) });
    return response.ok;
  } catch {
    return false;
  }
}

/**
 * Explains a slow first visit. On free hosting the store's server sleeps when nobody has
 * visited for a while and takes up to a minute to start again; without this, the first
 * visitor would see only failed pages. Once the server answers, the page reloads its data.
 * Renders nothing when the server is already up.
 */
export function ServiceWake() {
  const router = useRouter();
  const [waking, setWaking] = useState(false);

  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    async function check(wasDown: boolean) {
      const up = await serviceIsUp();
      if (stopped) return;
      if (up) {
        if (wasDown) {
          setWaking(false);
          router.refresh();
        }
        return;
      }
      setWaking(true);
      timer = setTimeout(() => void check(true), RETRY_EVERY_MS);
    }
    void check(false);

    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [router]);

  if (!waking) return null;
  return (
    <div role="status" className={styles.notice}>
      <span className={styles.spinner} aria-hidden="true" />
      <p>
        <strong>The store&rsquo;s server is starting up.</strong> It rests when nobody has visited for a while, and can
        take up to a minute to start. This page will load by itself when it is ready.
      </p>
    </div>
  );
}
