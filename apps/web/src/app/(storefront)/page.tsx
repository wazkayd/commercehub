import Link from "next/link";
import { Suspense } from "react";
import { DELIVERY_OPTIONS, formatMoney } from "@commercehub/contracts";
import { ArrowRightIcon, HeadsetIcon, ReturnIcon, ShieldCheckIcon, TruckIcon } from "@/components/icons";
import { Hero } from "@/components/storefront/Hero";
import { ProductGrid, ProductGridSkeleton } from "@/components/storefront/ProductCard";
import { fetchCategories, fetchProducts } from "@/lib/server/storefront";
import styles from "./page.module.css";

const freeFrom = DELIVERY_OPTIONS.STANDARD.freeFromMinor;

const TRUST = [
  {
    Icon: TruckIcon,
    title: "Free Delivery",
    detail: freeFrom ? `On orders over ${formatMoney(freeFrom, "NGN").replace(/.00$/, "")}` : "On selected orders",
  },
  { Icon: ShieldCheckIcon, title: "Secure Checkout", detail: "Your data is protected" },
  { Icon: ReturnIcon, title: "Easy Returns", detail: "Within 30 days" },
  { Icon: HeadsetIcon, title: "Customer Support", detail: "Mon to Fri, 9am to 6pm" },
];

export default function HomePage() {
  return (
    <>
      <Hero />

      <ul className={styles.trust} aria-label="Why shop with us">
        {TRUST.map(({ Icon, title, detail }) => (
          <li key={title} className={styles.trustItem}>
            <Icon width={26} height={26} className={styles.trustIcon} />
            <span>
              <span className={styles.trustTitle}>{title}</span>
              <span className={styles.trustDetail}>{detail}</span>
            </span>
          </li>
        ))}
      </ul>

      {/* The hero is static and appears instantly; catalogue sections stream in below it. */}
      <Suspense fallback={<SectionSkeleton title="Featured Products" />}>
        <ProductSection
          title="Featured Products"
          query={{ sort: "bestselling", pageSize: "4" }}
          viewAllHref="/shop?sort=bestselling"
          priority
        />
      </Suspense>

      <Suspense fallback={null}>
        <CategoryShortcuts />
      </Suspense>

      <Suspense fallback={<SectionSkeleton title="New Arrivals" />}>
        <ProductSection title="New Arrivals" query={{ sort: "newest", pageSize: "4" }} viewAllHref="/shop?sort=newest" />
      </Suspense>

      <Suspense fallback={null}>
        <ProductSection title="On Sale" query={{ sale: "true", pageSize: "4" }} viewAllHref="/shop?sale=true" hideWhenEmpty />
      </Suspense>
    </>
  );
}

function SectionSkeleton({ title }: { title: string }) {
  return (
    <section className={styles.section}>
      <div className={styles.sectionHead}>
        <h2 className={styles.sectionTitle}>{title}</h2>
      </div>
      <ProductGridSkeleton count={4} />
    </section>
  );
}

async function CategoryShortcuts() {
  const result = await fetchCategories();
  const categories = result.ok ? result.data.items.filter((category) => category.productCount > 0) : [];
  if (categories.length === 0) return null;

  return (
    <nav aria-label="Shop by category" className={styles.section} id="categories">
      <div className={styles.sectionHead}>
        <h2 className={styles.sectionTitle}>Shop by Category</h2>
      </div>
      <ul className={styles.categories}>
        {categories.map((category) => (
          <li key={category.slug}>
            <Link href={`/shop?category=${category.slug}`} className={styles.category}>
              <span className={styles.categoryName}>{category.name}</span>
              <span className={styles.categoryCount}>
                {category.productCount === 1 ? "1 product" : `${category.productCount} products`}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

interface ProductSectionProps {
  title: string;
  query: Record<string, string>;
  viewAllHref: string;
  /** Load the first row of images eagerly; set for the section nearest the top. */
  priority?: boolean;
  /** Render nothing at all, heading included, when there are no products. */
  hideWhenEmpty?: boolean;
}

async function ProductSection({ title, query, viewAllHref, priority = false, hideWhenEmpty = false }: ProductSectionProps) {
  const result = await fetchProducts(new URLSearchParams(query));
  const products = result.ok ? result.data.items : [];
  if (products.length === 0 && (hideWhenEmpty || !result.ok)) {
    // A failed optional section is omitted rather than breaking the home page.
    return hideWhenEmpty ? null : (
      <section className={styles.section}>
        <h2 className={styles.sectionTitle}>{title}</h2>
        <p className={styles.note}>
          We could not load these products right now. <Link href="/">Try again</Link>
        </p>
      </section>
    );
  }

  return (
    <section className={styles.section} aria-label={title}>
      <div className={styles.sectionHead}>
        <h2 className={styles.sectionTitle}>{title}</h2>
        {products.length > 0 ? (
          <Link href={viewAllHref} className={styles.viewAll}>
            View All<span className="visually-hidden"> {title.toLowerCase()}</span> <ArrowRightIcon width={16} height={16} />
          </Link>
        ) : null}
      </div>
      {products.length > 0 ? (
        <ProductGrid products={products} priorityCount={priority ? 4 : 0} />
      ) : (
        <p className={styles.note}>New products are on their way. Please check back soon.</p>
      )}
    </section>
  );
}
