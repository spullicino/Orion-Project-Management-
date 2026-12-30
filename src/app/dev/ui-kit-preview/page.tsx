import { notFound } from "next/navigation";
import { Preview } from "./preview";

/** Development-only: the shared StatusBadge, EmptyState, FilterChips and SectionTabs (not used by any screen yet). */
export default function UiKitPreview() {
  if (process.env.NODE_ENV !== "development") notFound();
  return <Preview />;
}
