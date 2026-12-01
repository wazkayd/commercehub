import { adminCategoryListSchema } from "@commercehub/contracts";
import type { Metadata } from "next";
import { Suspense } from "react";
import { LoadFailure, PageHeader } from "@/components/admin/AdminPage";
import { CategoryManager } from "@/components/admin/CategoryManager";
import { PanelSkeleton } from "@/components/ui/StatePanel";
import { serverApiGet } from "@/lib/server/api";

export const metadata: Metadata = { title: "Categories" };
export const instant = false;

export default function CategoriesPage() {
  return (
    <>
      <PageHeader title="Categories" back={{ href: "/admin/products", label: "Products" }} />
      <Suspense fallback={<PanelSkeleton label="Loading categories" />}>
        <Categories />
      </Suspense>
    </>
  );
}

async function Categories() {
  const result = await serverApiGet("/admin/categories", adminCategoryListSchema);
  if (!result.ok) return <LoadFailure reason={result.reason} retryHref="/admin/categories" what="list" />;
  return <CategoryManager categories={result.data.items} />;
}
