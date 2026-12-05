"use client";

import { useMemo, useState } from "react";
import { AlertCircle, Check, Save } from "lucide-react";
import { useSaveStatus } from "@/lib/form-status";
import { saveRatingRounds } from "@/lib/rating-settings-actions";
import { SURVEY_DOMAINS, periodLabel } from "@/lib/types";
import type { RatingRound, RatingRoundsInfo, SurveyDomain } from "@/lib/types";

const MANUAL_TOTAL = 50;
const inputCls =
  "rounded-md border border-border bg-background px-2 py-1 text-sm text-ink focus:outline-none focus:ring-2 focus:ring-accent/20 disabled:opacity-50";

type Draft = { weight: string; domain: SurveyDomain | "" };
const keyOf = (r: RatingRound) => `${r.pap_id}|${r.period}`;
const draftOf = (r: RatingRound): Draft => ({ weight: r.weight == null ? "" : String(r.weight), domain: r.domain ?? "" });

/**
 * Field Awards Household rounds of the year: each PAP + period with a tagged
 * Narrative Report or Data Files, with its weight and survey domain.
 */
export default function RoundsSection({ year, info }: { year: number; info: RatingRoundsInfo | null }) {
  const [rounds, setRounds] = useState<RatingRound[]>(info?.rounds ?? []);
  const [drafts, setDrafts] = useState<Record<string, Draft>>(() =>
    Object.fromEntries((info?.rounds ?? []).map((r) => [keyOf(r), draftOf(r)]))
  );
  const status = useSaveStatus();
  const locked = !!info?.locked;
  const disabled = locked || status.busy;

  const dirty = rounds.some((r) => {
    const d = drafts[keyOf(r)];
    const saved = draftOf(r);
    return d && (d.weight.trim() !== saved.weight || d.domain !== saved.domain);
  });

  const { total, badWeight, missing } = useMemo(() => {
    let sum = 0;
    let bad = false;
    let unset = 0;
    for (const r of rounds) {
      const d = drafts[keyOf(r)];
      if (!d) continue;
      const w = d.weight.trim();
      if (w === "") unset++;
      else if (Number.isNaN(Number(w)) || Number(w) < 0 || Number(w) > 100) bad = true;
      else sum += Number(w);
      if (!d.domain) unset++;
    }
    return { total: Math.round(sum * 100) / 100, badWeight: bad, missing: unset };
  }, [rounds, drafts]);

  // Rounds grouped by PAP, in the order the API gives (PAP name, then period).
  const groups = useMemo(() => {
    const out: { pap_id: string; pap_name: string; rounds: RatingRound[] }[] = [];
    for (const r of rounds) {
      const last = out[out.length - 1];
      if (last && last.pap_id === r.pap_id) last.rounds.push(r);
      else out.push({ pap_id: r.pap_id, pap_name: r.pap_name, rounds: [r] });
    }
    return out;
  }, [rounds]);

  async function save() {
    if (badWeight) return status.fail("Each weight must be a number from 0 to 100.");
    const payload = rounds.map((r) => {
      const d = drafts[keyOf(r)];
      return {
        pap_id: r.pap_id,
        period: r.period,
        weight: d.weight.trim() === "" ? null : Number(d.weight),
        domain: d.domain || null,
      };
    });
    const res = await status.run(() => saveRatingRounds(year, payload), "Could not save the rounds.");
    if (res?.data) {
      setRounds(res.data.rounds);
      setDrafts(Object.fromEntries(res.data.rounds.map((r) => [keyOf(r), draftOf(r)])));
    }
  }

  const setDraft = (k: string, patch: Partial<Draft>) => setDrafts((ds) => ({ ...ds, [k]: { ...ds[k], ...patch } }));

  return (
    <section className="rounded-xl border border-border bg-surface p-5 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-display font-semibold text-base text-ink">Field Awards: Household rounds</h2>
          <p className="mt-0.5 text-xs text-ink-400">
            A round is a PAP&apos;s Narrative Report and Data Files for one month or quarter. Tag deliverables in PAP
            Configuration and their rounds appear here. Only Provincial rounds are rated per province.
          </p>
        </div>
        {rounds.length > 0 && (
          <div className="text-right">
            <p className="text-[10px] font-mono uppercase tracking-wider text-ink-400">Total weight</p>
            <p className={`font-mono text-lg font-semibold ${total === MANUAL_TOTAL ? "text-emerald-700" : "text-amber-700"}`}>
              {total} <span className="text-xs font-normal text-ink-400">/ {MANUAL_TOTAL}</span>
            </p>
          </div>
        )}
      </div>

      {!info ? (
        <p className="text-sm text-ink-400">The rounds couldn&apos;t be loaded. Please refresh the page.</p>
      ) : rounds.length === 0 ? (
        <div className="rounded-lg border border-dashed border-border px-4 py-6 text-center text-sm text-ink-400">
          No rounds yet for {year}. In PAP Configuration, set a deliverable&apos;s rating to Field Awards → Household →
          Narrative Report or Data Files.
        </div>
      ) : (
        <>
          {(total !== MANUAL_TOTAL || missing > 0) && (
            <p className="flex items-start gap-1.5 text-xs text-amber-700">
              <AlertCircle size={13} className="mt-0.5 shrink-0" />
              <span>
                {total !== MANUAL_TOTAL && `The weights add up to ${total}; the manual's Household total is ${MANUAL_TOTAL}. `}
                {missing > 0 && "Some rounds have no weight or domain yet; they won't be rated until both are set."}
              </span>
            </p>
          )}
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left font-mono text-[10px] uppercase tracking-wider text-ink-400 border-b border-border">
                  <th className="py-2 pr-3 font-medium">PAP</th>
                  <th className="py-2 px-3 font-medium">Period</th>
                  <th className="py-2 px-3 font-medium">Narrative Report</th>
                  <th className="py-2 px-3 font-medium">Data Files</th>
                  <th className="py-2 px-3 font-medium text-right">Weight</th>
                  <th className="py-2 pl-3 font-medium">Domain</th>
                </tr>
              </thead>
              <tbody>
                {groups.map((g) =>
                  g.rounds.map((r, i) => {
                    const k = keyOf(r);
                    const d = drafts[k];
                    return (
                      <tr key={k} className={`border-b border-border/50 ${i === g.rounds.length - 1 ? "border-border" : ""}`}>
                        <td className="py-2 pr-3 align-top text-ink-700">{i === 0 ? g.pap_name : ""}</td>
                        <td className="py-2 px-3 align-top font-mono text-xs whitespace-nowrap">{periodLabel(r.period)}</td>
                        <td className="py-2 px-3 align-top text-xs">
                          {r.nr ? <span className="text-ink-700">{r.nr.output_deliverable}</span> : <Missing />}
                        </td>
                        <td className="py-2 px-3 align-top text-xs">
                          {r.df ? <span className="text-ink-700">{r.df.output_deliverable}</span> : <Missing />}
                        </td>
                        <td className="py-2 px-3 align-top text-right">
                          <input
                            type="number"
                            aria-label={`Weight of ${g.pap_name} ${periodLabel(r.period)}`}
                            min={0}
                            max={100}
                            step={0.5}
                            className={`${inputCls} w-20 text-right font-mono`}
                            value={d.weight}
                            disabled={disabled}
                            onChange={(e) => setDraft(k, { weight: e.target.value })}
                          />
                        </td>
                        <td className="py-2 pl-3 align-top">
                          <select
                            aria-label={`Survey domain of ${g.pap_name} ${periodLabel(r.period)}`}
                            className={inputCls}
                            value={d.domain}
                            disabled={disabled}
                            onChange={(e) => setDraft(k, { domain: e.target.value as SurveyDomain | "" })}
                          >
                            <option value="">—</option>
                            {SURVEY_DOMAINS.map((dm) => (
                              <option key={dm} value={dm}>
                                {dm}
                              </option>
                            ))}
                          </select>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
          <p className="text-[11px] text-ink-400">
            A round missing its Narrative Report or Data Files follows the rule above (strict: the missing part scores 0).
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
                <Save size={14} /> {status.busy ? "Saving…" : "Save rounds"}
              </button>
            </div>
          )}
        </>
      )}
    </section>
  );
}

function Missing() {
  return <span className="text-amber-700 font-mono text-[11px]">Not tagged</span>;
}
