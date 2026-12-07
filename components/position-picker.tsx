"use client";

import { useId, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";
import { PSO_POSITIONS } from "@/lib/types";

/**
 * Position field: type to search the PSO positions, or pick from the list.
 * Other titles (e.g. RSSO positions) can still be typed in. Submits as `name`.
 */
export default function PositionPicker({
  name,
  defaultValue = "",
  required,
  options = PSO_POSITIONS,
}: {
  name: string;
  defaultValue?: string;
  required?: boolean;
  options?: readonly string[];
}) {
  const [value, setValue] = useState(defaultValue);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const listId = useId();
  const inputRef = useRef<HTMLInputElement>(null);

  const q = value.trim().toLowerCase();
  // Show everything while the field holds an exact option, so the list stays useful when reopened.
  const exact = options.some((o) => o.toLowerCase() === q);
  const shown = !q || exact ? options : options.filter((o) => o.toLowerCase().includes(q));

  function choose(option: string) {
    setValue(option);
    setOpen(false);
    inputRef.current?.focus();
  }

  return (
    <div className="relative">
      <input
        ref={inputRef}
        type="text"
        name={name}
        required={required}
        value={value}
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={open && shown[active] ? `${listId}-${active}` : undefined}
        autoComplete="off"
        placeholder="Search or choose a position"
        onChange={(e) => {
          setValue(e.target.value);
          setOpen(true);
          setActive(0);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 120)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setOpen(true);
            setActive((i) => Math.min(i + 1, shown.length - 1));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setActive((i) => Math.max(i - 1, 0));
          } else if (e.key === "Enter" && open && shown[active]) {
            e.preventDefault();
            choose(shown[active]);
          } else if (e.key === "Escape") {
            setOpen(false);
          }
        }}
        className="w-full rounded-md border border-border bg-background pl-3 pr-9 py-2 text-sm placeholder:text-ink-400/50 focus:outline-none focus:ring-2 focus:ring-accent/20 transition-all text-ink font-body"
      />
      <button
        type="button"
        tabIndex={-1}
        aria-label="Show positions"
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => {
          setOpen((o) => !o);
          inputRef.current?.focus();
        }}
        className="absolute inset-y-0 right-0 flex items-center px-2.5 text-ink-400 hover:text-ink cursor-pointer"
      >
        <ChevronDown size={15} />
      </button>
      {open && (
        <ul
          id={listId}
          role="listbox"
          className="absolute z-50 mt-1 max-h-60 w-full overflow-auto rounded-md border border-border bg-surface py-1 shadow-lg"
        >
          {shown.length === 0 ? (
            <li className="px-3 py-2 text-xs text-ink-400">No match. The position will be saved as typed.</li>
          ) : (
            shown.map((o, i) => (
              <li
                key={o}
                id={`${listId}-${i}`}
                role="option"
                aria-selected={i === active}
                onMouseDown={(e) => e.preventDefault()}
                onMouseEnter={() => setActive(i)}
                onClick={() => choose(o)}
                className={`px-3 py-1.5 text-sm cursor-pointer ${i === active ? "bg-accent-50 text-accent-600" : "text-ink"}`}
              >
                {o}
              </li>
            ))
          )}
        </ul>
      )}
    </div>
  );
}
