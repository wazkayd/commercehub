import Link from "next/link";
import styles from "./page.module.css";

export default function HomePage() {
  return (
    <section className={styles.hero} aria-labelledby="hero-title">
      <p className={styles.eyebrow}>New season collection</p>
      <h1 id="hero-title" className={styles.title}>
        Everyday essentials, elevated
      </h1>
      <p className={styles.lede}>Modern, high-quality products for your home, work and lifestyle.</p>
      <div className={styles.actions}>
        <Link href="/shop" className={styles.primary}>
          Shop collection
        </Link>
      </div>
    </section>
  );
}
