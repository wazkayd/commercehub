"use client";

import {
  DELIVERY_OPTIONS,
  discountPercent,
  formatMoney,
  parseDescription,
  type Availability,
  type StorefrontProduct,
} from "@commercehub/contracts";
import Image from "next/image";
import { useRef, useState } from "react";
import { AddToCart } from "../cart/AddToCart";
import { BoltIcon, CloseIcon, ExpandIcon, PinIcon, ReturnIcon, TruckIcon } from "../icons";
import { featureIcon } from "./feature-icons";
import { Price } from "./Price";
import styles from "./ProductView.module.css";
import { RatingLine } from "./Stars";
import { swatchColour } from "./swatches";
import { WishlistButton } from "./WishlistButton";

const AVAILABILITY: Record<Availability, { label: string; className: string | undefined }> = {
  in_stock: { label: "In stock", className: styles.inStock },
  low_stock: { label: "Low stock", className: styles.lowStock },
  out_of_stock: { label: "Out of stock", className: styles.outOfStock },
};

const whole = (minor: number, currency: string) => formatMoney(minor, currency).replace(/\.00$/, "");

/** Opens on the first version that can actually be bought. */
function initialVariantId(product: StorefrontProduct): string {
  const available = product.variants.find((variant) => variant.availability !== "out_of_stock");
  return (available ?? product.variants[0]!).id;
}

