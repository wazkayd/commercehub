import { adminCategoryListSchema } from "@commercehub/contracts";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { LoadFailure, PageHeader } from "@/components/admin/AdminPage";
import { ProductForm } from "@/components/admin/ProductForm";
import { PanelSkeleton, StatePanel } from "@/components/ui/StatePanel";
import { serverApiGet } from "@/lib/server/api";

export const metadata: Metadata = { title: "Add product" };
export const instant = false;

export default function NewProductPage() {
  return (
    <>
      <PageHeader title="Add product" back={{ href: "/admin/products", label: "Products" }} />
      <Suspense fallback={<PanelSkeleton label="Loading the product form" />}>
        <NewProduct />
      </Suspense>
    </>
  );
}

async function NewProduct() {
  const categories = await serverApiGet("/admin/categories", adminCategoryListSchema);
  if (!categories.ok) return <LoadFailure reason={categories.reason} retryHref="/admin/products/new" what="form" />;

  if (categories.data.items.length === 0) {
    return (
      <StatePanel title="Create a category first" actions={<Link href="/admin/categories">Go to categories</Link>}>
        Every product belongs to a category, and there are none yet.
      </StatePanel>
    );
  }
  return <ProductForm categories={categories.data.items} />;
}
