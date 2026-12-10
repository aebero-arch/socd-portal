"use client";

import { useState } from "react";
import { AlertCircle, Check, Save, Wand2 } from "lucide-react";
import { useSaveStatus } from "@/lib/form-status";
import { saveEstWeights } from "@/lib/rating-settings-actions";
import type { EstPapWeight, EstWeightsInfo } from "@/lib/types";

/** The included PAPs' weights make up each province's Establishment rating: 100 in all. */
const TARGET_TOTAL = 100;
const inputCls =
  "rounded-md border border-border bg-background px-2 py-1 text-sm text-ink focus:outline-none focus:ring-2 focus:ring-accent/20 disabled:opacity-40";

const SHORT: Record<string, string> = {
  "Davao del Norte": "DDN",
  "Davao del Sur": "DDS",
  "Davao Oriental": "DO",
  "Davao de Oro": "DDO",
  "Davao Occidental": "DOcc",
  "Davao City": "DC",
};

type Draft = Record<string, { included: boolean; weight: string }>;
const draftOf = (ps: EstPapWeight[]): Draft =>
  Object.fromEntries(ps.map((p) => [p.pap_id, { included: p.included, weight: p.weight == null ? "" : String(p.weight) }]));

/**
 * Field Awards Establishment: pick the PAPs that count toward the category and give each
 * a weight (the included PAPs add up to 100). A province is rated only on the included
 * PAPs it runs, so the weights are re-scaled per province.
 */
