import type { StorefrontCategory } from "@commercehub/contracts";
import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { CartLink } from "../cart/CartLink";
import { HeartIcon, SearchIcon, UserIcon } from "../icons";
import { Logo } from "../Logo";
import { AnnouncementBar } from "./AnnouncementBar";
import styles from "./StoreHeader.module.css";
import { StoreNav, StoreNavForCurrentPage } from "./StoreNav";

/**
 * The first focusable element on every storefront page. It is rendered by the layout, outside
 * the header: the header is replaced once its Categories menu has loaded, and a link inside
 * it would lose keyboard focus at that moment.
 */
export function SkipLink() {
  return (
    <a href="#main" className={styles.skipLink}>
      Skip to main content
    </a>
  );
}

/** The menu row. `categories` fill the Categories menu; without them that menu is simply left out. */
export function StoreHeaderNav({ categories = [] }: { categories?: StorefrontCategory[] }) {
  return (
    <Suspense fallback={<StoreNav categories={categories} />}>
      <StoreNavForCurrentPage categories={categories} />
    </Suspense>
  );
}

/**
 * `nav` replaces the menu row, so a caller can load the categories without re-rendering the
 * rest of the header. The search box must never be swapped out: a visitor may be typing in it.
 */
export function StoreHeader({ categories = [], nav }: { categories?: StorefrontCategory[]; nav?: ReactNode }) {
  return (
    <header className={styles.header}>
      <AnnouncementBar />
      <div className={styles.inner}>
        <div className={styles.bar}>
          <Logo href="/" />

          <form action="/shop" role="search" className={styles.search}>
            <label htmlFor="store-search" className="visually-hidden">
              Search products
            </label>
            <input
              id="store-search"
              name="q"
              type="search"
              placeholder="Search for products or categories..."
              autoComplete="off"
              className={styles.searchInput}
            />
            <button type="submit" className={styles.searchButton} aria-label="Search">
              <SearchIcon />
            </button>
          </form>

          <div className={styles.actions}>
            <Link href="/account" className={styles.iconLink} aria-label="Account">
              <UserIcon />
            </Link>
            <Link href="/account/wishlist" className={styles.iconLink} aria-label="Wishlist">
              <HeartIcon />
            </Link>
            <CartLink />
          </div>
        </div>

        {nav ?? <StoreHeaderNav categories={categories} />}
      </div>
    </header>
  );
}
