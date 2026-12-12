import Link from "next/link";
import { ChevronRight } from "lucide-react";
import type { ReactNode } from "react";
import { requireAccess } from "@/lib/access";
import PageHeader from "@/components/page-header";
import YearSelect from "@/components/year-select";
import { getRatingSettings } from "@/lib/rating-settings-actions";
import { EST_MULTI, FA_CATEGORIES, fmtNum, pickYear } from "@/lib/types";
import type { CropsSettings, EstMultiFamily, MultiSettings, TimelinessScale } from "@/lib/types";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "How ratings are computed — SOCD Portal",
  description: "The Field Awards formulas, scales, bands and weights for a year, from its Rating Settings.",
};

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

interface Props {
  searchParams: Promise<{ year?: string }>;
}

function Section({ n, title, children }: { n: number; title: string; children: ReactNode }) {
  return (
    <section className="rounded-xl border border-border bg-surface p-5 space-y-3">
      <h2 className="font-display font-semibold text-base text-ink">
        {n}. {title}
      </h2>
      <div className="space-y-3 text-sm text-ink-700 leading-relaxed">{children}</div>
    </section>
  );
}

function Formula({ children }: { children: ReactNode }) {
  return <p className="rounded-md bg-ink/[0.03] border border-border px-3 py-2 font-mono text-xs text-ink">{children}</p>;
}

const th = "py-1.5 pr-4 text-left font-mono text-[10px] uppercase tracking-wider text-ink-400 font-medium";
const td = "py-1.5 pr-4 border-t border-border/50";

function ScaleTable({ scale }: { scale: TimelinessScale }) {
  const rows = scale.bands.map((b, i) => {
    const low = i === 0 ? 0 : scale.bands[i - 1].max_days_late + 1;
    const label =
      b.max_days_late === 0 ? "On time (0 days late)" : low === b.max_days_late ? `${low} day${low === 1 ? "" : "s"} late` : `${low}–${b.max_days_late} days late`;
    return [label, b.points] as const;
  });
  const last = scale.bands[scale.bands.length - 1]?.max_days_late ?? 0;
  return (
    <table className="text-sm">
      <thead>
        <tr>
          <th className={th}>Submitted</th>
          <th className={th}>Points</th>
        </tr>
      </thead>
      <tbody>
        {rows.map(([label, pts]) => (
          <tr key={label}>
            <td className={td}>{label}</td>
            <td className={`${td} font-mono`}>{fmtNum(pts)}</td>
          </tr>
        ))}
        <tr>
          <td className={td}>More than {last} days late</td>
          <td className={`${td} font-mono`}>{fmtNum(scale.later_points)}</td>
        </tr>
        <tr>
          <td className={td}>Not submitted (past due)</td>
          <td className={`${td} font-mono`}>{fmtNum(scale.not_submitted_points)}</td>
        </tr>
      </tbody>
    </table>
  );
}

export default async function HowRatingsPage({ searchParams }: Props) {
  await requireAccess("/ratings");
  const { year: yearParam } = await searchParams;
  const year = pickYear(yearParam, new Date().getFullYear());
  const thisYear = new Date().getFullYear();
  const info = await getRatingSettings(year);

  return (
    <div className="space-y-5 max-w-4xl">
      <nav className="flex items-center gap-1 text-xs font-mono text-ink-400">
        <Link href={`/ratings?year=${year}`} className="hover:text-accent">
          PAP Ratings
        </Link>
        <ChevronRight size={12} />
        <span className="text-ink">How ratings are computed</span>
      </nav>
      <PageHeader
        title={`How ${year} ratings are computed`}
        actions={<YearSelect years={[thisYear - 1, thisYear, thisYear + 1]} value={year} basePath="/ratings/how" />}
      />
      {!info ? (
        <div className="border border-border rounded-xl bg-surface p-10 text-center text-sm text-ink-400">
          The settings couldn&apos;t be loaded. Please refresh the page.
        </div>
      ) : (
        <Explained year={year} info={info} />
      )}
    </div>
  );
}

