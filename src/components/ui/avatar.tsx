"use client";

import * as React from "react";
import { cn, initials } from "@/lib/utils";

type Person = { first_name?: string | null; last_name?: string | null; email?: string | null };

/**
 * Round avatar with initials fallback. `src` must already be a usable URL (signed or https).
 * A photo that fails to load (expired link, offline, removed) shows the initials too —
 * never an empty grey circle.
 */
export function UserAvatar({
  person,
  src,
  size = 36,
  className,
  eager = false,
}: {
  person: Person;
  src?: string | null;
  size?: number;
  className?: string;
  /** Load straight away (the big photo on Profile) rather than when scrolled to. */
  eager?: boolean;
}) {
  // Which photo failed to load (a new src gets a fresh try).
  const [failed, setFailed] = React.useState<string | null>(null);
  const showPhoto = !!src && failed !== src;
  // A photo can fail before the page is interactive (then onError never runs): check once mounted.
  const img = React.useRef<HTMLImageElement>(null);
  React.useEffect(() => {
    const el = img.current;
    if (el && src && el.complete && el.naturalWidth === 0) setFailed(src);
  }, [src]);
  const label = [person.first_name, person.last_name].filter(Boolean).join(" ") || person.email || "User";
  return (
    <span
      className={cn(
        "relative inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-secondary font-semibold text-primary",
        className,
      )}
      style={{ width: size, height: size, fontSize: Math.max(11, size * 0.38) }}
      title={label}
    >
      {showPhoto ? (
        // eslint-disable-next-line @next/next/no-img-element -- signed URLs change; plain img avoids optimiser cache churn
        <img ref={img} src={src} alt={label} className="size-full object-cover" loading={eager ? "eager" : "lazy"} referrerPolicy="no-referrer" onError={() => setFailed(src)} data-avatar="photo" />
      ) : (
        <span aria-label={label} data-avatar="initials">
          {initials(person)}
        </span>
      )}
    </span>
  );
}
