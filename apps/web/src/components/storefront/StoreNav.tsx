"use client";

import type { StorefrontCategory } from "@commercehub/contracts";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { ChevronDownIcon } from "../icons";
import styles from "./StoreNav.module.css";

const SHOP_LINKS = [
  { href: "/shop", label: "All products" },
  { href: "/shop?sort=newest", label: "New arrivals" },
  { href: "/shop?sort=bestselling", label: "Best sellers" },
  { href: "/shop?sale=true", label: "On sale" },
  { href: "/shop?inStock=true", label: "In stock now" },
] as const;

type MenuName = "shop" | "categories";

/**
 * Main navigation. "Shop" and "Categories" are disclosure buttons that reveal a panel of links:
 * they open on click or Enter, and close on Escape, on a click elsewhere and after navigating.
 */
interface StoreNavProps {
  categories: StorefrontCategory[];
  /** The current path, for marking the Home link. Null while it is not yet known. */
  pathname?: string | null;
}

/** Reads the current path. Rendered inside Suspense, because the path is only known per request. */
export function StoreNavForCurrentPage({ categories }: { categories: StorefrontCategory[] }) {
  return <StoreNav categories={categories} pathname={usePathname()} />;
}

export function StoreNav({ categories, pathname = null }: StoreNavProps) {
  const [open, setOpen] = useState<MenuName | null>(null);
  const navRef = useRef<HTMLElement>(null);
  const shopId = useId();
  const categoriesId = useId();

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent) => {
      if (!navRef.current?.contains(event.target as Node)) setOpen(null);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      // Return focus to the button that opened the panel.
      navRef.current?.querySelector<HTMLButtonElement>(`button[data-menu="${open}"]`)?.focus();
      setOpen(null);
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const toggle = (menu: MenuName) => setOpen((current) => (current === menu ? null : menu));
  const close = () => setOpen(null);
  const shown = categories.filter((category) => category.productCount > 0);

  return (
    <nav aria-label="Main" className={styles.nav} ref={navRef}>
      <ul className={styles.list}>
        <li>
          <Link href="/" className={styles.link} aria-current={pathname === "/" ? "page" : undefined} onClick={close}>
            Home
          </Link>
        </li>

        <li>
          <button
            type="button"
            className={styles.link}
            data-menu="shop"
            aria-expanded={open === "shop"}
            aria-controls={shopId}
            onClick={() => toggle("shop")}
          >
            Shop <ChevronDownIcon width={14} height={14} className={styles.chevron} />
          </button>
          <div id={shopId} className={styles.panel} hidden={open !== "shop"}>
            <ul className={styles.menu}>
              {SHOP_LINKS.map((link) => (
                <li key={link.href}>
                  <Link href={link.href} className={styles.menuLink} onClick={close}>
                    {link.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        </li>

        {shown.length > 0 ? (
          <li>
            <button
              type="button"
              className={styles.link}
              data-menu="categories"
              aria-expanded={open === "categories"}
              aria-controls={categoriesId}
              onClick={() => toggle("categories")}
            >
              Categories <ChevronDownIcon width={14} height={14} className={styles.chevron} />
            </button>
            <div id={categoriesId} className={`${styles.panel} ${styles.wide}`} hidden={open !== "categories"}>
              <div className={styles.columns}>
                {shown.map((category) => (
                  <div key={category.slug}>
                    <Link href={`/shop?category=${category.slug}`} className={styles.columnTitle} onClick={close}>
                      {category.name}
                    </Link>
                    <ul className={styles.menu}>
                      {category.children
                        .filter((child) => child.productCount > 0)
                        .map((child) => (
                          <li key={child.slug}>
                            <Link href={`/shop?category=${child.slug}`} className={styles.menuLink} onClick={close}>
                              {child.name}
                            </Link>
                          </li>
                        ))}
                    </ul>
                  </div>
                ))}
              </div>
            </div>
          </li>
        ) : null}

        <li>
          <Link href="/shop?sort=newest" className={styles.link} onClick={close}>
            New Arrivals
          </Link>
        </li>
        <li>
          <Link href="/shop?sort=bestselling" className={styles.link} onClick={close}>
            Best Sellers
          </Link>
        </li>
        <li>
          <Link href="/shop?sale=true" className={`${styles.link} ${styles.sale}`} onClick={close}>
            Sale
          </Link>
        </li>
      </ul>
    </nav>
  );
}
