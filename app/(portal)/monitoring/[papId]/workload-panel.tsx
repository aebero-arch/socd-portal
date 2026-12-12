"use client";

import { useState } from "react";
import { AlertCircle, Check, ChevronDown, ChevronRight, Save, Users } from "lucide-react";
import { useSaveStatus } from "@/lib/form-status";
import { savePapWorkload } from "@/lib/workload-actions";
import { periodLabel, workloadFor } from "@/lib/types";
import type { PapWorkload } from "@/lib/types";

const inputCls =
  "w-24 rounded-md border border-border bg-background px-2 py-1 text-sm text-right font-mono text-ink focus:outline-none focus:ring-2 focus:ring-accent/20 disabled:opacity-50";

type Draft = Record<string, { workload: string; responded: string; counts: Record<string, string> }>;

function draftFrom(data: PapWorkload, office: string): Draft {
  const d: Draft = {};
  const keys = [...(data.settings.uniform ? ["all"] : []), ...data.periods];
  const cols = data.settings.count_columns ?? [];
  for (const k of keys) {
    const row = data.rows.find((r) => r.office === office && r.period === k);
    d[k] = {
      workload: row?.workload != null ? String(row.workload) : "",
      responded: row?.responded != null ? String(row.responded) : "",
      counts: Object.fromEntries(cols.map((c) => [c, row?.counts?.[c] != null ? String(row.counts[c]) : ""])),
    };
  }
  return d;
}

/** What each count can't exceed (the API checks the same). */
const COUNT_LIMITS: Record<string, string[]> = {
  received_cutoff: ["received", "workload"],
  received: ["workload"],
  good: ["received", "workload"],
};

const toNum = (v: string) => (v.trim() === "" ? null : Number(v));
const isWhole = (v: string) => v.trim() === "" || /^\d+$/.test(v.trim());

/**
 * One province's workload (target samples) and samples responded for a PAP, per
 * period. The response rate is worked out from them.
 */
