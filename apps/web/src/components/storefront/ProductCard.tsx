import type { ProductCard as ProductCardData } from "@commercehub/contracts";
import Image from "next/image";
import Link from "next/link";
import { CardCartButton } from "./CardCartButton";
import { Price } from "./Price";
import styles from "./ProductCard.module.css";
import { RatingLine } from "./Stars";
import { WishlistButton } from "./WishlistButton";

interface ProductCardProps {
  product: ProductCardData;
  /** Set on cards visible without scrolling so their images load first. */
  priority?: boolean;
}

/** One badge per card. Stock comes first because it changes what the customer can do. */
function badgeFor(product: ProductCardData): { label: string; className: string | undefined } | null {
  if (!product.inStock) return { label: "Out of stock", className: styles.badgeOut };
  if (product.isBestseller) return { label: "Bestseller", className: styles.badgeBest };
  if (product.isNew) return { label: "New", className: styles.badgeNew };
  if (product.compareAtPriceMinor !== null && product.compareAtPriceMinor > product.priceMinor) {
    return { label: "Sale", className: styles.badgeSale };
  }
  return null;
}

export function ProductCard({ product, priority = false }: ProductCardProps) {
  const badge = badgeFor(product);

  return (
    <article className={styles.card}>
      <div className={styles.media}>
        {product.image ? (
          <Image
            src={product.image.url}
            // Decorative here: the product name directly below is the link text.
            alt=""
            fill
            sizes="(max-width: 600px) 50vw, (max-width: 1000px) 33vw, 290px"
            priority={priority}
            unoptimized
            className={styles.image}
          />
        ) : (
          <span className={styles.noImage}>No image yet</span>
        )}
        {badge ? <span className={`${styles.badge} ${badge.className ?? ""}`}>{badge.label}</span> : null}
      </div>

      <WishlistButton
        variant="card"
        productId={product.id}
        productName={product.name}
        returnTo={`/products/${product.slug}`}
      />

      <div className={styles.body}>
        <h3 className={styles.name}>
          {/* The link's ::after covers the card, so the whole card is one click target with one accessible name. */}
          <Link href={`/products/${product.slug}`} className={styles.link}>
            {product.name}
          </Link>
        </h3>
        {product.summary ? <p className={styles.summary}>{product.summary}</p> : null}
        {/* Shown only when real customers have reviewed the product. */}
        {product.rating ? <RatingLine rating={product.rating} size="small" /> : <span className={styles.noRating}>No reviews yet</span>}
        <div className={styles.foot}>
          <Price
            priceMinor={product.priceMinor}
            compareAtPriceMinor={product.compareAtPriceMinor}
            currency={product.currency}
            from={product.hasPriceRange}
          />
          <CardCartButton
            productName={product.name}
            productSlug={product.slug}
            variantId={product.quickAddVariantId}
            inStock={product.inStock}
          />
        </div>
      </div>
    </article>
  );
}

export function ProductGrid({ products, priorityCount = 0 }: { products: ProductCardData[]; priorityCount?: number }) {
  return (
    <ul className={styles.grid}>
      {products.map((product, index) => (
        <li key={product.id}>
          <ProductCard product={product} priority={index < priorityCount} />
        </li>
      ))}
    </ul>
  );
}

export function ProductGridSkeleton({ count = 4 }: { count?: number }) {
  return (
    <div role="status" aria-live="polite">
      <span className="visually-hidden">Loading products</span>
      <ul className={styles.grid} aria-hidden="true">
        {Array.from({ length: count }, (_, index) => (
          <li key={index} className={styles.skeleton}>
            <span className={styles.skeletonMedia} />
            <span className={styles.skeletonLine} />
            <span className={`${styles.skeletonLine} ${styles.skeletonShort}`} />
          </li>
        ))}
      </ul>
    </div>
  );
}
