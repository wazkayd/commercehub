"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { BellIcon, ChevronDownIcon } from "../icons";
import styles from "./TopControls.module.css";

export interface AttentionTask {
  count: number;
  label: string;
  href: string;
}

/** A button that reveals a panel. Closes on Escape, on a click elsewhere and when a link inside is followed. */
function Disclosure({
  label,
  buttonClassName,
  button,
  children,
}: {
  /** Only for a button with no visible text. A button with text is named by that text. */
  label?: string;
  buttonClassName: string | undefined;
  button: ReactNode;
  children: (close: () => void) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelId = useId();

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent) => {
      if (!wrapRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setOpen(false);
      buttonRef.current?.focus();
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div className={styles.wrap} ref={wrapRef}>
      <button
        ref={buttonRef}
        type="button"
        className={buttonClassName}
        aria-label={label}
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((current) => !current)}
      >
        {button}
      </button>
      <div id={panelId} className={styles.panel} hidden={!open}>
        {children(() => setOpen(false))}
      </div>
    </div>
  );
}

/** The bell lists work that is waiting on the merchant. A dot marks it when there is any. */
export function NotificationBell({ tasks }: { tasks: AttentionTask[] }) {
  const total = tasks.reduce((sum, task) => sum + task.count, 0);
  return (
    <Disclosure
      label={total === 0 ? "Notifications, nothing waiting" : `Notifications, ${total} waiting`}
      buttonClassName={styles.iconButton}
      button={
        <>
          <BellIcon width={22} height={22} />
          {total > 0 ? <span className={styles.dot} aria-hidden="true" /> : null}
        </>
      }
    >
      {(close) => (
        <>
          <p className={styles.panelTitle}>Needs your attention</p>
          {tasks.length === 0 ? (
            <p className={styles.empty}>Nothing is waiting on you right now.</p>
          ) : (
            <ul className={styles.list}>
              {tasks.map((task) => (
                <li key={task.label}>
                  <Link href={task.href} className={styles.item} onClick={close}>
                    <span className={styles.count}>{task.count}</span> {task.label}
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </Disclosure>
  );
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "") + (parts.length > 1 ? (parts.at(-1)?.[0] ?? "") : "")).toUpperCase() || "?";
}

export function UserMenu({ name, role = "Store Admin", signOut }: { name: string; role?: string; signOut: ReactNode }) {
  return (
    <Disclosure
      buttonClassName={styles.userButton}
      button={
        <>
          {/* The button's name starts with what it does and includes the text that is visible on it. */}
          <span className="visually-hidden">Account menu for </span>
          <span className={styles.avatar} aria-hidden="true">
            {initials(name)}
          </span>
          <span className={styles.userText}>
            <span className={styles.userName}>{name}</span>
            <span className="visually-hidden">, </span>
            <span className={styles.userRole}>{role}</span>
          </span>
          <ChevronDownIcon width={16} height={16} />
        </>
      }
    >
      {(close) => (
        <ul className={styles.list}>
          <li>
            <Link href="/admin/settings" className={styles.item} onClick={close}>
              Settings
            </Link>
          </li>
          <li>
            <Link href="/" className={styles.item} onClick={close}>
              View store
            </Link>
          </li>
          <li className={styles.signOut}>{signOut}</li>
        </ul>
      )}
    </Disclosure>
  );
}
