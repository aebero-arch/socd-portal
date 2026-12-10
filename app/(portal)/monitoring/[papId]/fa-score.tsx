"use client";

import Link from "next/link";
import { BookOpen, Check, X } from "lucide-react";
import { Dialog } from "@/components/dialog";
import { fmtDateRange, fmtNum, periodLabel } from "@/lib/types";
import type { FaActivityScore, FaQuality, FaRound, FaTimeliness, PapActivity, PapFaScores } from "@/lib/types";

const date = (iso: string | null | undefined) => (iso ? fmtDateRange(null, iso) : "—");

/** "4 points" (Household, out of 5) or "25 of 30 points" (Establishment). */
function pts(points: number | null | undefined, max?: number) {
  return max && max !== 5 ? `${fmtNum(points)} of ${fmtNum(max)} points` : `${fmtNum(points)} points`;
}

/** A short line for hovering over a points cell. */
function summary(kind: "timeliness" | "quality", r: FaTimeliness | FaQuality): string {
  if (r.status === "pending") return `Not rated yet: ${r.band}`;
  if (r.status === "not_submitted") return `${pts(r.points, r.max)}: not submitted`;
  if (kind === "timeliness") {
    const t = r as FaTimeliness;
    return `${pts(t.points, t.max)}: ${t.band} (due ${date(t.extension ?? t.due)}, submitted ${date(t.actual)})`;
  }
  const q = r as FaQuality;
  if (q.kind === "crops") {
    return `${pts(q.points, q.max)}: documents ${pts(q.quantity?.points, q.quantity?.max)}, standards ${pts(q.standards?.points, q.standards?.max)} (${q.band})`;
  }
  if (q.kind === "topics") return `${pts(q.points)}: ${q.band}`;
  return `${pts(q.points)}: ${fmtNum(q.error_pct, 2)}% with errors (${q.band})`;
}

/**
 * One points cell (Timeliness or Quality) for a deliverable in one province.
 * Hover for a one-line summary; click for the full computation.
 */
export function FaPointsCell({
  score,
  kind,
  monitoringOnly,
  ratedForFa,
  onOpen,
}: {
  score: FaActivityScore | undefined;
  kind: "timeliness" | "quality";
  monitoringOnly: boolean;
  ratedForFa: boolean;
  onOpen: () => void;
}) {
  if (monitoringOnly) return null;
  if (!ratedForFa) {
    return <span className="text-[10px] text-ink-400/30 font-mono" title="Not rated for Field Awards">N/A</span>;
  }
  if (!score) return <span className="text-xs text-ink-400/40">—</span>;
  if ("status" in score) {
    const title =
      score.status === "no_rules"
        ? `Rules for ${score.category} are not set up yet`
        : score.category === "Establishment"
        ? "Choose this deliverable's scoring family (e.g. Crops rubric) in PAP Configuration to rate it"
        : "Tag this deliverable as Narrative Report or Data Files to rate it";
    return (
      <span className="text-xs text-ink-400/40" title={title}>
        —
      </span>
    );
  }
  const r = score[kind];
  const pending = r.status === "pending";
  // Household points are out of 5; Establishment components have their own maximum.
  const ratio = (r.points ?? 0) / (r.max || 5);
  const tone = pending
    ? "text-ink-400/60 border-transparent"
    : ratio >= 0.8
    ? "text-emerald-700 border-emerald-200 bg-emerald-50"
    : ratio >= 0.4
    ? "text-amber-700 border-amber-200 bg-amber-50"
    : "text-red-700 border-red-200 bg-red-50";
  return (
    <button
      type="button"
      onClick={onOpen}
      title={summary(kind, r)}
      className={`min-w-[2rem] inline-flex justify-center px-1.5 py-0.5 rounded border font-mono text-xs font-semibold cursor-pointer hover:ring-2 hover:ring-accent/20 ${tone}`}
    >
      {pending ? "…" : fmtNum(r.points)}
    </button>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex gap-3 py-1 text-sm">
      <span className="w-40 shrink-0 text-ink-400">{label}</span>
      <span className="text-ink">{children}</span>
    </div>
  );
}

