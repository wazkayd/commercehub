"use client";

import Image from "next/image";
import Link from "next/link";
import { useState } from "react";
import { ArrowRightIcon } from "../icons";
import styles from "./Hero.module.css";

interface Slide {
  eyebrow: string;
  title: string;
  lede: string;
  image: string;
  /** Where the subject sits in the photograph, so cropping keeps it in view. */
  focus: string;
  primary: { label: string; href: string };
  secondary: { label: string; href: string };
}

/** Photographs are local files; their sources are listed in ATTRIBUTION.md. */
const SLIDES: Slide[] = [
  {
    eyebrow: "New season collection",
    title: "Everyday Essentials, Elevated",
    lede: "Modern, high-quality products for your home, work and lifestyle.",
    image: "/images/hero-living-room.jpg",
    focus: "70% 60%",
    primary: { label: "Shop Collection", href: "/shop" },
    secondary: { label: "Explore Categories", href: "#categories" },
  },
  {
    eyebrow: "Home and living",
    title: "Comfort in the Details",
    lede: "Cushions, candles and ceramics that make a room feel finished.",
    image: "/images/hero-cushion.jpg",
    focus: "70% 50%",
    primary: { label: "Shop Home & Living", href: "/shop?category=home-living" },
    secondary: { label: "See Decor", href: "/shop?category=decor" },
  },
  {
    eyebrow: "Decor",
    title: "Shapes Worth Displaying",
    lede: "Hand-finished vases in soft, earthy tones for shelves and tables.",
    image: "/images/hero-vases.jpg",
    focus: "60% 60%",
    primary: { label: "Shop Decor", href: "/shop?category=decor" },
    secondary: { label: "On Sale Now", href: "/shop?sale=true" },
  },
  {
    eyebrow: "Fashion and lifestyle",
    title: "Carry It Your Way",
    lede: "Bags, wallets and everyday accessories made to last.",
    image: "/images/hero-tote.jpg",
    focus: "60% 70%",
    primary: { label: "Shop Fashion & Lifestyle", href: "/shop?category=fashion-lifestyle" },
    secondary: { label: "New Arrivals", href: "/shop?sort=newest" },
  },
];

/**
 * The home page banner. Slides change only when the visitor picks one: nothing moves by
 * itself, so there is no motion to pause and nothing is lost by reading slowly.
 */
export function Hero() {
  const [index, setIndex] = useState(0);
  const slide = SLIDES[index]!;

  return (
    <section className={styles.hero} aria-roledescription="carousel" aria-label="Featured collections">
      <div className={styles.media} aria-hidden="true">
        {SLIDES.map((item, position) => (
          <Image
            key={item.image}
            src={item.image}
            alt=""
            fill
            sizes="(max-width: 800px) 100vw, 1240px"
            priority={position === 0}
            loading={position === 0 ? undefined : "lazy"}
            className={`${styles.image} ${position === index ? styles.imageShown : ""}`}
            style={{ objectPosition: item.focus }}
          />
        ))}
        <div className={styles.fade} />
      </div>

      <div className={styles.content} aria-live="polite">
        <p className={styles.eyebrow}>{slide.eyebrow}</p>
        {/* The first slide's title is the page heading; the others are announced as it changes. */}
        <h1 className={styles.title}>{slide.title}</h1>
        <p className={styles.lede}>{slide.lede}</p>
        <div className={styles.actions}>
          <Link href={slide.primary.href} className={styles.primary}>
            {slide.primary.label} <ArrowRightIcon width={18} height={18} />
          </Link>
          <Link href={slide.secondary.href} className={styles.secondary}>
            {slide.secondary.label}
          </Link>
        </div>
      </div>

      <div className={styles.dots} role="group" aria-label="Choose a slide">
        {SLIDES.map((item, position) => (
          <button
            key={item.image}
            type="button"
            className={styles.dot}
            aria-label={`Slide ${position + 1} of ${SLIDES.length}: ${item.title}`}
            aria-current={position === index ? "true" : undefined}
            onClick={() => setIndex(position)}
          />
        ))}
      </div>
    </section>
  );
}
