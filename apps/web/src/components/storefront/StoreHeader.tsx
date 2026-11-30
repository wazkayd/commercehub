import Link from "next/link";
import { CartLink } from "../cart/CartLink";
import { HeartIcon, SearchIcon, UserIcon } from "../icons";
import { Logo } from "../Logo";
import styles from "./StoreHeader.module.css";

const NAV_LINKS = [
  { href: "/", label: "Home" },
  { href: "/shop", label: "Shop" },
  { href: "/shop?sort=newest", label: "New Arrivals" },
  { href: "/shop?sale=true", label: "Sale" },
] as const;

export function StoreHeader() {
  return (
    <header className={styles.header}>
      <a href="#main" className={styles.skipLink}>
        Skip to main content
      </a>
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
              placeholder="Search for products or categories…"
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

        <nav aria-label="Main" className={styles.nav}>
          {NAV_LINKS.map((link) => (
            <Link key={link.label} href={link.href} className={styles.navLink}>
              {link.label}
            </Link>
          ))}
        </nav>
      </div>
    </header>
  );
}
