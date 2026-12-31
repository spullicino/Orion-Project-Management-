import { FormSheetSkeleton } from "@/components/forms/form-sheet";

/** Opening New project: the form's frame at once (not the projects list's shape). */
export default function Loading() {
  return <FormSheetSkeleton title="New project" size="lg" />;
}
