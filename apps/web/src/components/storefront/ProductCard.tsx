import type { ProductCard as ProductCardData } from "@commercehub/contracts";
import Image from "next/image";
import Link from "next/link";
import { Price } from "./Price";
import styles from "./ProductCard.module.css";
import { RatingLine } from "./Stars";

interface ProductCardProps {
  product: ProductCardData;
  /** Set on cards visible without scrolling so their images load first. */
  priority?: boolean;
}

export function ProductCard({ product, priority = false }: ProductCardProps) {
  const onSale = product.compareAtPriceMinor !== null && product.compareAtPriceMinor > product.priceMinor;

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
        {!product.inStock ? (
          <span className={`${styles.badge} ${styles.badgeOut}`}>Out of stock</span>
        ) : onSale ? (
          <span className={`${styles.badge} ${styles.badgeSale}`}>Sale</span>
        ) : null}
      </div>
      <div className={styles.body}>
        <p className={styles.category}>{product.categoryName}</p>
        <h3 className={styles.name}>
          {/* The link's ::after covers the card, so the whole card is one click target with one accessible name. */}
          <Link href={`/products/${product.slug}`} className={styles.link}>
            {product.name}
          </Link>
        </h3>
        {/* Shown only when real customers have reviewed the product. */}
        {product.rating ? <RatingLine rating={product.rating} size="small" /> : null}
        <Price
          priceMinor={product.priceMinor}
          compareAtPriceMinor={product.compareAtPriceMinor}
          currency={product.currency}
          from={product.hasPriceRange}
        />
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