function Explained({ year, info }: { year: number; info: NonNullable<Awaited<ReturnType<typeof getRatingSettings>>> }) {
  const { general: g, household: h } = info.settings;
  const w = h.weights;
  const cw = { Household: 100, ...(g.category_weights ?? {}) } as Record<string, number>;
  const cutoff = g.midyear_end_month ?? 6;
  const tp = h.topic_points;
  const n = h.nr_topics.length;

  return (
    <>
      <p className="text-sm text-ink-700">
        This page is built from the {year} Rating Settings{info.saved ? "" : " (not saved yet for this year, so these are carried over or the defaults)"}
        {info.locked ? `, which are locked` : ""}. Field Awards ratings currently cover Household surveys; Agri,
        Establishment, Censuses and CBMS follow when their rules are set.
      </p>

      <Section n={1} title="Timeliness of each deliverable (0–5 points)">
        <p>
          Days late are <strong>calendar days</strong> from the due end date to the actual end date. An approved
          extension replaces the due end date.
          {g.extension_cap != null
            ? ` A submission after the original due date under an extension gets at most ${fmtNum(g.extension_cap)} points.`
            : " A submission by an approved extension gets full points."}
        </p>
        <div className="grid gap-6 sm:grid-cols-2">
          <div>
            <p className="font-medium text-ink mb-1">Narrative Report (NR)</p>
            <ScaleTable scale={h.nr_timeliness} />
          </div>
          <div>
            <p className="font-medium text-ink mb-1">Data Files (DF)</p>
            <ScaleTable scale={h.df_timeliness} />
          </div>
        </div>
      </Section>

      <Section n={2} title="Quality of each deliverable (0–5 points)">
        <p className="font-medium text-ink">Narrative Report: topics covered</p>
        <ol className="list-decimal pl-5">
          {h.nr_topics.map((t, i) => (
            <li key={i}>{t}</li>
          ))}
        </ol>
        <p>
          A submitted report counts every topic as covered until RSSO unticks the missing ones. Points by topics
          covered:{" "}
          {tp
            .map((p, i) => `${i === n ? `all ${i}` : i === 0 ? "none" : i} → ${fmtNum(p)}`)
            .reverse()
            .join(", ")}
          .
        </p>
        <p className="font-medium text-ink pt-1">Data Files: share of samples with errors</p>
        <p>
          {h.error_entry === "count"
            ? "Entered as the number of samples with errors; the rate = that number ÷ the period's workload × 100."
            : "Entered as a percentage of samples with errors."}{" "}
          Upper limits are inclusive.
        </p>
        <table className="text-sm">
          <thead>
            <tr>
              <th className={th}>Error rate</th>
              <th className={th}>Points</th>
            </tr>
          </thead>
          <tbody>
            {h.error_bands.map((b, i) => (
              <tr key={i}>
                <td className={td}>{b.max_pct === 0 ? "No errors (0%)" : `Up to ${fmtNum(b.max_pct)}%`}</td>
                <td className={`${td} font-mono`}>{fmtNum(b.points)}</td>
              </tr>
            ))}
            <tr>
              <td className={td}>Above {fmtNum(h.error_bands[h.error_bands.length - 1]?.max_pct ?? 0)}%</td>
              <td className={`${td} font-mono`}>{fmtNum(h.above_points)}</td>
            </tr>
          </tbody>
        </table>
        <p>A deliverable past due and not submitted scores 0 for quality too.</p>
      </Section>

      <Section n={3} title="Round score (per province)">
        <p>
          A round is one PAP&apos;s Narrative Report and Data Files for one month or quarter (or once for a one-time
          PAP). Its four components are weighted:
        </p>
        <Formula>
          Round % = (NR timeliness × {fmtNum(w.tnr)} + NR quality × {fmtNum(w.qlnr)} + DF timeliness × {fmtNum(w.tdf)} + DF
          quality × {fmtNum(w.qldf)}) ÷ (5 × {fmtNum(w.tnr + w.qlnr + w.tdf + w.qldf)}) × 100
        </Formula>
        <p>
          {h.missing_output === "strict"
            ? "If a round has no Narrative Report or no Data Files tagged, the missing part scores 0."
            : "If a round has no Narrative Report or no Data Files tagged, the missing part is left out and the weights of the rest are used."}{" "}
          {g.unfinished_rounds === "zero"
            ? "A part still waiting for a score (not yet due, or quality not yet entered) counts as 0."
            : "A round is scored once every part has points; until then it is left out."}
        </p>
      </Section>

      <Section n={4} title="PAP score and Household rating (per province)">
        <Formula>PAP score % = average of the PAP&apos;s scored rounds (each round counts equally)</Formula>
        <Formula>Household % = Σ (PAP score × PAP weight) ÷ Σ PAP weights</Formula>
        <p>
          PAP weights are set in Rating Settings → Household and add up to 100. PAPs without a score or a weight are
          left out.
          {g.apply_pcw
            ? " The Household rating is then multiplied by the province class weight (PCW)."
            : " The province class weight (PCW) is off, so each province's rating is its own score."}
          {g.cap_100 ? " No rating goes above 100%." : ""}
        </p>
      </Section>

      {info.settings.establishment?.crops && <CropsExplained crops={info.settings.establishment.crops} />}
      {info.settings.establishment?.multi && <MultiExplained multi={info.settings.establishment.multi} />}
      {info.settings.establishment?.monthly && <MonthlyExplained m={info.settings.establishment.monthly} />}

      <Section n={8} title="Overall Field Awards rating (per province)">
        <Formula>
          Overall % = Σ (category rating × category weight) ÷ Σ weights of the categories that have a rating
        </Formula>
        <table className="text-sm">
          <thead>
            <tr>
              <th className={th}>Category</th>
              <th className={th}>Weight</th>
            </tr>
          </thead>
          <tbody>
            {FA_CATEGORIES.map((c) => (
              <tr key={c}>
                <td className={td}>{c}</td>
                <td className={`${td} font-mono`}>{fmtNum(cw[c] ?? 0)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Section>

      <Section n={9} title="Focal persons">
        <Formula>Focal person % = average of the scores of the PAPs they handle in their province (equal weights, Household and Establishment)</Formula>
        <p>Only main provincial focal persons are rated, not alternates. Regional focal persons will have their own rating.</p>
      </Section>

      <Section n={10} title="Review periods">
        <p>
          <strong>Mid-year</strong> covers January to {MONTHS[cutoff - 1]}: monthly rounds up to {MONTHS[cutoff - 1]},
          quarterly rounds whose quarter ends by then, and one-time deliverables due by the end of {MONTHS[cutoff - 1]}.{" "}
          <strong>Year-end</strong> covers the whole year.
        </p>
      </Section>
    </>
  );
}

function signed(d: number) {
  if (d < 0) return `${-d} day${d === -1 ? "" : "s"} early`;
  if (d === 0) return "on the due date";
  return `${d} day${d === 1 ? "" : "s"} late`;
}

/** Most points a rubric gives (Timeliness + Quantity + Quality). */
function rubricTotal(r: CropsSettings) {
  const ts = r.timeliness;
  const qn = r.quantity_points;
  return Math.max(...ts.bands.map((b) => b.points), ts.later_points) + Math.max(qn.all, qn.half, qn.less) + Math.max(...r.standard_points);
}

/** Establishment, crops rubric: how one deliverable, a PAP and the category are scored. */
function CropsExplained({ crops }: { crops: CropsSettings }) {
  return (
    <Section n={5} title="Establishment: crops rubric (RCSS:C, CrPS:E, PPS:E, CPS:E, MPCSRS:E)">
      <p>
        Deliverables tagged Establishment → Crops rubric. Each deliverable is its own round, scored per province and
        for Davao City separately.
      </p>
      <Formula>
        Deliverable % = (Timeliness + Quantity + Quality) ÷ {fmtNum(rubricTotal(crops))} × 100
      </Formula>
      <RubricTables rubric={crops} />
      <p>Standards: {crops.standards.join("; ")}. All count as met until RSSO unticks one; documents count as all.</p>
      <Formula>PAP % = average of its rounds · Davao del Sur % = (Davao del Sur + Davao City) ÷ 2</Formula>
      <Formula>
        Establishment % = Σ (PAP % × Establishment weight) ÷ Σ weights of the included PAPs the province runs
      </Formula>
    </Section>
  );
}

/** Establishment, LPS:E and LaPAD: outputs scored on a rubric, then weighted into a quarter's round. */
function MultiExplained({ multi }: { multi: MultiSettings }) {
  return (
    <Section n={6} title="Establishment: LPS:E and LaPAD (outputs per quarter)">
      <p>
        Each deliverable is tagged with its output (e.g. LPS:E · EDRW). Each output is scored on the rubric below; the
        outputs of one quarter make the round.
      </p>
      <Formula>Output % = (Timeliness + Quantity + Quality) ÷ {fmtNum(rubricTotal(multi))} × 100</Formula>
      <Formula>Round % = Σ (output % × output weight) ÷ Σ weights of the outputs the round has</Formula>
      <RubricTables rubric={multi} />
      <div className="grid gap-4 sm:grid-cols-2">
        {(Object.keys(EST_MULTI) as EstMultiFamily[]).map((fam) => {
          const rows = multi.outputs[fam] ?? [];
          return (
            <table key={fam} className="text-sm">
              <thead>
                <tr>
                  <th className={th}>{EST_MULTI[fam].name} output</th>
                  <th className={th}>Weight</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((o) => (
                  <tr key={o.code}>
                    <td className={td}>{o.name}</td>
                    <td className={`${td} font-mono`}>{fmtNum(o.weight)}%</td>
                  </tr>
                ))}
                <tr>
                  <td className={`${td} text-ink-400`}>Total</td>
                  <td className={`${td} font-mono`}>{fmtNum(rows.reduce((t, o) => t + o.weight, 0))}%</td>
                </tr>
              </tbody>
            </table>
          );
        })}
      </div>
      <p>
        Weights that don&apos;t total 100 (LaPAD&apos;s 90 in the manual) are re-scaled, and an output with no
        deliverable that quarter is left out. Standards: {multi.standards.join("; ")}. All count as met until RSSO
        unticks one; documents count as all.
      </p>
      <Formula>PAP % = average of its quarter rounds · Davao del Sur % = (Davao del Sur + Davao City) ÷ 2</Formula>
    </Section>
  );
}

/** Establishment, MISSI and PPS: shares of each month's workload. */
function MonthlyExplained({ m }: { m: { t_points: number; qn_points: number; ql_points: number } }) {
  const full = m.t_points + m.qn_points + m.ql_points;
  return (
    <Section n={7} title="Establishment: MISSI and PPS (monthly questionnaires)">
      <p>
        Monthly deliverables tagged Establishment → MISSI / PPS questionnaires; each month&apos;s due date is its cut-off.
        The province enters the month&apos;s workload and the counts received by the cut-off, received, and good (MISSI:
        has the value of production and/or net sales; PPS: has a price for each commodity) in the PAP&apos;s Workload panel.
      </p>
      <Formula>
        {`Month: Timeliness = by cut-off ÷ workload × ${fmtNum(m.t_points)} · Quantity = received ÷ workload × ${fmtNum(m.qn_points)} · Quality = good ÷ workload × ${fmtNum(m.ql_points)}`}
      </Formula>
      <Formula>
        {`PAP % = (average Timeliness + Σ received ÷ Σ workload × ${fmtNum(m.qn_points)} + average Quality) ÷ ${fmtNum(full)} × 100`}
      </Formula>
      <p>Averages and totals are over the months scored in the review period; a month with no workload is left out.</p>
    </Section>
  );
}

/** A rubric's three scales: timeliness by days, quantity by documents, quality by standards met. */
function RubricTables({ rubric: crops }: { rubric: CropsSettings }) {
  const ts = crops.timeliness;
  const qn = crops.quantity_points;
  const lastDays = ts.bands[ts.bands.length - 1]?.max_days ?? 0;
  return (
      <div className="grid gap-4 sm:grid-cols-3">
        <table className="text-sm">
          <thead>
            <tr>
              <th className={th}>Submitted</th>
              <th className={th}>Timeliness</th>
            </tr>
          </thead>
          <tbody>
            {ts.bands.map((b, i) => {
              const prev = i === 0 ? null : ts.bands[i - 1].max_days;
              const label =
                i === 0
                  ? b.max_days < 0
                    ? `${-b.max_days}+ days early`
                    : `up to ${signed(b.max_days)}`
                  : prev !== null && prev + 1 === b.max_days
                  ? signed(b.max_days)
                  : `${signed(prev! + 1)} to ${signed(b.max_days)}`;
              return (
                <tr key={i}>
                  <td className={td}>{label}</td>
                  <td className={`${td} font-mono`}>{fmtNum(b.points)}</td>
                </tr>
              );
            })}
            <tr>
              <td className={td}>{signed(lastDays + 1)} or more</td>
              <td className={`${td} font-mono`}>{fmtNum(ts.later_points)}</td>
            </tr>
            <tr>
              <td className={td}>Not submitted</td>
              <td className={`${td} font-mono`}>{fmtNum(ts.not_submitted_points)}</td>
            </tr>
          </tbody>
        </table>
        <table className="text-sm">
          <thead>
            <tr>
              <th className={th}>Documents</th>
              <th className={th}>Quantity</th>
            </tr>
          </thead>
          <tbody>
            <tr><td className={td}>All required</td><td className={`${td} font-mono`}>{fmtNum(qn.all)}</td></tr>
            <tr><td className={td}>50% or more</td><td className={`${td} font-mono`}>{fmtNum(qn.half)}</td></tr>
            <tr><td className={td}>Less than 50%</td><td className={`${td} font-mono`}>{fmtNum(qn.less)}</td></tr>
            <tr><td className={td}>Not submitted</td><td className={`${td} font-mono`}>0</td></tr>
          </tbody>
        </table>
        <table className="text-sm">
          <thead>
            <tr>
              <th className={th}>Standards met</th>
              <th className={th}>Quality</th>
            </tr>
          </thead>
          <tbody>
            {crops.standard_points.map((p, i) => (
              <tr key={i}>
                <td className={td}>{i} of {crops.standards.length}</td>
                <td className={`${td} font-mono`}>{fmtNum(p)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
  );
}
