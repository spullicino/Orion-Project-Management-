import { notFound } from "next/navigation";
import { SearchButton, SearchDialog } from "@/components/layout/search";

/** Development-only: the search (results come from the database; the screenshot script fakes them). */
export default function SearchPreview() {
  if (process.env.NODE_ENV !== "development") notFound();
  return (
    <main className="grid gap-4 p-4">
      <SearchButton />
      <SearchButton withLabel />
      <SearchDialog role="manager" />
    </main>
  );
}
