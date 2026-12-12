"use client";

import { useState } from "react";
import { AlertCircle, Check, Save } from "lucide-react";
import { useSaveStatus } from "@/lib/form-status";
import { saveWorkloadSettings } from "@/lib/workload-actions";
import type { PapWorkloadSetting, WorkloadSettingsInfo } from "@/lib/types";

const inputCls =
  "rounded-md border border-border bg-background px-2 py-1 text-sm text-ink focus:outline-none focus:ring-2 focus:ring-accent/20 disabled:opacity-50";

const snapshot = (ps: PapWorkloadSetting[]) =>
  JSON.stringify(ps.map((p) => [p.pap_id, p.enabled, p.uniform, p.sample_label.trim(), [...p.count_columns].sort()]));

/**
 * Which PAPs track workload, whether it is the same every period, and what a sample
 * is called. Provinces then enter the figures on each PAP's page in PAP Monitoring.
 */
export default function WorkloadSection({ year, info }: { year: number; info: WorkloadSettingsInfo | null }) {
  const [paps, setPaps] = useState<PapWorkloadSetting[]>(info?.paps ?? []);
  const [saved, setSaved] = useState(() => snapshot(info?.paps ?? []));
  const status = useSaveStatus();
  const locked = !!info?.locked;
  const disabled = locked || status.busy;
  const dirty = snapshot(paps) !== saved;
  const catalogue = info?.count_columns ?? [];

  const update = (id: string, patch: Partial<PapWorkloadSetting>) =>
    setPaps((ps) => ps.map((p) => (p.pap_id === id ? { ...p, ...patch } : p)));

  async function save() {
    const payload = paps.map(({ pap_id, enabled, uniform, sample_label, count_columns }) => ({
      pap_id,
      enabled,
      uniform,
      sample_label: sample_label.trim(),
      count_columns,
    }));
    const res = await status.run(() => saveWorkloadSettings(year, payload), "Could not save the workload settings.");
    if (res?.data) {
      setPaps(res.data.paps);
      setSaved(snapshot(res.data.paps));
    }
  }

  return (
    <section className="rounded-xl border border-border bg-surface p-5 space-y-4">
      <div>
        <h2 className="font-display font-semibold text-base text-ink">Workload</h2>
        <p className="mt-0.5 text-xs text-ink-400">
          For PAPs that track workload, each province enters its target samples and samples responded on the PAP&apos;s
          page in PAP Monitoring, and the response rate is worked out from them. Counts add columns entered per
          period beside them (MISSI and PPS need Received by cut-off, Received and Good). Who may enter them follows the
          &ldquo;workload&rdquo; row of Who edits what.
        </p>
      </div>

      {!info ? (
        <p className="text-sm text-ink-400">The workload settings couldn&apos;t be loaded. Please refresh the page.</p>
      ) : paps.length === 0 ? (
        <div className="rounded-lg border border-dashed border-border px-4 py-6 text-center text-sm text-ink-400">
          No PAPs in {year} yet. Add them in PAP Configuration first.
        </div>
      ) : (
        <>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left font-mono text-[10px] uppercase tracking-wider text-ink-400 border-b border-border">
                  <th className="py-2 pr-3 font-medium">PAP</th>
                  <th className="py-2 px-3 font-medium text-center">Track workload</th>
                  <th className="py-2 px-3 font-medium">Workload is</th>
                  <th className="py-2 px-3 font-medium">Samples are called</th>
                  {catalogue.length > 0 && <th className="py-2 pl-3 font-medium">Counts per period</th>}
                </tr>
              </thead>
              <tbody>
                {paps.map((p) => (
                  <tr key={p.pap_id} className="border-b border-border/50 last:border-0">
                    <td className="py-2 pr-3 text-ink-700">{p.pap_name}</td>
                    <td className="py-2 px-3 text-center">
                      <input
                        type="checkbox"
                        aria-label={`Track workload for ${p.pap_name}`}
                        checked={p.enabled}
                        disabled={disabled}
                        onChange={(e) => update(p.pap_id, { enabled: e.target.checked })}
                      />
                    </td>
                    <td className="py-2 px-3">
                      <select
                        aria-label={`Workload of ${p.pap_name}`}
                        className={inputCls}
                        value={p.uniform ? "uniform" : "per-period"}
                        disabled={disabled || !p.enabled}
                        onChange={(e) => update(p.pap_id, { uniform: e.target.value === "uniform" })}
                      >
                        <option value="uniform">The same every period</option>
                        <option value="per-period">Set per period</option>
                      </select>
                    </td>
                    <td className="py-2 px-3">
                      <input
                        type="text"
                        aria-label={`What a sample of ${p.pap_name} is called`}
                        maxLength={40}
                        placeholder="samples"
                        className={`${inputCls} w-40`}
                        value={p.sample_label === "samples" ? "" : p.sample_label}
                        disabled={disabled || !p.enabled}
                        onChange={(e) => update(p.pap_id, { sample_label: e.target.value || "samples" })}
                      />
                    </td>
                    {catalogue.length > 0 && (
                      <td className="py-2 pl-3">
                        <div className="flex flex-wrap gap-x-3 gap-y-1">
                          {catalogue.map((c) => (
                            <label key={c.id} className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs text-ink-700">
                              <input
                                type="checkbox"
                                aria-label={`${c.label} for ${p.pap_name}`}
                                checked={p.count_columns.includes(c.id)}
                                disabled={disabled || !p.enabled}
                                onChange={(e) =>
                                  update(p.pap_id, {
                                    count_columns: e.target.checked
                                      ? [...p.count_columns, c.id]
                                      : p.count_columns.filter((x) => x !== c.id),
                                  })
                                }
                              />
                              {c.label}
                            </label>
                          ))}
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!locked && (
            <div className="flex items-center justify-end gap-3">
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
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md border border-accent text-accent text-sm font-medium hover:bg-accent-50 transition-colors cursor-pointer disabled:opacity-50"
              >
                <Save size={14} /> {status.busy ? "Saving…" : "Save workload settings"}
              </button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
