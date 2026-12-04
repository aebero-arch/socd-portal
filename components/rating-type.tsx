"use client";

import { FA_CATEGORIES, matchFaCategory } from "@/lib/types";
import type { RatingType } from "@/lib/types";

/**
 * Picks which ratings an activity counts toward: IPCR, Field Awards (with one
 * category), both, or neither yet. Used on every activity form in PAP Configuration.
 */
export function RatingTypePicker({
  value,
  onChange,
  disabled,
}: {
  value: RatingType;
  onChange: (next: RatingType) => void;
  disabled?: boolean;
}) {
  const chip = (on: boolean) =>
    `inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border text-xs font-medium transition-colors cursor-pointer disabled:opacity-50 ${
      on
        ? "bg-accent-50 border-accent/40 text-accent-600"
        : "bg-surface border-border text-ink-400 hover:border-ink-400/50"
    }`;

  return (
    <div>
      <p className="block text-[10px] font-mono uppercase tracking-wider text-ink-700 mb-1">Rated for</p>
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          aria-pressed={value.rate_ipcr}
          disabled={disabled}
          onClick={() => onChange({ ...value, rate_ipcr: !value.rate_ipcr })}
          className={chip(value.rate_ipcr)}
        >
          IPCR
        </button>
        <button
          type="button"
          aria-pressed={value.rate_field_awards}
          disabled={disabled}
          onClick={() =>
            onChange({
              ...value,
              rate_field_awards: !value.rate_field_awards,
              fa_category: value.rate_field_awards ? null : value.fa_category,
            })
          }
          className={chip(value.rate_field_awards)}
        >
          Field Awards
        </button>
        {value.rate_field_awards && (
          <select
            aria-label="Field Awards category"
            value={value.fa_category ?? ""}
            disabled={disabled}
            onChange={(e) => onChange({ ...value, fa_category: matchFaCategory(e.target.value) })}
            className="rounded-md border border-border bg-background px-2.5 py-1.5 text-xs text-ink focus:outline-none focus:ring-2 focus:ring-accent/20"
          >
            <option value="">Choose category…</option>
            {FA_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        )}
      </div>
    </div>
  );
}

/**
 * Small labels showing an activity's rating type. With none set, shows
 * "Rating not set" (for RSSO, who can fix it) or nothing (showUnset=false).
 */
export function RatingTypeBadges({ value, showUnset = true }: { value: Partial<RatingType>; showUnset?: boolean }) {
  const base = "text-[9px] px-1.5 py-0.5 rounded border font-mono font-semibold whitespace-nowrap";
  if (!value.rate_ipcr && !value.rate_field_awards) {
    if (!showUnset) return null;
    return <span className={`${base} bg-amber-50 text-amber-700 border-amber-200`}>Rating not set</span>;
  }
  return (
    <>
      {value.rate_ipcr && <span className={`${base} bg-blue-50 text-blue-700 border-blue-200`}>IPCR</span>}
      {value.rate_field_awards && (
        <span className={`${base} bg-purple-50 text-purple-700 border-purple-200`}>
          Field Awards{value.fa_category ? ` · ${value.fa_category}` : ""}
        </span>
      )}
    </>
  );
}
