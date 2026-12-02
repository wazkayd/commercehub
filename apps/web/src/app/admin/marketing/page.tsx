import { discountListSchema } from "@commercehub/contracts";
import type { Metadata } from "next";
import { Suspense } from "react";
import { LoadFailure, PageHeader } from "@/components/admin/AdminPage";
import { DiscountManager } from "@/components/admin/DiscountManager";
import { PanelSkeleton } from "@/components/ui/StatePanel";
import { serverApiGet } from "@/lib/server/api";

export const metadata: Metadata = { title: "Marketing" };
export const instant = false;

export default function MarketingPage() {
  return (
    <>
      <PageHeader title="Marketing" />
      <Suspense fallback={<PanelSkeleton label="Loading discount codes" />}>
        <Discounts />
      </Suspense>
    </>
  );
}

async function Discounts() {
  const result = await serverApiGet("/admin/discounts", discountListSchema);
  if (!result.ok) return <LoadFailure reason={result.reason} retryHref="/admin/marketing" what="page" />;
  return <DiscountManager initial={result.data.items} currency={result.data.currency} />;
}
