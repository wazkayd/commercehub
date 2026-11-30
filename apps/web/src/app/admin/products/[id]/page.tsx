import { adminCategoryListSchema, adminProductResponseSchema } from "@commercehub/contracts";
import type { Metadata } from "next";
import { Suspense } from "react";
import { LoadFailure, PageHeader, ProductStatusBadge } from "@/components/admin/AdminPage";
import styles from "@/components/admin/admin.module.css";
import { ImageManager } from "@/components/admin/ImageManager";
import { ProductForm } from "@/components/admin/ProductForm";
import { Alert } from "@/components/ui/Alert";
import { PanelSkeleton } from "@/components/ui/StatePanel";
import { serverApiGet } from "@/lib/server/api";

export const metadata: Metadata = { title: "Edit product" };
export const instant = false;

interface EditProductPageProps {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default function EditProductPage(props: EditProductPageProps) {
  return (
    <Suspense
      fallback={
        <>
          <PageHeader title="Edit product" back={{ href: "/admin/products", label: "Products" }} />
          <PanelSkeleton label="Loading the product" />
        </>
      }
    >
      <EditProduct {...props} />
    </Suspense>
  );
}

async function EditProduct({ params, searchParams }: EditProductPageProps) {
  const [{ id }, query] = await Promise.all([params, searchParams]);
  const [product, categories] = await Promise.all([
    serverApiGet(`/admin/products/${encodeURIComponent(id)}`, adminProductResponseSchema),
    serverApiGet("/admin/categories", adminCategoryListSchema),
  ]);

  const failure = !product.ok ? product : !categories.ok ? categories : null;
  if (failure || !product.ok || !categories.ok) {
    return (
      <>
        <PageHeader title="Edit product" back={{ href: "/admin/products", label: "Products" }} />
        <LoadFailure reason={failure?.reason ?? "unavailable"} retryHref="/admin/products" what="product" />
      </>
    );
  }

  const current = product.data.product;
  return (
    <>
      <PageHeader
        title={current.name}
        back={{ href: "/admin/products", label: "Products" }}
        actions={<ProductStatusBadge status={current.status} />}
      />
      <div className={styles.stackLarge}>
        {query.created ? <Alert tone="success">Product created. You can now add images.</Alert> : null}
        <div className={styles.split}>
          {/* Keyed by id so navigating between products never reuses another product's form state. */}
          <ProductForm key={current.id} categories={categories.data.items} product={current} />
          <ImageManager productId={current.id} images={current.images} />
        </div>
      </div>
    </>
  );
}
