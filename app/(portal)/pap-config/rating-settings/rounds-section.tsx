"use client";

import { useMemo, useState } from "react";
import { AlertCircle, Check, Save } from "lucide-react";
import { useSaveStatus } from "@/lib/form-status";
import { saveFaPapWeights } from "@/lib/rating-settings-actions";
import { periodLabel } from "@/lib/types";
import type { FaPapWeight, RatingRound, RatingRoundsInfo } from "@/lib/types";

/** The year's PAP weights make up each province's Household rating: 100 in all. */
const TARGET_TOTAL = 100;
const inputCls =
  "rounded-md border border-border bg-background px-2 py-1 text-sm text-ink focus:outline-none focus:ring-2 focus:ring-accent/20 disabled:opacity-50";

const draftOf = (ps: FaPapWeight[]) =>
  Object.fromEntries(ps.map((p) => [p.pap_id, p.weight == null ? "" : String(p.weight)])) as Record<string, string>;

/** "Jan", "Q1", "One-time" for a compact list of a PAP's rounds. */
function shortPeriod(p: string) {
  return /^[A-Z][a-z]+$/.test(p) && p.length > 3 ? p.slice(0, 3) : periodLabel(p);
}

/**
 * Field Awards Household: each PAP with tagged Narrative Report / Data Files rounds,
 * and its weight. A province's Household rating is the weighted average of its PAP
 * scores; within a PAP, every round counts equally.
 */
export default function RoundsSection({ year, info }: { year: number; info: RatingRoundsInfo | null }) {
  const [rounds, setRounds] = useState<RatingRound[]>(info?.rounds ?? []);
  const [paps, setPaps] = useState<FaPapWeight[]>(info?.paps ?? []);
  const [drafts, setDrafts] = useState<Record<string, string>>(() => draftOf(info?.paps ?? []));
  const status = useSaveStatus();
  const locked = !!info?.locked;
  const disabled = locked || status.busy;

  const roundsByPap = useMemo(() => {
    const m = new Map<string, RatingRound[]>();
    for (const r of rounds) m.set(r.pap_id, [...(m.get(r.pap_id) ?? []), r]);
    return m;
  }, [rounds]);

  const saved = draftOf(paps);
  const dirty = paps.some((p) => (drafts[p.pap_id] ?? "").trim() !== saved[p.pap_id]);

  let total = 0;
  let badWeight = false;
  let missing = 0;
  for (const p of paps) {
    const w = (drafts[p.pap_id] ?? "").trim();
    if (w === "") missing++;
    else if (Number.isNaN(Number(w)) || Number(w) < 0 || Number(w) > 100) badWeight = true;
    else total += Number(w);
  }
  total = Math.round(total * 100) / 100;

  async function save() {
    if (badWeight) return status.fail("Each weight must be a number from 0 to 100.");
    const payload = paps.map((p) => {
      const w = (drafts[p.pap_id] ?? "").trim();
      return { pap_id: p.pap_id, weight: w === "" ? null : Number(w) };
    });
    const res = await status.run(() => saveFaPapWeights(year, payload), "Could not save the PAP weights.");
    if (res?.data) {
      setRounds(res.data.rounds);
      setPaps(res.data.paps);
      setDrafts(draftOf(res.data.paps));
    }
  }

  return (
    <section className="rounded-xl border border-border bg-surface p-5 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-display font-semibold text-base text-ink">Field Awards: Household PAP weights</h2>
          <p className="mt-0.5 text-xs text-ink-400 max-w-2xl">
            Each province&apos;s Household rating is made up of these PAPs, weighted as below (100 in all). Within a PAP,
            every round (its Narrative Report and Data Files for one month or quarter) counts equally. PAPs appear here
            once a deliverable is tagged Narrative Report or Data Files in PAP Configuration.
          </p>
        </div>
        {paps.length > 0 && (
          <div className="text-right">
            <p className="text-[10px] font-mono uppercase tracking-wider text-ink-400">Total weight</p>
            <p className={`font-mono text-lg font-semibold ${total === TARGET_TOTAL ? "text-emerald-700" : "text-amber-700"}`}>
              {total} <span className="text-xs font-normal text-ink-400">/ {TARGET_TOTAL}</span>
            </p>
          </div>
        )}
      </div>

      {!info ? (
        <p className="text-sm text-ink-400">The PAP weights couldn&apos;t be loaded. Please refresh the page.</p>
      ) : paps.length === 0 ? (
        <div className="rounded-lg border border-dashed border-border px-4 py-6 text-center text-sm text-ink-400">
          No Household rounds yet for {year}. In PAP Configuration, set a deliverable&apos;s rating to Field Awards →
          Household → Narrative Report or Data Files.
        </div>
      ) : (
        <>
          {(total !== TARGET_TOTAL || missing > 0) && (
            <p className="flex items-start gap-1.5 text-xs text-amber-700">
              <AlertCircle size={13} className="mt-0.5 shrink-0" />
              <span>
                {total !== TARGET_TOTAL && `The weights add up to ${total}; they should add up to ${TARGET_TOTAL}. `}
                {missing > 0 && "Some PAPs have no weight yet; they won't count until they have one."}
              </span>
            </p>
          )}
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left font-mono text-[10px] uppercase tracking-wider text-ink-400 border-b border-border">
                  <th className="py-2 pr-3 font-medium">PAP</th>
                  <th className="py-2 px-3 font-medium">Rounds</th>
                  <th className="py-2 pl-3 font-medium text-right">Weight</th>
                </tr>
              </thead>
              <tbody>
                {paps.map((p) => {
                  const list = roundsByPap.get(p.pap_id) ?? [];
                  return (
                    <tr key={p.pap_id} className="border-b border-border/50 last:border-0 align-top">
                      <td className="py-2 pr-3 text-ink-700">{p.pap_name}</td>
                      <td className="py-2 px-3">
                        <span className="text-[11px] text-ink-400">
                          {list.length} round{list.length === 1 ? "" : "s"}
                        </span>
                        <span className="mt-1 flex flex-wrap gap-1">
                          {list.map((r) => {
                            const complete = !!r.nr && !!r.df;
                            return (
                              <span
                                key={r.period}
                                title={
                                  complete
                                    ? `${periodLabel(r.period)}: Narrative Report and Data Files tagged`
                                    : `${periodLabel(r.period)}: ${r.nr ? "Data Files" : "Narrative Report"} not tagged`
                                }
                                className={`text-[10px] font-mono px-1.5 py-0.5 rounded border ${
                                  complete
                                    ? "border-border text-ink-700 bg-surface"
                                    : "border-amber-200 text-amber-700 bg-amber-50"
                                }`}
                              >
                                {shortPeriod(r.period)}
                                {complete ? "" : r.nr ? " · NR only" : " · DF only"}
                              </span>
                            );
                          })}
                        </span>
                      </td>
                      <td className="py-2 pl-3 text-right">
                        <input
                          type="number"
                          aria-label={`Weight of ${p.pap_name}`}
                          min={0}
                          max={100}
                          step={0.5}
                          className={`${inputCls} w-20 text-right font-mono`}
                          value={drafts[p.pap_id] ?? ""}
                          disabled={disabled}
                          onChange={(e) => setDrafts((d) => ({ ...d, [p.pap_id]: e.target.value }))}
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="text-[11px] text-ink-400">
            Amber rounds have only a Narrative Report or only Data Files tagged; the missing part follows the rule above
            (strict: it scores 0).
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
                <Save size={14} /> {status.busy ? "Saving…" : "Save PAP weights"}
              </button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
