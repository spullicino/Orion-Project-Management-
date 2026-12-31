import { ProductsSkeleton } from "@/components/ui/page-skeletons";

/** Shown at once while the product list loads: the same layout, and "Loading products…" in words. */
export default function Loading() {
  return <ProductsSkeleton />;
}
