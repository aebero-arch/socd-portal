"use client";

import { EST_OUTPUTS, FA_CATEGORIES, FA_OUTPUTS, matchEstOutput, matchFaCategory, matchFaOutput, ratingTypeUnset } from "@/lib/types";
import type { RatingType } from "@/lib/types";

/**
 * Picks which ratings an activity counts toward: IPCR, Field Awards (with one
 * category and, for Household, its output), both, or monitoring only (never
 * rated). Used on every activity form in PAP Configuration.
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
  const selectCls =
    "rounded-md border border-border bg-background px-2.5 py-1.5 text-xs text-ink focus:outline-none focus:ring-2 focus:ring-accent/20";

  return (
    <div>
      <p className="block text-[10px] font-mono uppercase tracking-wider text-ink-700 mb-1">Rated for</p>
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          aria-pressed={value.rate_ipcr}
          disabled={disabled}
          onClick={() => onChange({ ...value, rate_ipcr: !value.rate_ipcr, monitoring_only: false })}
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
              fa_output: value.rate_field_awards ? null : value.fa_output,
              monitoring_only: false,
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
            onChange={(e) => {
              const category = matchFaCategory(e.target.value);
              // A tag belongs to its category: keep it only when the category stays the same.
              onChange({ ...value, fa_category: category, fa_output: category === value.fa_category ? value.fa_output : null });
            }}
            className={selectCls}
          >
            <option value="">Choose category…</option>
            {FA_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        )}
        {value.rate_field_awards && value.fa_category === "Household" && (
          <select
            aria-label="Field Awards output"
            value={value.fa_output ?? ""}
            disabled={disabled}
            onChange={(e) => onChange({ ...value, fa_output: matchFaOutput(e.target.value) })}
            className={selectCls}
          >
            <option value="">No NR/DF tag</option>
            {FA_OUTPUTS.map((o) => (
              <option key={o.id} value={o.id}>
                {o.label}
              </option>
            ))}
          </select>
        )}
        {value.rate_field_awards && value.fa_category === "Establishment" && (
          <select
            aria-label="Establishment scoring family"
            value={value.fa_output ?? ""}
            disabled={disabled}
            onChange={(e) => onChange({ ...value, fa_output: matchEstOutput(e.target.value) })}
            className={selectCls}
            title="How this deliverable is scored. Without one it isn't scored yet."
          >
            <option value="">No scoring family</option>
            {[...new Set(EST_OUTPUTS.map((o) => o.group))].map((group) => (
              <optgroup key={group} label={group === "Crops rubric" ? "Crops rubric" : `${group} outputs`}>
                {EST_OUTPUTS.filter((o) => o.group === group).map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.label}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        )}
        <span className="text-[10px] font-mono text-ink-400/60 px-1">or</span>
        <button
          type="button"
          aria-pressed={value.monitoring_only}
          disabled={disabled}
          title="Listed for tracking only, such as a training. Its rating cells stay blank."
          onClick={() =>
            onChange(
              value.monitoring_only
                ? { ...value, monitoring_only: false }
                : { rate_ipcr: false, rate_field_awards: false, fa_category: null, fa_output: null, monitoring_only: true }
            )
          }
          className={chip(value.monitoring_only)}
        >
          Monitoring only
        </button>
      </div>
    </div>
  );
}

/**
 * Small labels showing an activity's rating type. With none set, shows
 * "Rating not set" (for RSSO, who can fix it) or nothing (showUnset=false).
 * Monitoring-only activities show a quiet label for RSSO and nothing for others.
 */
export function RatingTypeBadges({ value, showUnset = true }: { value: Partial<RatingType>; showUnset?: boolean }) {
  const base = "text-[9px] px-1.5 py-0.5 rounded border font-mono font-semibold whitespace-nowrap";
  if (value.monitoring_only) {
    if (!showUnset) return null;
    return <span className={`${base} bg-surface text-ink-400 border-border`}>Monitoring only</span>;
  }
  if (ratingTypeUnset(value)) {
    if (!showUnset) return null;
    return <span className={`${base} bg-amber-50 text-amber-700 border-amber-200`}>Rating not set</span>;
  }
  const output =
    FA_OUTPUTS.find((o) => o.id === value.fa_output) ??
    (() => {
      const est = EST_OUTPUTS.find((o) => o.id === value.fa_output);
      return est ? { id: est.short } : undefined;
    })();
  return (
    <>
      {value.rate_ipcr && <span className={`${base} bg-blue-50 text-blue-700 border-blue-200`}>IPCR</span>}
      {value.rate_field_awards && (
        <span className={`${base} bg-purple-50 text-purple-700 border-purple-200`}>
          Field Awards{value.fa_category ? ` · ${value.fa_category}` : ""}
          {output ? ` · ${output.id}` : ""}
        </span>
      )}
    </>
  );
}
