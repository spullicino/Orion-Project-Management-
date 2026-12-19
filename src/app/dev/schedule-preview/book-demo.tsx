"use client";

import { BookingDialog } from "@/components/aftersales/booking-dialog";
import type { AsPerson, BookTarget } from "@/types/aftersales";

/** Development-only: the Book dialog open over the preview. */
export function BookDemo({ target, people, today }: { target: BookTarget; people: AsPerson[]; today: string }) {
  return <BookingDialog target={target} people={people} defaultDate={today} onClose={() => {}} />;
}
