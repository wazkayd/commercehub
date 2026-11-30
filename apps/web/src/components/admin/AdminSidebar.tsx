"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ComponentType, ReactNode, SVGProps } from "react";
import {
  BoxIcon,
  ChartIcon,
  ClipboardIcon,
  HomeIcon,
  LayersIcon,
  SettingsIcon,
  TagIcon,
  UsersIcon,
} from "../icons";
import { Logo } from "../Logo";
import styles from "./AdminSidebar.module.css";

interface NavItem {
  href: string;
  label: string;
  icon: ComponentType<SVGProps<SVGSVGElement>>;
}

const NAV_ITEMS: NavItem[] = [
  { href: "/admin", label: "Overview", icon: HomeIcon },
  { href: "/admin/orders", label: "Orders", icon: ClipboardIcon },
  { href: "/admin/products", label: "Products", icon: BoxIcon },
  { href: "/admin/categories", label: "Categories", icon: TagIcon },
  { href: "/admin/inventory", label: "Inventory", icon: LayersIcon },
  { href: "/admin/customers", label: "Customers", icon: UsersIcon },
  { href: "/admin/analytics", label: "Analytics", icon: ChartIcon },
  { href: "/admin/settings", label: "Settings", icon: SettingsIcon },
];

/** "/admin" is active only on an exact match; sections are active for their sub-pages too. */
export function isActivePath(pathname: string, href: string): boolean {
  if (href === "/admin") return pathname === "/admin";
  return pathname === href || pathname.startsWith(`${href}/`);
}

interface AdminSidebarProps {
  userName: string;
  /** Sign-out control, supplied by the layout. */
  signOut: ReactNode;
}

export function AdminSidebar({ userName, signOut }: AdminSidebarProps) {
  const pathname = usePathname();

  return (
    <aside className={styles.sidebar}>
      <div className={styles.brand}>
        <Logo href="/admin" caption="Merchant Portal" tone="inverse" />
      </div>
      <nav aria-label="Merchant workspace">
        <ul className={styles.list}>
          {NAV_ITEMS.map(({ href, label, icon: ItemIcon }) => {
            const active = isActivePath(pathname, href);
            return (
              <li key={href}>
                <Link
                  href={href}
                  className={`${styles.link} ${active ? styles.active : ""}`}
                  aria-current={active ? "page" : undefined}
                >
                  <ItemIcon />
                  <span>{label}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
      <div className={styles.account}>
        <p className={styles.accountName}>
          <span className="visually-hidden">Signed in as </span>
          {userName}
        </p>
        {signOut}
      </div>
    </aside>
  );
}
