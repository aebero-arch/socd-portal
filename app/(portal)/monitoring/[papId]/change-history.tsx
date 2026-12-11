"use client";

import { useState } from "react";
import { History, Loader2 } from "lucide-react";
import { Dialog } from "@/components/dialog";
import { fmtDate, fmtDateTime } from "@/lib/types";
import { getPapChanges } from "@/lib/monitoring-actions";
import type { PapChange } from "@/lib/monitoring-actions";

/** "4 Nov 2026, 3:05 PM" in Manila time. */
const when = (iso: string) => fmtDateTime(iso);

/** A logged value; dates (YYYY-MM-DD) in the same day-first format as the rest of the portal. */
const shown = (v: string | null) => (v == null ? "blank" : /^\d{4}-\d{2}-\d{2}$/.test(v) ? fmtDate(v) : v);

/**
 * "History" button for a province tab: who changed what, from what to what, and
 * when, for that province plus changes to the PAP itself (due dates, names).
 */
export default function ChangeHistoryButton({ papId, office }: { papId: string; office: string }) {
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<PapChange[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function show() {
    setOpen(true);
    setLoading(true);
    setError(null);
    const res = await getPapChanges(papId, office);
    setLoading(false);
    if (res.data) setRows(res.data);
    else setError(res.error ?? "The history couldn't be loaded.");
  }

  return (
    <>
      <button
        type="button"
        onClick={show}
        className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border bg-surface px-3 text-xs font-medium text-ink-700 hover:bg-ink-50 hover:text-ink transition-colors cursor-pointer"
        title="Who changed what, and when"
      >
        <History size={13} /> History
      </button>
      {open && (
        <Dialog title={`Change history · ${office}`} onClose={() => setOpen(false)} size="lg">
          {loading ? (
            <p className="flex items-center gap-2 text-sm text-ink-400">
              <Loader2 size={14} className="animate-spin" /> Loading…
            </p>
          ) : error ? (
            <p className="text-sm text-red-600">{error}</p>
          ) : !rows || rows.length === 0 ? (
            <p className="text-sm text-ink-400">
              No changes recorded yet. Changes made from now on (dates, scores, workload, focal persons, due dates)
              appear here.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left font-mono text-[10px] uppercase tracking-wider text-ink-400 border-b border-border">
                    <th className="py-2 pr-3 font-medium">When</th>
                    <th className="py-2 px-3 font-medium">Who</th>
                    <th className="py-2 px-3 font-medium">What</th>
                    <th className="py-2 pl-3 font-medium">Change</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.id} className="border-b border-border/50 last:border-0 align-top">
                      <td className="py-2 pr-3 whitespace-nowrap text-xs tabular-nums text-ink-400">{when(r.at)}</td>
                      <td className="py-2 px-3 text-ink-700">{r.actor_name ?? "—"}</td>
                      <td className="py-2 px-3">
                        <span className="block text-ink">{r.field}</span>
                        {r.subject && <span className="block text-[11px] text-ink-400">{r.subject}</span>}
                        {r.office === null && (
                          <span className="text-[10px] font-mono text-ink-400/80">all provinces</span>
                        )}
                      </td>
                      <td className="py-2 pl-3 text-xs">
                        <span className="text-ink-400 line-through decoration-ink-400/40">{shown(r.old_value)}</span>
                        <span className="mx-1.5 text-ink-400">→</span>
                        <span className="text-ink font-medium">{shown(r.new_value)}</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Dialog>
      )}
    </>
  );
}
