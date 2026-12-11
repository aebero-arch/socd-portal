import type { ReactNode } from "react";
import { DELIVERABLE_LABEL, type DeliverableState } from "@/lib/deliverable";

/**
 * Shared pieces for the PAP Monitoring tables, so the All Provinces and province
 * tabs look the same: header and cell styles, the frequency and period rows, and
 * the status pill.
 */

export const thCls =
  "px-4 py-2.5 text-left text-[11px] font-medium text-ink-400 whitespace-nowrap align-bottom";
export const tdCls = "px-4 py-3 align-top";

/** A small colour cue per frequency, used only on its section row. */
const FREQ_DOT: Record<string, string> = {
  monthly: "bg-sky-500",
  quarterly: "bg-violet-500",
  "one-time": "bg-amber-500",
};

/** The Monthly / Quarterly / One-time row that opens a section of the table. */
export function CategoryRow({ catKey, title, count, colSpan }: { catKey: string; title: string; count: number; colSpan: number }) {
  return (
    <tr className="border-t border-border bg-ink-50/60">
      <td colSpan={colSpan} className="px-4 py-2">
        <span className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-ink-700">
          <span className={`h-1.5 w-1.5 rounded-full ${FREQ_DOT[catKey] ?? "bg-ink-400"}`} aria-hidden />
          {title}
          <span className="font-normal normal-case tracking-normal text-ink-400">
            {count} deliverable{count === 1 ? "" : "s"}
          </span>
        </span>
      </td>
    </tr>
  );
}

/** A month or quarter heading inside a section. */
export function PeriodRow({ title, count, colSpan }: { title: string; count: number; colSpan: number }) {
  return (
    <tr className="border-t border-border/70">
      <td colSpan={colSpan} className="px-4 pt-3 pb-1">
        <span className="text-xs font-semibold text-ink">{title}</span>
        <span className="ml-2 text-[11px] text-ink-400">{count}</span>
      </td>
    </tr>
  );
}

const PILL: Record<DeliverableState, string> = {
  upcoming: "bg-ink-50 text-ink-400",
  due_soon: "bg-amber-50 text-amber-800",
  overdue: "bg-red-50 text-red-700",
  on_time: "bg-emerald-50 text-emerald-700",
  late: "bg-orange-50 text-orange-700",
};
const DOT: Record<DeliverableState, string> = {
  upcoming: "bg-ink-400/50",
  due_soon: "bg-amber-500",
  overdue: "bg-red-500",
  on_time: "bg-emerald-500",
  late: "bg-orange-500",
};

/** Upcoming, due soon, overdue, on time or late, as a quiet pill. */
export function StatusPill({ state, children }: { state: DeliverableState; children?: ReactNode }) {
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-medium whitespace-nowrap ${PILL[state]}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${DOT[state]}`} aria-hidden />
      {children ?? DELIVERABLE_LABEL[state]}
    </span>
  );
}

/** Quiet secondary button used in the page toolbars. */
export const toolBtn =
  "inline-flex items-center gap-1.5 h-8 rounded-md border border-border bg-surface px-3 text-xs font-medium text-ink-700 hover:bg-ink-50 hover:text-ink transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed";

/** Compact select used in the page toolbars. */
export const toolSelect =
  "h-8 rounded-md border border-border bg-surface pl-2.5 pr-7 text-xs text-ink focus:outline-none focus:ring-2 focus:ring-accent/20 cursor-pointer";
