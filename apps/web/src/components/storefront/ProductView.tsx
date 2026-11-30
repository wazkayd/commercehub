"use client";

import type { Availability, StorefrontProduct } from "@commercehub/contracts";
import Image from "next/image";
import { useState } from "react";
import { AddToCart } from "../cart/AddToCart";
import { Price } from "./Price";
import styles from "./ProductView.module.css";
import { RatingLine } from "./Stars";
import { WishlistButton } from "./WishlistButton";

const AVAILABILITY: Record<Availability, { label: string; className: string | undefined }> = {
  in_stock: { label: "In stock", className: styles.inStock },
  low_stock: { label: "Low stock", className: styles.lowStock },
  out_of_stock: { label: "Out of stock", className: styles.outOfStock },
};

/** Opens on the first version that can actually be bought. */
function initialVariantId(product: StorefrontProduct): string {
  const available = product.variants.find((variant) => variant.availability !== "out_of_stock");
  return (available ?? product.variants[0]!).id;
}

export function ProductView({ product }: { product: StorefrontProduct }) {
  const [variantId, setVariantId] = useState(() => initialVariantId(product));
  const [imageIndex, setImageIndex] = useState(0);

  const variant = product.variants.find((candidate) => candidate.id === variantId) ?? product.variants[0]!;
  const image = product.images[imageIndex] ?? product.images[0];
  const availability = AVAILABILITY[variant.availability];

  return (
    <div className={styles.layout}>
      <div className={styles.gallery}>
        <div className={styles.mainImage}>
          {image ? (
            <Image
              src={image.url}
              alt={image.altText}
              fill
              sizes="(max-width: 900px) 100vw, 560px"
              priority
              unoptimized
              className={styles.image}
            />
          ) : (
            <span className={styles.noImage}>No image yet</span>
          )}
        </div>
        {product.images.length > 1 ? (
          <ul className={styles.thumbs} aria-label="Product images">
            {product.images.map((thumb, index) => (
              <li key={thumb.id}>
                <button
                  type="button"
                  className={styles.thumb}
                  aria-label={`Show image ${index + 1} of ${product.images.length}: ${thumb.altText}`}
                  aria-current={index === imageIndex ? "true" : undefined}
                  onClick={() => setImageIndex(index)}
                >
                  <Image src={thumb.url} alt="" width={72} height={72} unoptimized className={styles.thumbImage} />
                </button>
              </li>
            ))}
          </ul>
        ) : null}
      </div>

      <div className={styles.info}>
        <h1 className={styles.name}>{product.name}</h1>

        {product.rating ? (
          <a href="#reviews" aria-label={`Rated ${product.rating.average.toFixed(1)} out of 5. Jump to reviews`}>
            <RatingLine rating={product.rating} />
          </a>
        ) : null}

        {/* Price and availability change with the chosen version; announce the change. */}
        <div aria-live="polite" className={styles.priceBlock}>
          <Price
            priceMinor={variant.priceMinor}
            compareAtPriceMinor={variant.compareAtPriceMinor}
            currency={variant.currency}
            size="detail"
          />
          <p className={`${styles.availability} ${availability.className ?? ""}`}>
            <span className={styles.dot} aria-hidden="true" />
            {availability.label}
          </p>
        </div>

        {product.optionName ? (
          <fieldset className={styles.options}>
            <legend className={styles.optionLegend}>
              {product.optionName}: <span className={styles.optionCurrent}>{variant.optionValue}</span>
            </legend>
            <div className={styles.optionList}>
              {product.variants.map((option) => (
                <label key={option.id} className={styles.option}>
                  <input
                    type="radio"
                    name="variant"
                    value={option.id}
                    checked={option.id === variant.id}
                    onChange={() => setVariantId(option.id)}
                    className={styles.optionInput}
                  />
                  <span className={styles.optionLabel}>
                    {option.optionValue}
                    {option.availability === "out_of_stock" ? <span className={styles.optionNote}> (out of stock)</span> : null}
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
        ) : null}

        {/* Keyed by variant: choosing another version resets the quantity and any message. */}
        <AddToCart
          key={variant.id}
          variant={variant}
          itemLabel={variant.optionValue ? `${product.name}, ${variant.optionValue}` : product.name}
        />

        <div>
          <WishlistButton productId={product.id} productName={product.name} returnTo={`/products/${product.slug}`} />
        </div>

        {product.description ? (
          <section aria-labelledby="description-title" className={styles.description}>
            <h2 id="description-title" className={styles.sectionTitle}>
              Description
            </h2>
            {product.description.split(/\n{2,}/).map((paragraph, index) => (
              <p key={index}>{paragraph}</p>
            ))}
          </section>
        ) : null}

        <p className={styles.sku}>SKU: {variant.sku}</p>
      </div>
    </div>
  );
}
