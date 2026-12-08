"use client";

import { forwardRef, useImperativeHandle, useRef, useState, type ComponentProps } from "react";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

export type MentionPerson = { id: string; name: string };

/** The people tagged in a comment who are still named in its text when it's sent. */
export function keptMentions(body: string, picked: MentionPerson[]) {
  return [...new Set(picked.filter((p) => body.includes(`@${p.name}`)).map((p) => p.id))];
}

/** Comment text with each "@Name" shown in bold. */
export function MentionText({ text, people = [], className }: { text: string; people?: MentionPerson[]; className?: string }) {
  // Known names first (they may have more than two words), then any "@Name Surname".
  const names = people.map((p) => p.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).sort((a, b) => b.length - a.length);
  const pattern = new RegExp(`(${names.length ? `@(?:${names.join("|")})|` : ""}@[A-Z][\\w'-]*(?: [A-Z][\\w'-]*)?)`);
  return (
    <p className={cn("whitespace-pre-wrap break-words text-sm", className)}>
      {text.split(pattern).map((part, i) =>
        part?.startsWith("@") ? (
          <strong key={i} className="font-semibold text-primary">
            {part}
          </strong>
        ) : (
          part
        ),
      )}
    </p>
  );
}

type Props = Omit<ComponentProps<typeof Textarea>, "value" | "onChange"> & {
  value: string;
  onValueChange: (value: string) => void;
  people: MentionPerson[];
  onPick: (person: MentionPerson) => void;
  /** Where the list of names opens: below the box, or above it (for a box at the bottom of a panel). */
  placement?: "below" | "above";
  wrapperClassName?: string;
};

/** A comment box: type @ and pick a person from the list to tag them. */
export const MentionBox = forwardRef<HTMLTextAreaElement, Props>(function MentionBox(
  { value, onValueChange, people, onPick, placement = "below", wrapperClassName, onKeyDown, ...rest },
  ref,
) {
  const box = useRef<HTMLTextAreaElement>(null);
  useImperativeHandle(ref, () => box.current!);
  const [query, setQuery] = useState<string | null>(null);
  const [active, setActive] = useState(0);
  const matches =
    query === null
      ? []
      : people
          .filter((p) => p.name.toLowerCase().split(" ").some((w) => w.startsWith(query.toLowerCase())) || p.name.toLowerCase().startsWith(query.toLowerCase()))
          .slice(0, 6);

  const onType = (next: string) => {
    onValueChange(next);
    const caret = box.current?.selectionStart ?? next.length;
    const m = /(?:^|\s)@([\w'-]*)$/.exec(next.slice(0, caret));
    setQuery(m ? m[1] : null);
    setActive(0);
  };
  const pick = (p: MentionPerson) => {
    const caret = box.current?.selectionStart ?? value.length;
    const before = value.slice(0, caret).replace(/@([\w'-]*)$/, `@${p.name} `);
    onValueChange(before + value.slice(caret));
    onPick(p);
    setQuery(null);
    requestAnimationFrame(() => {
      box.current?.focus();
      box.current?.setSelectionRange(before.length, before.length);
    });
  };

  return (
    <div className={cn("relative min-w-0 flex-1", wrapperClassName)}>
      <Textarea
        ref={box}
        value={value}
        onChange={(e) => onType(e.target.value)}
        onKeyDown={(e) => {
          if (matches.length) {
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              setActive((a) => (a + (e.key === "ArrowDown" ? 1 : matches.length - 1)) % matches.length);
              return;
            }
            if (e.key === "Enter" || e.key === "Tab") {
              e.preventDefault();
              pick(matches[active] ?? matches[0]);
              return;
            }
            if (e.key === "Escape") {
              e.preventDefault();
              setQuery(null);
              return;
            }
          }
          onKeyDown?.(e);
        }}
        aria-autocomplete="list"
        aria-expanded={matches.length > 0}
        {...rest}
      />
      {matches.length > 0 && (
        <ul
          role="listbox"
          aria-label="Tag someone"
          className={cn("absolute left-0 right-0 z-30 grid max-h-60 overflow-y-auto rounded-xl border bg-popover p-1 shadow-lg", placement === "above" ? "bottom-full mb-1" : "top-full mt-1")}
        >
          {matches.map((p, i) => (
            <li key={p.id}>
              <button
                type="button"
                role="option"
                aria-selected={i === active}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => pick(p)}
                className={cn("flex min-h-11 w-full items-center rounded-lg px-3 text-left text-sm hover:bg-accent", i === active && "bg-accent")}
              >
                @{p.name}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
});