export function ProductView({ product }: { product: StorefrontProduct }) {
  const [variantId, setVariantId] = useState(() => initialVariantId(product));
  const zoomRef = useRef<HTMLDialogElement>(null);

  const variantIndex = Math.max(0, product.variants.findIndex((candidate) => candidate.id === variantId));
  const variant = product.variants[variantIndex]!;
  const availability = AVAILABILITY[variant.availability];
  const currency = variant.currency;

  // When every version has a recognisable colour, show swatches instead of text buttons.
  const swatches = product.variants.map((option) => swatchColour(option.optionValue));
  const useSwatches = product.optionName !== null && swatches.every((colour) => colour !== null);
  // Colour products list one photograph per colour first, in the same order as the versions,
  // so choosing a colour can show that colour's photograph.
  const imagesFollowVariants = useSwatches && product.images.length >= product.variants.length;

  const [imageIndex, setImageIndex] = useState(() => (imagesFollowVariants ? variantIndex : 0));
  const image = product.images[imageIndex] ?? product.images[0];

  function chooseVariant(id: string, index: number) {
    setVariantId(id);
    if (imagesFollowVariants) setImageIndex(index);
  }

  const { summary, paragraphs, features } = parseDescription(product.description);
  const onSale = discountPercent(variant.priceMinor, variant.compareAtPriceMinor) !== null;
  const standard = DELIVERY_OPTIONS.STANDARD;
  const express = DELIVERY_OPTIONS.EXPRESS;

  return (
    <div className={styles.layout}>
      {/* ---- Gallery ---- */}
      <div className={styles.gallery}>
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

        <div className={styles.mainImage}>
          {image ? (
            <>
              <Image
                src={image.url}
                alt={image.altText}
                fill
                sizes="(max-width: 900px) 100vw, 560px"
                priority
                unoptimized
                className={styles.image}
              />
              <button
                type="button"
                className={styles.expand}
                aria-label="View larger image"
                onClick={() => zoomRef.current?.showModal()}
              >
                <ExpandIcon width={18} height={18} />
              </button>
            </>
          ) : (
            <span className={styles.noImage}>No image yet</span>
          )}
        </div>
      </div>

      {/* ---- Buying ---- */}
      <div className={styles.info}>
        {onSale ? <p className={styles.saleBadge}>Sale</p> : null}
        <h1 className={styles.name}>{product.name}</h1>

        {product.rating ? (
          <a
            href="#reviews"
            className={styles.ratingLink}
            aria-label={`Rated ${product.rating.average.toFixed(1)} out of 5. Jump to reviews`}
          >
            <RatingLine rating={product.rating} verbose />
          </a>
        ) : null}

        {summary ? <p className={styles.summary}>{summary}</p> : null}

        {/* Price and availability change with the chosen version; announce the change. */}
        <div aria-live="polite" className={styles.priceBlock}>
          <Price priceMinor={variant.priceMinor} compareAtPriceMinor={variant.compareAtPriceMinor} currency={currency} size="detail" />
          <p className={styles.availabilityLine}>
            <span className={`${styles.availability} ${availability.className ?? ""}`}>{availability.label}</span>
            {variant.availability !== "out_of_stock" ? (
              <span className={styles.ships}>
                <span aria-hidden="true">•</span> Ships within 24 hours
              </span>
            ) : null}
          </p>
        </div>

        {product.optionName ? (
          <fieldset className={styles.options}>
            <legend className={styles.optionLegend}>
              {product.optionName}: <span className={styles.optionCurrent}>{variant.optionValue}</span>
            </legend>
            <div className={styles.optionList}>
              {product.variants.map((option, index) => {
                const soldOut = option.availability === "out_of_stock";
                return (
                  <label key={option.id} className={useSwatches ? styles.swatchOption : styles.option}>
                    <input
                      type="radio"
                      name="variant"
                      value={option.id}
                      checked={option.id === variant.id}
                      onChange={() => chooseVariant(option.id, index)}
                      className={styles.optionInput}
                    />
                    {useSwatches ? (
                      <>
                        <span
                          className={`${styles.swatch} ${soldOut ? styles.swatchSoldOut : ""}`}
                          style={{ background: swatches[index]! }}
                          aria-hidden="true"
                        />
                        <span className="visually-hidden">
                          {option.optionValue}
                          {soldOut ? " (out of stock)" : ""}
                        </span>
                      </>
                    ) : (
                      <span className={styles.optionLabel}>
                        {option.optionValue}
                        {soldOut ? <span className={styles.optionNote}> (out of stock)</span> : null}
                      </span>
                    )}
                  </label>
                );
              })}
            </div>
          </fieldset>
        ) : null}

        {/* Keyed by variant: choosing another version resets the quantity and any message. */}
        <AddToCart
          key={variant.id}
          variant={variant}
          itemLabel={variant.optionValue ? `${product.name}, ${variant.optionValue}` : product.name}
          aside={<WishlistButton productId={product.id} productName={product.name} returnTo={`/products/${product.slug}`} />}
        />

        <section aria-labelledby="delivery-title" className={styles.delivery}>
          <h2 id="delivery-title" className={styles.deliveryTitle}>
            <TruckIcon width={20} height={20} /> Delivery &amp; Returns
          </h2>
          <dl className={styles.deliveryList}>
            <div className={styles.deliveryRow}>
              <dt>
                <PinIcon width={16} height={16} /> {standard.label}
              </dt>
              <dd>
                {standard.estimate}
                <span className={styles.deliveryNote}>
                  {whole(standard.feeMinor, currency)}
                  {standard.freeFromMinor ? <span className={styles.free}> · Free over {whole(standard.freeFromMinor, currency)}</span> : null}
                </span>
              </dd>
            </div>
            <div className={styles.deliveryRow}>
              <dt>
                <BoltIcon width={16} height={16} /> {express.label}
              </dt>
              <dd>
                {express.estimate}
                <span className={styles.deliveryNote}>{whole(express.feeMinor, currency)}</span>
              </dd>
            </div>
            <div className={styles.deliveryRow}>
              <dt>
                <ReturnIcon width={16} height={16} /> Easy returns
              </dt>
              <dd>
                Within 30 days <span className={styles.free}>Free</span>
              </dd>
            </div>
          </dl>
        </section>
      </div>

      {/* ---- Details ---- */}
      <div className={styles.details}>
        {features.length > 0 ? (
          <section aria-labelledby="features-title">
            <h2 id="features-title" className={styles.sectionTitle}>
              Key Features
            </h2>
            <ul className={styles.features}>
              {features.map((feature) => {
                const FeatureIcon = featureIcon(feature);
                return (
                  <li key={feature} className={styles.feature}>
                    <FeatureIcon width={22} height={22} className={styles.featureIcon} />
                    <span>{feature}</span>
                  </li>
                );
              })}
            </ul>
          </section>
        ) : null}

        {paragraphs.length > 0 || (features.length === 0 && summary) ? (
          <section aria-labelledby="description-title" className={styles.description}>
            <h2 id="description-title" className={styles.sectionTitle}>
              Description
            </h2>
            {paragraphs.map((paragraph, index) => (
              <p key={index}>{paragraph}</p>
            ))}
          </section>
        ) : null}

        <p className={styles.sku}>SKU: {variant.sku}</p>
      </div>

      {/* ---- Larger image ---- */}
      {image ? (
        // Closing with Escape and returning focus to the button are built into <dialog>.
        <dialog ref={zoomRef} className={styles.zoom} aria-label={`Larger image: ${image.altText}`}>
          <form method="dialog" className={styles.zoomBar}>
            <button type="submit" className={styles.zoomClose} aria-label="Close larger image">
              <CloseIcon />
            </button>
          </form>
          {/* A plain img: the dialog shows the photograph at its natural proportions. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={image.url} alt={image.altText} className={styles.zoomImage} />
        </dialog>
      ) : null}
    </div>
  );
}