function Points({ value }: { value: number | null }) {
  return <span className="font-mono font-semibold">{value == null ? "not yet" : `${fmtNum(value)} points`}</span>;
}

const COMPONENT_LABEL: Record<string, string> = {
  "NR timeliness": "NR timeliness",
  "NR quality": "NR quality (topics)",
  "DF timeliness": "DF timeliness",
  "DF quality": "DF quality (errors)",
};

/**
 * The full computation for one deliverable in one province: timeliness, quality,
 * and how they feed the round and the PAP score.
 */
export function FaBreakdownDialog({
  activity,
  office,
  scores,
  sampleLabel,
  year,
  onClose,
}: {
  activity: PapActivity;
  office: string;
  scores: PapFaScores;
  sampleLabel: string;
  /** The PAP's year, for the link to its formulas. */
  year: number;
  onClose: () => void;
}) {
  const score = scores.activities[activity.id]?.[office];
  const decimals = scores.settings.decimals;
  if (!score || "status" in score) return null;
  if (score.family === "crops") {
    return <CropsBreakdown activity={activity} office={office} score={score} scores={scores} year={year} onClose={onClose} />;
  }
  const { timeliness: t, quality: q } = score;
  const isNR = activity.fa_output === "NR";
  const outputName = isNR ? "Narrative Report" : "Data Files";
  const period = activity.activity_type === "monthly" ? activity.month : activity.activity_type === "quarterly" ? activity.quarter : "one-time";
  const round: FaRound | undefined = scores.rounds[office]?.find((r) => r.pap_id === activity.pap_id && r.period === period);
  const pap = scores.paps[office];
  const used = round?.parts.reduce((s, p) => s + p.weight, 0) ?? 0;
  const sum = round?.parts.reduce((s, p) => s + (p.points ?? 0) * p.weight, 0) ?? 0;

  return (
    <Dialog title={`${activity.output_deliverable} · ${office}`} onClose={onClose} size="lg">
      <div className="space-y-5">
        <section>
          <h3 className="text-xs font-mono uppercase tracking-wider text-ink-400 mb-1">
            Timeliness ({outputName}) <span className="normal-case tracking-normal">→ <Points value={t.points} /></span>
          </h3>
          <Row label="Due end date">
            {date(t.due)}
            {t.extension && <span className="text-purple-700"> · extended to {date(t.extension)}</span>}
          </Row>
          <Row label="Actual end date">{t.actual ? date(t.actual) : "not submitted"}</Row>
          {t.status === "rated" && (
            <Row label="Days late">
              {t.days_late} calendar day{t.days_late === 1 ? "" : "s"}
              {t.day_count === "working" && t.days_skipped ? ` (${t.days_skipped} weekend/holiday days skipped)` : ""}
              {t.extension ? ", counted from the extension" : ""}
            </Row>
          )}
          <Row label="Band">
            {t.band} → <Points value={t.points} />
          </Row>
        </section>

        <section>
          <h3 className="text-xs font-mono uppercase tracking-wider text-ink-400 mb-1">
            Quality ({isNR ? "topics covered" : "error rate"}) <span className="normal-case tracking-normal">→ <Points value={q.points} /></span>
          </h3>
          {q.kind === "topics" && q.topics && q.status === "rated" && (
            <ul className="space-y-1 py-1">
              {q.topics.map((name, i) => {
                const yes = q.covered?.includes(i);
                return (
                  <li key={i} className={`flex items-start gap-2 text-sm ${yes ? "text-ink" : "text-ink-400"}`}>
                    {yes ? <Check size={14} className="mt-0.5 text-emerald-600" /> : <X size={14} className="mt-0.5" />}
                    {name}
                  </li>
                );
              })}
            </ul>
          )}
          {q.kind === "errors" && q.status === "rated" && (
            <Row label="Error rate">
              {q.entry === "count"
                ? `${q.error_count} ${sampleLabel} with errors ÷ workload ${q.workload} = ${fmtNum(q.error_pct, decimals)}%`
                : `${fmtNum(q.error_pct, decimals)}% of ${sampleLabel} with errors`}
            </Row>
          )}
          <Row label="Band">
            {q.band} → <Points value={q.points} />
          </Row>
        </section>

        {round && (
          <section>
            <h3 className="text-xs font-mono uppercase tracking-wider text-ink-400 mb-1">
              Round: {periodLabel(round.period)} ({office})
            </h3>
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-[10px] font-mono uppercase tracking-wider text-ink-400 border-b border-border">
                  <th className="py-1 font-medium">Component</th>
                  <th className="py-1 font-medium text-right">Points (0–5)</th>
                  <th className="py-1 font-medium text-right">Weight</th>
                  <th className="py-1 font-medium text-right">Points × weight</th>
                </tr>
              </thead>
              <tbody>
                {round.parts.map((p) => {
                  const key = `${p.output} ${p.component}`;
                  return (
                    <tr key={key} className={`border-b border-border/50 ${p.output === activity.fa_output ? "bg-accent-50/40" : ""}`}>
                      <td className="py-1">
                        {COMPONENT_LABEL[key] ?? key}
                        {p.missing && <span className="ml-1 text-[11px] text-amber-700">(not tagged: scores 0)</span>}
                        {p.unfinished && <span className="ml-1 text-[11px] text-amber-700">(not scored yet: counts as 0)</span>}
                      </td>
                      <td className="py-1 text-right font-mono">{p.points == null ? "…" : fmtNum(p.points)}</td>
                      <td className="py-1 text-right font-mono">{fmtNum(p.weight)}</td>
                      <td className="py-1 text-right font-mono">{p.points == null ? "…" : fmtNum(p.points * p.weight)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <p className="mt-2 text-sm text-ink">
              {round.score == null ? (
                <span className="text-ink-400">The round is scored once every component has points.</span>
              ) : (
                <>
                  Round score = {fmtNum(sum)} ÷ (5 × {fmtNum(used)}) × 100 ={" "}
                  <span className="font-mono font-semibold">{fmtNum(round.score, decimals)}%</span>
                </>
              )}
            </p>
          </section>
        )}

        {pap && (
          <section className="rounded-md border border-border bg-surface px-3 py-2 text-sm">
            <span className="text-ink-400">{pap.pap_name} score for {office}: </span>
            <span className="font-mono font-semibold">{pap.score == null ? "not yet" : `${fmtNum(pap.score, decimals)}%`}</span>
            <span className="text-ink-400">
              {" "}
              (average of {pap.rounds_rated} rated round{pap.rounds_rated === 1 ? "" : "s"} of {pap.rounds_total}
              {pap.weight != null ? `; counts for ${fmtNum(pap.weight)} of the 100 Household points` : "; no PAP weight set yet"})
            </span>
          </section>
        )}

        <Link
          href={`/ratings/how?year=${year}`}
          className="inline-flex items-center gap-1.5 text-xs font-mono text-ink-400 hover:text-accent"
        >
          <BookOpen size={13} /> How ratings are computed
        </Link>
      </div>
    </Dialog>
  );
}

/** The crops rubric computation for one Establishment deliverable in one province or domain. */
function CropsBreakdown({
  activity,
  office,
  score,
  scores,
  year,
  onClose,
}: {
  activity: PapActivity;
  office: string;
  score: Extract<FaActivityScore, { timeliness: FaTimeliness }>;
  scores: PapFaScores;
  year: number;
  onClose: () => void;
}) {
  const decimals = scores.settings.decimals;
  const { timeliness: t, quality: q } = score;
  const qn = q.quantity;
  const st = q.standards;
  const pap = scores.est_paps?.[office] ?? null;
  const days = t.days;
  return (
    <Dialog title={`${activity.output_deliverable} · ${office}`} onClose={onClose} size="lg">
      <div className="space-y-5">
        <p className="text-xs text-ink-400">
          Establishment · crops rubric: Timeliness + Quantity + Quality. This deliverable is its own round.
        </p>
        <section>
          <h3 className="text-xs font-mono uppercase tracking-wider text-ink-400 mb-1">
            Timeliness <span className="normal-case tracking-normal">→ {t.points == null ? "not yet" : pts(t.points, t.max)}</span>
          </h3>
          <Row label="Due end date">
            {date(t.due)}
            {t.extension && <span className="text-purple-700"> · extended to {date(t.extension)}</span>}
          </Row>
          <Row label="Actual end date">{t.actual ? date(t.actual) : "not submitted"}</Row>
          {days != null && (
            <Row label="Days">
              {days < 0 ? `${-days} calendar day${days === -1 ? "" : "s"} early` : days === 0 ? "on the due date" : `${days} calendar day${days === 1 ? "" : "s"} late`}
              {t.extension ? ", counted from the extension" : ""}
            </Row>
          )}
          <Row label="Band">{t.band}</Row>
        </section>

        <section>
          <h3 className="text-xs font-mono uppercase tracking-wider text-ink-400 mb-1">
            Quantity: documents submitted{" "}
            <span className="normal-case tracking-normal">→ {qn?.points == null ? "not yet" : pts(qn.points, qn.max)}</span>
          </h3>
          <Row label="Submitted">
            {qn?.band ?? "—"}
            {qn?.default ? " (default)" : ""}
          </Row>
        </section>

        <section>
          <h3 className="text-xs font-mono uppercase tracking-wider text-ink-400 mb-1">
            Quality: standards met{" "}
            <span className="normal-case tracking-normal">→ {st?.points == null ? "not yet" : pts(st.points, st.max)}</span>
          </h3>
          {st?.status === "rated" ? (
            <ul className="space-y-1 py-1">
              {st.names.map((name, i) => {
                const yes = st.met?.includes(i);
                return (
                  <li key={i} className={`flex items-start gap-2 text-sm ${yes ? "text-ink" : "text-ink-400"}`}>
                    {yes ? <Check size={14} className="mt-0.5 text-emerald-600" /> : <X size={14} className="mt-0.5" />}
                    {name}
                  </li>
                );
              })}
              {st.default && <li className="text-[11px] text-ink-400">All met by default until RSSO unticks one.</li>}
            </ul>
          ) : (
            <Row label="Standards">{st?.band ?? "—"}</Row>
          )}
        </section>

        <section className="rounded-md border border-border bg-surface px-3 py-2 text-sm">
          {score.total == null ? (
            <span className="text-ink-400">The deliverable is scored once it is submitted or overdue.</span>
          ) : (
            <>
              Score = ({fmtNum(t.points)} + {fmtNum(qn?.points)} + {fmtNum(st?.points)}) ÷ {fmtNum(score.max_total)} × 100 ={" "}
              <span className="font-mono font-semibold">{fmtNum(score.score, decimals)}%</span>
            </>
          )}
        </section>

        {pap && (
          <section className="rounded-md border border-border bg-surface px-3 py-2 text-sm">
            <span className="text-ink-400">{pap.pap_name} Establishment score for {office}: </span>
            <span className="font-mono font-semibold">{pap.score == null ? "not yet" : `${fmtNum(pap.score, decimals)}%`}</span>
            <span className="text-ink-400">
              {" "}
              (average of {pap.rounds_rated} scored round{pap.rounds_rated === 1 ? "" : "s"} of {pap.rounds_total}
              {pap.domains ? "; Davao del Sur and Davao City averaged" : ""}
              {pap.weight != null ? `; weight ${fmtNum(pap.weight)} in Establishment` : pap.included === false ? "; not included in Establishment yet" : ""})
            </span>
          </section>
        )}

        <Link
          href={`/ratings/how?year=${year}`}
          className="inline-flex items-center gap-1.5 text-xs font-mono text-ink-400 hover:text-accent"
        >
          <BookOpen size={13} /> How ratings are computed
        </Link>
      </div>
    </Dialog>
  );
}
