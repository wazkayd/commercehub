import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Breadcrumbs, type Crumb } from "@/components/storefront/Breadcrumbs";
import { ProductGrid } from "@/components/storefront/ProductCard";
import { ProductView } from "@/components/storefront/ProductView";
import { Reviews } from "@/components/storefront/Reviews";
import { PanelSkeleton, StatePanel } from "@/components/ui/StatePanel";
import { fetchProduct } from "@/lib/server/storefront";
import styles from "./page.module.css";

interface ProductPageProps {
  params: Promise<{ slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export async function generateMetadata({ params }: ProductPageProps): Promise<Metadata> {
  const { slug } = await params;
  const result = await fetchProduct(slug);
  if (!result.ok) return { title: "Product not found" };

  const { product } = result.data;
  const description = product.description.replace(/\s+/g, " ").slice(0, 160) || `${product.name} at CommerceHub.`;
  const image = product.images[0];
  return {
    title: product.name,
    description,
    alternates: { canonical: `/products/${product.slug}` },
    openGraph: {
      title: product.name,
      description,
      type: "website",
      ...(image ? { images: [{ url: image.url, alt: image.altText }] } : {}),
    },
  };
}

export default function ProductPage({ params, searchParams }: ProductPageProps) {
  return (
    <Suspense fallback={<PanelSkeleton label="Loading the product" />}>
      <Product params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function Product({ params, searchParams }: ProductPageProps) {
  const [{ slug }, query] = await Promise.all([params, searchParams]);
  const rawReviewPage = Number(Array.isArray(query.reviews) ? query.reviews[0] : query.reviews);
  const reviewPage = Number.isInteger(rawReviewPage) && rawReviewPage >= 1 && rawReviewPage <= 1000 ? rawReviewPage : 1;
  const result = await fetchProduct(slug);

  if (!result.ok) {
    if (result.reason === "not_found") notFound();
    return (
      <StatePanel headingLevel="h1" title="We could not load this product" actions={<Link href={`/products/${slug}`}>Try again</Link>}>
        The store is having trouble right now. Please try again in a moment.
      </StatePanel>
    );
  }

  const { product, related } = result.data;
  const crumbs: Crumb[] = [
    { label: "Home", href: "/" },
    { label: "Shop", href: "/shop" },
  ];
  if (product.category.parent) {
    crumbs.push({ label: product.category.parent.name, href: `/shop?category=${product.category.parent.slug}` });
  }
  crumbs.push({ label: product.category.name, href: `/shop?category=${product.category.slug}` }, { label: product.name });

  return (
    <>
      <Breadcrumbs items={crumbs} />
      {/* Keyed by product so moving between products never keeps the previous selection. */}
      <ProductView key={product.id} product={product} />

      {/* Reviews load separately, so a slow or failed review request never holds up the product. */}
      <Suspense fallback={<PanelSkeleton label="Loading reviews" />}>
        <Reviews slug={product.slug} productName={product.name} page={reviewPage} />
      </Suspense>

      {related.length > 0 ? (
        <section aria-labelledby="related-title" className={styles.related}>
          <h2 id="related-title" className={styles.relatedTitle}>
            More from {product.category.name}
          </h2>
          <ProductGrid products={related} />
        </section>
      ) : null}
    </>
  );
}