export default function EstWeightsSection({ year, info }: { year: number; info: EstWeightsInfo | null }) {
  const [paps, setPaps] = useState<EstPapWeight[]>(info?.paps ?? []);
  const [draft, setDraft] = useState<Draft>(() => draftOf(info?.paps ?? []));
  const [onlyIncluded, setOnlyIncluded] = useState(false);
  const status = useSaveStatus();
  const locked = !!info?.locked;
  const disabled = locked || status.busy;

  const saved = draftOf(paps);
  const dirty = paps.some(
    (p) => draft[p.pap_id]?.included !== saved[p.pap_id].included || (draft[p.pap_id]?.weight ?? "").trim() !== saved[p.pap_id].weight
  );

  let total = 0;
  let included = 0;
  let badWeight = false;
  for (const p of paps) {
    const d = draft[p.pap_id];
    if (!d?.included) continue;
    included++;
    const w = d.weight.trim();
    if (w === "" || Number.isNaN(Number(w)) || Number(w) <= 0 || Number(w) > 100) badWeight = true;
    else total += Number(w);
  }
  total = Math.round(total * 100) / 100;
  const matched = paps.filter((p) => p.suggested_weight != null);

  function set(papId: string, patch: Partial<Draft[string]>) {
    setDraft((d) => ({ ...d, [papId]: { ...d[papId], ...patch } }));
  }

  /** Include every PAP whose name matches a 2026 PO weight, with that weight. Others are left as they are. */
  function fillSuggested() {
    setDraft((d) => {
      const next = { ...d };
      for (const p of matched) next[p.pap_id] = { included: true, weight: String(p.suggested_weight) };
      return next;
    });
  }

  async function save() {
    if (badWeight) return status.fail("Give every included PAP a weight from more than 0 up to 100.");
    if (included > 0 && total !== TARGET_TOTAL) {
      return status.fail(`The included PAPs' weights add up to ${total}; they must add up to ${TARGET_TOTAL}.`);
    }
    const payload = paps.map((p) => {
      const d = draft[p.pap_id];
      const w = d.weight.trim();
      return { pap_id: p.pap_id, included: d.included, weight: w === "" ? null : Number(w) };
    });
    const res = await status.run(() => saveEstWeights(year, payload), "Could not save the Establishment PAPs.");
    if (res?.data) {
      setPaps(res.data.paps);
      setDraft(draftOf(res.data.paps));
    }
  }

  const shown = onlyIncluded ? paps.filter((p) => draft[p.pap_id]?.included) : paps;

  return (
    <section className="rounded-xl border border-border bg-surface p-5 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-display font-semibold text-base text-ink">Field Awards: Establishment PAPs and weights</h2>
          <p className="mt-0.5 text-xs text-ink-400 max-w-2xl">
            Tick the PAPs that count toward Establishment (surveys and administrative data) and give each a weight; the
            ticked PAPs add up to 100. A province is rated only on the ticked PAPs it runs (see each PAP&apos;s provinces
            covered), so its weights are re-scaled: a province that runs PAPs worth 82 divides by 82.
          </p>
        </div>
        <div className="text-right">
          <p className="text-[10px] font-mono uppercase tracking-wider text-ink-400">Total weight · {included} PAPs</p>
          <p className={`font-mono text-lg font-semibold ${total === TARGET_TOTAL ? "text-emerald-700" : "text-amber-700"}`}>
            {total} <span className="text-xs font-normal text-ink-400">/ {TARGET_TOTAL}</span>
          </p>
        </div>
      </div>

      {!info ? (
        <p className="text-sm text-ink-400">The PAP list couldn&apos;t be loaded. Please refresh the page.</p>
      ) : paps.length === 0 ? (
        <div className="rounded-lg border border-dashed border-border px-4 py-6 text-center text-sm text-ink-400">
          There are no PAPs in {year} yet. Add them in PAP Configuration.
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-3">
            {!locked && matched.length > 0 && (
              <button
                type="button"
                onClick={fillSuggested}
                disabled={disabled}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-border text-xs font-mono text-ink hover:border-accent/50 hover:text-accent transition-colors cursor-pointer disabled:opacity-50"
                title="Tick the PAPs whose names match the 2026 PSA Awards PO weights and fill in those weights"
              >
                <Wand2 size={13} /> Fill from 2026 PO weights ({matched.length} matched)
              </button>
            )}
            <label className="inline-flex items-center gap-2 text-xs text-ink-700 cursor-pointer">
              <input type="checkbox" checked={onlyIncluded} onChange={(e) => setOnlyIncluded(e.target.checked)} />
              Show ticked PAPs only
            </label>
          </div>

          {included > 0 && total !== TARGET_TOTAL && (
            <p className="flex items-start gap-1.5 text-xs text-amber-700">
              <AlertCircle size={13} className="mt-0.5 shrink-0" />
              <span>
                The ticked PAPs&apos; weights add up to {total}; they must add up to {TARGET_TOTAL} before saving. If Price
                Surveys are split into several PAPs, share its 15 among them.
              </span>
            </p>
          )}

          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left font-mono text-[10px] uppercase tracking-wider text-ink-400 border-b border-border">
                  <th className="py-2 pr-3 font-medium w-14">Include</th>
                  <th className="py-2 px-3 font-medium">PAP</th>
                  <th className="py-2 px-3 font-medium">Provinces covered</th>
                  <th className="py-2 px-3 font-medium">2026 PO weight</th>
                  <th className="py-2 pl-3 font-medium text-right">Weight</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((p) => {
                  const d = draft[p.pap_id] ?? { included: false, weight: "" };
                  return (
                    <tr key={p.pap_id} className={`border-b border-border/50 last:border-0 align-top ${d.included ? "" : "text-ink-400"}`}>
                      <td className="py-2 pr-3">
                        <input
                          type="checkbox"
                          aria-label={`Include ${p.pap_name}`}
                          checked={d.included}
                          disabled={disabled}
                          onChange={(e) =>
                            set(p.pap_id, {
                              included: e.target.checked,
                              weight: e.target.checked && d.weight === "" && p.suggested_weight != null ? String(p.suggested_weight) : d.weight,
                            })
                          }
                          className="cursor-pointer"
                        />
                      </td>
                      <td className="py-2 px-3">
                        <span className={d.included ? "text-ink-700" : ""}>{p.pap_name}</span>
                        {p.establishment_deliverables > 0 && (
                          <span className="block text-[10px] text-ink-400">
                            {p.establishment_deliverables} deliverable{p.establishment_deliverables === 1 ? "" : "s"} tagged Establishment
                          </span>
                        )}
                      </td>
                      <td className="py-2 px-3">
                        <span className="text-[11px] font-mono" title={p.offices.join(", ")}>
                          {p.offices.map((o) => SHORT[o] ?? o).join(" · ")}
                        </span>
                      </td>
                      <td className="py-2 px-3">
                        {p.suggested_code ? (
                          <span className="text-[11px] font-mono">
                            {p.suggested_code} · {p.suggested_weight}
                          </span>
                        ) : (
                          <span className="text-[11px] text-ink-400/60">—</span>
                        )}
                      </td>
                      <td className="py-2 pl-3 text-right">
                        <input
                          type="number"
                          aria-label={`Weight of ${p.pap_name}`}
                          min={0}
                          max={100}
                          step={0.5}
                          className={`${inputCls} w-20 text-right font-mono`}
                          value={d.weight}
                          disabled={disabled || !d.included}
                          onChange={(e) => set(p.pap_id, { weight: e.target.value })}
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="text-[11px] text-ink-400">
            The 2026 PO weight is a suggestion matched on the PAP&apos;s name (e.g. ASPBI 10, LPS:E 9, IMTS 3). Ticking a
            PAP fills it in when the weight is empty.
          </p>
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
                <Save size={14} /> {status.busy ? "Saving…" : "Save Establishment PAPs"}
              </button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