export default function WorkloadPanel({
  data,
  office,
  canEdit,
  locked,
  onSaved,
}: {
  data: PapWorkload;
  office: string;
  /** Per the year's permissions grid, and PSO only for their own province. */
  canEdit: boolean;
  locked: boolean;
  onSaved: (data: PapWorkload) => void;
}) {
  // Starts folded: the summary line shows the totals; open it to enter figures.
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<Draft>(() => draftFrom(data, office));
  const [savedJson, setSavedJson] = useState(() => JSON.stringify(draftFrom(data, office)));
  const status = useSaveStatus();
  const editable = canEdit && !locked;
  const disabled = !editable || status.busy;
  const uniform = data.settings.uniform;
  const label = data.settings.sample_label;
  const dirty = JSON.stringify(draft) !== savedJson;
  const countCols = (data.settings.count_columns ?? []).map(
    (id) => data.count_columns?.find((c) => c.id === id) ?? { id, label: id }
  );
  const countLabel = (id: string) => countCols.find((c) => c.id === id)?.label.toLowerCase() ?? id;

  const set = (k: string, field: "workload" | "responded", v: string) =>
    setDraft((d) => ({ ...d, [k]: { ...d[k], [field]: v } }));
  const setCount = (k: string, col: string, v: string) =>
    setDraft((d) => ({ ...d, [k]: { ...d[k], counts: { ...d[k].counts, [col]: v } } }));

  // Figures as typed, for the rate column and checks before saving.
  const workloadOf = (period: string) => toNum(draft[uniform ? "all" : period]?.workload ?? "");
  const rateOf = (period: string) => {
    const w = workloadOf(period);
    const r = toNum(draft[period]?.responded ?? "");
    return w && r != null && !Number.isNaN(w) && !Number.isNaN(r) ? Math.round((r / w) * 1000) / 10 : null;
  };

  // Totals over the periods with both figures.
  let totalW = 0;
  let totalR = 0;
  for (const p of data.periods) {
    const w = workloadOf(p);
    const r = toNum(draft[p]?.responded ?? "");
    if (w != null && r != null && !Number.isNaN(w) && !Number.isNaN(r)) {
      totalW += w;
      totalR += r;
    }
  }

  async function save() {
    const entries = Object.entries(draft);
    if (entries.some(([, v]) => !isWhole(v.workload) || !isWhole(v.responded) || Object.values(v.counts).some((c) => !isWhole(c)))) {
      return status.fail("Use whole numbers of 0 or more.");
    }
    for (const p of data.periods) {
      const values: Record<string, number | null> = { workload: workloadOf(p) };
      for (const c of countCols) values[c.id] = toNum(draft[p]?.counts[c.id] ?? "");
      for (const c of countCols) {
        const v = values[c.id];
        for (const cap of v == null ? [] : COUNT_LIMITS[c.id] ?? []) {
          const limit = values[cap];
          if (limit != null && v! > limit) {
            const capName = cap === "workload" ? "the workload" : countLabel(cap);
            return status.fail(`${periodLabel(p)}: ${c.label.toLowerCase()} (${v}) can't be more than ${capName} (${limit}).`);
          }
        }
      }
    }
    for (const p of data.periods) {
      const w = workloadOf(p);
      const r = toNum(draft[p]?.responded ?? "");
      if (w != null && r != null && r > w) {
        return status.fail(`${periodLabel(p)}: ${label} responded (${r}) can't be more than the workload (${w}).`);
      }
    }
    const rows = entries.map(([period, v]) => ({
      period,
      workload: period === "all" || !uniform ? toNum(v.workload) : null,
      responded: period === "all" ? null : toNum(v.responded),
      ...(period !== "all" && countCols.length
        ? { counts: Object.fromEntries(countCols.map((c) => [c.id, toNum(v.counts[c.id] ?? "")])) }
        : {}),
    }));
    const res = await status.run(() => savePapWorkload(data.pap_id, office, rows), "Could not save the workload.");
    if (res?.data) {
      const fresh = draftFrom(res.data, office);
      setDraft(fresh);
      setSavedJson(JSON.stringify(fresh));
      onSaved(res.data);
    }
  }

  return (
    <section className="rounded-lg border border-border bg-surface">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="w-full flex items-center justify-between gap-3 rounded-lg px-4 py-2.5 hover:bg-ink-50/40 transition-colors cursor-pointer"
      >
        <span className="flex items-center gap-2 text-sm font-medium text-ink">
          {open ? <ChevronDown size={14} className="text-ink-400" /> : <ChevronRight size={14} className="text-ink-400" />}
          <Users size={14} className="text-ink-400" />
          Workload
          <span className="font-normal text-ink-400">· {office}</span>
        </span>
        <span className="text-xs font-mono text-ink-400">
          {totalW > 0 ? `${totalR} of ${totalW} ${label} · ${Math.round((totalR / totalW) * 1000) / 10}%` : `No figures yet`}
        </span>
      </button>

      {open && (
        <div className="border-t border-border px-4 py-3 space-y-3">
          {data.periods.length === 0 ? (
            <p className="text-xs text-ink-400">This PAP has no deliverables yet.</p>
          ) : (
            <>
              {uniform && (
                <label className="flex flex-wrap items-center gap-2 text-sm">
                  <span className="text-ink-700">Workload ({label}), the same every period</span>
                  <input
                    type="number"
                    min={0}
                    step={1}
                    aria-label={`Workload in ${label}`}
                    className={inputCls}
                    value={draft.all?.workload ?? ""}
                    disabled={disabled}
                    onChange={(e) => set("all", "workload", e.target.value)}
                  />
                </label>
              )}
              <div className="overflow-x-auto">
                <table className="text-sm">
                  <thead>
                    <tr className="text-left font-mono text-[10px] uppercase tracking-wider text-ink-400 border-b border-border">
                      <th className="py-1.5 pr-4 font-medium">Period</th>
                      {!uniform && <th className="py-1.5 px-3 font-medium text-right">Workload</th>}
                      <th className="py-1.5 px-3 font-medium text-right">Responded</th>
                      <th className="py-1.5 pl-3 font-medium text-right">Response rate</th>
                      {countCols.map((c) => (
                        <th key={c.id} className="py-1.5 pl-3 font-medium text-right whitespace-nowrap">
                          {c.label}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {data.periods.map((p) => {
                      const rate = rateOf(p);
                      return (
                        <tr key={p} className="border-b border-border/50 last:border-0">
                          <td className="py-1.5 pr-4 font-mono text-xs">{periodLabel(p)}</td>
                          {!uniform && (
                            <td className="py-1.5 px-3 text-right">
                              <input
                                type="number"
                                min={0}
                                step={1}
                                aria-label={`${periodLabel(p)} workload`}
                                className={inputCls}
                                value={draft[p]?.workload ?? ""}
                                disabled={disabled}
                                onChange={(e) => set(p, "workload", e.target.value)}
                              />
                            </td>
                          )}
                          <td className="py-1.5 px-3 text-right">
                            <input
                              type="number"
                              min={0}
                              step={1}
                              aria-label={`${periodLabel(p)} ${label} responded`}
                              className={inputCls}
                              value={draft[p]?.responded ?? ""}
                              disabled={disabled}
                              onChange={(e) => set(p, "responded", e.target.value)}
                            />
                          </td>
                          <td className="py-1.5 pl-3 text-right font-mono text-xs">
                            {rate != null ? `${rate}%` : <span className="text-ink-400/50">—</span>}
                          </td>
                          {countCols.map((c) => (
                            <td key={c.id} className="py-1.5 pl-3 text-right">
                              <input
                                type="number"
                                min={0}
                                step={1}
                                aria-label={`${periodLabel(p)} ${c.label.toLowerCase()}`}
                                className={inputCls}
                                value={draft[p]?.counts[c.id] ?? ""}
                                disabled={disabled}
                                onChange={(e) => setCount(p, c.id, e.target.value)}
                              />
                            </td>
                          ))}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {!editable ? (
                <p className="text-[11px] text-ink-400">
                  {locked
                    ? "The year is locked, so the workload can't change."
                    : "Your account can't change this province's workload."}
                </p>
              ) : (
                <div className="flex flex-wrap items-center justify-end gap-3">
                  {status.error && (
                    <span className="flex items-center gap-1.5 text-xs text-red-600">
                      <AlertCircle size={13} className="shrink-0" /> {status.error}
                    </span>
                  )}
                  {!status.error && !status.busy && dirty && <span className="text-xs text-amber-700">Unsaved changes</span>}
                  {!status.error && !status.busy && !dirty && status.saved && (
                    <span className="flex items-center gap-1.5 text-xs text-emerald-700">
                      <Check size={13} /> Saved
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={save}
                    disabled={status.busy || !dirty}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-accent text-accent text-xs font-medium hover:bg-accent-50 transition-colors cursor-pointer disabled:opacity-50"
                  >
                    <Save size={13} /> {status.busy ? "Saving…" : "Save workload"}
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </section>
  );
}

/** The response rate for one activity, from the workload section; null when not available. */
export function workloadRate(data: PapWorkload | null, office: string, period: string): number | null {
  return workloadFor(data, office, period).rate;
}
