import type { Metadata } from "next";
import Link from "next/link";
import { StatePanel } from "@/components/ui/StatePanel";

export const metadata: Metadata = { title: "Page not found" };

export default function StorefrontNotFound() {
  return (
    <StatePanel
      headingLevel="h1"
      title="We could not find that page"
      actions={
        <>
          <Link href="/shop">Browse all products</Link>
          <Link href="/">Go to the home page</Link>
        </>
      }
    >
      The product may no longer be available, or the link may be wrong.
    </StatePanel>
  );
}
