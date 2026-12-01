"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ComponentType, SVGProps } from "react";
import {
  BoxIcon,
  ChartIcon,
  ClipboardIcon,
  HomeIcon,
  LayersIcon,
  MegaphoneIcon,
  ReportIcon,
  SettingsIcon,
  UsersIcon,
} from "../icons";
import { Logo } from "../Logo";
import styles from "./AdminSidebar.module.css";

interface NavItem {
  href: string;
  label: string;
  icon: ComponentType<SVGProps<SVGSVGElement>>;
  /** Other sections that belong under this item, e.g. categories under Products. */
  alsoActiveFor?: string[];
}

const NAV_ITEMS: NavItem[] = [
  { href: "/admin", label: "Dashboard", icon: HomeIcon },
  { href: "/admin/orders", label: "Orders", icon: ClipboardIcon },
  { href: "/admin/products", label: "Products", icon: BoxIcon, alsoActiveFor: ["/admin/categories"] },
  { href: "/admin/inventory", label: "Inventory", icon: LayersIcon },
  { href: "/admin/customers", label: "Customers", icon: UsersIcon },
  { href: "/admin/marketing", label: "Marketing", icon: MegaphoneIcon },
  { href: "/admin/analytics", label: "Analytics", icon: ChartIcon },
  { href: "/admin/reports", label: "Reports", icon: ReportIcon },
];

const SETTINGS: NavItem = { href: "/admin/settings", label: "Settings", icon: SettingsIcon };

/** "/admin" is active only on an exact match; sections are active for their sub-pages too. */
export function isActivePath(pathname: string, href: string): boolean {
  if (href === "/admin") return pathname === "/admin";
  return pathname === href || pathname.startsWith(`${href}/`);
}

interface AdminSidebarProps {
  /** Paid orders waiting to be processed or shipped, shown beside "Orders". */
  ordersWaiting?: number;
}

export function AdminSidebar({ ordersWaiting = 0 }: AdminSidebarProps) {
  const pathname = usePathname();

  const renderItem = ({ href, label, icon: ItemIcon, alsoActiveFor = [] }: NavItem, className?: string) => {
    const active = [href, ...alsoActiveFor].some((candidate) => isActivePath(pathname, candidate));
    const badge = href === "/admin/orders" && ordersWaiting > 0 ? ordersWaiting : null;
    return (
      <li key={href} className={className}>
        <Link href={href} className={`${styles.link} ${active ? styles.active : ""}`} aria-current={active ? "page" : undefined}>
          <ItemIcon />
          <span>{label}</span>
          {badge !== null ? (
            <>
              {/* Explicit spaces, so the link is read as "Orders 4 waiting" and not run together. */}{" "}
              <span className={styles.badge}>
                {badge > 99 ? "99+" : badge}{" "}
                <span className="visually-hidden">waiting</span>
              </span>
            </>
          ) : null}
        </Link>
      </li>
    );
  };

  return (
    <aside className={styles.sidebar}>
      <div className={styles.brand}>
        <Logo href="/admin" caption="Merchant Portal" tone="inverse" />
      </div>
      <nav aria-label="Merchant workspace">
        <ul className={styles.list}>
          {NAV_ITEMS.map((item) => renderItem(item))}
          {/* Set apart by a rule drawn in CSS, so the list contains only list items. */}
          {renderItem(SETTINGS, styles.apart)}
        </ul>
      </nav>
    </aside>
  );
}
