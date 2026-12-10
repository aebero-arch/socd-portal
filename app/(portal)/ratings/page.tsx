import Link from "next/link";
import { BookOpen } from "lucide-react";
import { requireAccess } from "@/lib/access";
import { getMe } from "@/lib/me";
import PageHeader from "@/components/page-header";
import YearSelect from "@/components/year-select";
import { getFaRatings } from "@/lib/fa-actions";
import { getReleasedYears } from "@/lib/rating-release";
import { fmtNum, pickYear } from "@/lib/types";
import type { FaEstPap, FaProvinceRating, FaRatingsReport } from "@/lib/types";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "PAP Ratings — SOCD Portal",
  description: "Field Awards ratings per province, per focal person and per project, for the mid-year and year-end reviews.",
};

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

interface Props {
  searchParams: Promise<{ year?: string; period?: string }>;
}

function pct(n: number | null | undefined, decimals: number) {
  return n == null ? <span className="text-ink-400/60">—</span> : <span className="font-mono">{fmtNum(n, decimals)}%</span>;
}

function provinceId(office: string) {
  return "prov-" + office.toLowerCase().replace(/[^a-z]+/g, "-");
}

export default async function RatingsPage({ searchParams }: Props) {
  await requireAccess("/ratings");
  const { year: yearParam, period: periodParam } = await searchParams;
  const year = pickYear(yearParam, new Date().getFullYear());
  const period = periodParam === "midyear" ? "midyear" : "year";
  const thisYear = new Date().getFullYear();

  const [{ data, error }, me, released] = await Promise.all([getFaRatings(year, period), getMe(), getReleasedYears()]);
  const isRSSO = me?.portal_role === "RSSO" || me?.portal_role === "SuperAdmin";
  const cutoff = data?.settings.midyear_end_month ?? 6;

  const tabCls = (on: boolean) =>
    `px-3 py-1.5 text-xs font-mono rounded-md border transition-colors ${
      on ? "bg-accent-50 border-accent/40 text-accent-600" : "bg-surface border-border text-ink-400 hover:text-ink"
    }`;

  return (
    <div className="space-y-5">
      <PageHeader
        title={`${year} PAP Ratings`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Link href={`/ratings?year=${year}&period=midyear`} className={tabCls(period === "midyear")}>
              Mid-year (Jan–{MONTHS[cutoff - 1].slice(0, 3)})
            </Link>
            <Link href={`/ratings?year=${year}`} className={tabCls(period === "year")}>
              Year-end
            </Link>
            <Link
              href={`/ratings/how?year=${year}`}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-mono rounded-md border border-border bg-surface text-ink hover:border-accent/50 hover:text-accent"
            >
              <BookOpen size={13} /> How ratings are computed
            </Link>
            <YearSelect years={[thisYear - 1, thisYear, thisYear + 1]} value={year} basePath="/ratings" />
          </div>
        }
      />

      {isRSSO && (
        <p className="text-xs text-ink-400">
          {released.includes(year)
            ? `PSO accounts can see their own province's ${year} ratings.`
            : `PSO accounts can't see ${year} ratings yet. Release them with the switch on PAP Monitoring.`}
        </p>
      )}

      {!data ? (
        <div className="border border-border rounded-xl bg-surface p-10 text-center text-sm text-ink-400">
          {error ?? "The ratings couldn't be loaded."}
        </div>
      ) : Object.keys(data.provinces).length === 0 ? (
        <div className="border border-border rounded-xl bg-surface p-10 text-center text-sm text-ink-400">
          No ratings to show for your account.
        </div>
      ) : (
        <Report data={data} />
      )}
    </div>
  );
}

function Report({ data }: { data: FaRatingsReport }) {
  const d = data.settings.decimals;
  const offices = Object.keys(data.provinces);
  // Categories with a weight, plus any that already have a rating (shown with weight 0 so
  // RSSO sees them before giving them a share of the overall rating).
  const categories = Object.entries(data.settings.category_weights).filter(
    ([c, w]) => w > 0 || offices.some((o) => data.provinces[o].categories[c] != null)
  );

  return (
    <>
      <section className="rounded-xl border border-border bg-surface overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left font-mono text-[10px] uppercase tracking-wider text-ink-400 border-b border-border">
              <th className="px-4 py-2.5 font-medium">Province</th>
              <th className="px-4 py-2.5 font-medium text-right">Overall Field Awards</th>
              {categories.map(([c, w]) => (
                <th key={c} className="px-4 py-2.5 font-medium text-right">
                  {c} <span className="normal-case tracking-normal">({fmtNum(w)}%)</span>
                </th>
              ))}
              <th className="px-4 py-2.5 font-medium text-right">PAPs rated</th>
            </tr>
          </thead>
          <tbody>
            {offices.map((o) => {
              const p = data.provinces[o];
              const est = p.establishment?.paps ?? [];
              const rated = p.paps.filter((x) => x.score != null).length + est.filter((x) => x.score != null).length;
              return (
                <tr key={o} className="border-b border-border/50 last:border-0">
                  <td className="px-4 py-2.5">
                    <a href={`#${provinceId(o)}`} className="text-ink hover:text-accent">
                      {o}
                    </a>
                  </td>
                  <td className="px-4 py-2.5 text-right font-semibold">{pct(p.overall, d)}</td>
                  {categories.map(([c]) => (
                    <td key={c} className="px-4 py-2.5 text-right">
                      {pct(p.categories[c], d)}
                    </td>
                  ))}
                  <td className="px-4 py-2.5 text-right font-mono text-xs text-ink-400">
                    {rated} of {p.paps.length + est.length}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>
      <p className="text-[11px] text-ink-400 -mt-3">
        Overall = category ratings weighted as set in Rating Settings → General; categories without a rating, or with
        a weight of 0, add nothing.
        {data.settings.apply_pcw ? " Household ratings include the province class weight (PCW)." : ""}
        {data.settings.unfinished_rounds === "zero"
          ? " Rounds still waiting for a score count their missing parts as 0."
          : " Rounds still waiting for a score are left out."}
      </p>

      {offices.map((o) => (
        <ProvinceCard key={o} office={o} p={data.provinces[o]} decimals={d} applyPcw={data.settings.apply_pcw} />
      ))}

      <section className="rounded-xl border border-border bg-surface p-5 space-y-3">
        <div>
          <h2 className="font-display font-semibold text-base text-ink">Focal persons</h2>
          <p className="mt-0.5 text-xs text-ink-400">
            Each provincial focal person&apos;s rating is the plain average of the PAP scores they handle in their
            province (Household and Establishment); every PAP counts equally. Davao City focal persons are rated on
            Davao City&apos;s scores. Alternates aren&apos;t rated. Regional focal persons will have their own rating.
          </p>
        </div>
        {data.focal_persons.length === 0 ? (
          <p className="text-sm text-ink-400">No focal persons with rated PAPs yet. Set them on each PAP in PAP Monitoring.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left font-mono text-[10px] uppercase tracking-wider text-ink-400 border-b border-border">
                  <th className="py-2 pr-3 font-medium">Focal person</th>
                  <th className="py-2 px-3 font-medium">Province</th>
                  <th className="py-2 px-3 font-medium">PAPs handled</th>
                  <th className="py-2 pl-3 font-medium text-right">Average</th>
                </tr>
              </thead>
              <tbody>
                {data.focal_persons.map((f) => (
                  <tr key={`${f.focal_id}-${f.office}`} className="border-b border-border/50 last:border-0 align-top">
                    <td className="py-2 pr-3 text-ink">{f.focal_name ?? "—"}</td>
                    <td className="py-2 px-3 text-ink-700">{f.office}</td>
                    <td className="py-2 px-3">
                      <ul className="space-y-0.5">
                        {f.paps.map((x) => (
                          <li key={x.pap_id} className="text-xs text-ink-700">
                            <Link href={`/monitoring/${x.pap_id}`} className="hover:text-accent">
                              {x.pap_name}
                            </Link>
                            : {pct(x.score, d)}
                          </li>
                        ))}
                      </ul>
                    </td>
                    <td className="py-2 pl-3 text-right font-semibold">{pct(f.average, d)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}

function ProvinceCard({ office, p, decimals: d, applyPcw }: { office: string; p: FaProvinceRating; decimals: number; applyPcw: boolean }) {
  const weightTotal = p.paps.reduce((s, x) => s + (x.score != null && x.weight ? x.weight : 0), 0);
  const est = p.establishment;
  return (
    <section id={provinceId(office)} className="rounded-xl border border-border bg-surface p-5 space-y-3 scroll-mt-20">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h2 className="font-display font-semibold text-base text-ink">{office}</h2>
        <p className="text-sm text-ink-700">
          Household {pct(p.rating, d)}
          {applyPcw && p.base != null && (
            <span className="text-xs text-ink-400">
              {" "}
              = {fmtNum(p.base, d)}% × PCW {p.pcw} ({p.class}){p.capped ? ", capped at 100%" : ""}
            </span>
          )}
          {!applyPcw && p.capped && <span className="text-xs text-ink-400"> (capped at 100%)</span>}
          {est && est.paps.length > 0 && (
            <>
              <span className="text-ink-400"> · </span>Establishment {pct(est.rating, d)}
              {est.capped && <span className="text-xs text-ink-400"> (capped at 100%)</span>}
            </>
          )}
        </p>
      </div>
      {p.paps.length === 0 ? (
        <p className="text-sm text-ink-400">No Household rounds in this review period.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left font-mono text-[10px] uppercase tracking-wider text-ink-400 border-b border-border">
                <th className="py-2 pr-3 font-medium">Household PAP</th>
                <th className="py-2 px-3 font-medium text-right">Weight</th>
                <th className="py-2 px-3 font-medium text-right">Score</th>
                <th className="py-2 px-3 font-medium text-right">Rounds rated</th>
                <th className="py-2 pl-3 font-medium text-right">Share of Household</th>
              </tr>
            </thead>
            <tbody>
              {p.paps.map((x) => (
                <tr key={x.pap_id} className="border-b border-border/50 last:border-0">
                  <td className="py-2 pr-3">
                    <Link href={`/monitoring/${x.pap_id}`} className="text-ink hover:text-accent">
                      {x.pap_name}
                    </Link>
                    {x.domains && (
                      <span className="block text-[11px] text-ink-400">
                        {Object.entries(x.domains)
                          .map(([o, v]) => `${o} ${v.score == null ? "—" : `${fmtNum(v.score, d)}%`}`)
                          .join(" · ")}{" "}
                        (averaged)
                      </span>
                    )}
                  </td>
                  <td className="py-2 px-3 text-right font-mono text-xs">{x.weight == null ? "—" : fmtNum(x.weight)}</td>
                  <td className="py-2 px-3 text-right">{pct(x.score, d)}</td>
                  <td className="py-2 px-3 text-right font-mono text-xs text-ink-400">
                    {x.rounds_rated} of {x.rounds_total}
                  </td>
                  <td className="py-2 pl-3 text-right font-mono text-xs">
                    {x.score != null && x.weight && weightTotal
                      ? `${fmtNum((x.score * x.weight) / weightTotal, d)} pts`
                      : "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="text-[11px] text-ink-400">
        PAP score = average of its rated rounds (Davao del Sur and Davao City averaged). Household = Σ score × weight ÷ Σ weight
        {weightTotal ? ` (weights counted: ${fmtNum(weightTotal)})` : ""}; PAPs without a score or weight are left out.
      </p>
      {est && est.paps.length > 0 && <EstablishmentTable office={office} paps={est.paps} weightsCounted={est.weights_counted} decimals={d} />}
    </section>
  );
}

function EstablishmentTable({
  office,
  paps,
  weightsCounted,
  decimals: d,
}: {
  office: string;
  paps: FaEstPap[];
  weightsCounted: number;
  decimals: number;
}) {
  return (
    <div className="pt-2 space-y-2">
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left font-mono text-[10px] uppercase tracking-wider text-ink-400 border-b border-border">
              <th className="py-2 pr-3 font-medium">Establishment PAP</th>
              <th className="py-2 px-3 font-medium text-right">Weight</th>
              <th className="py-2 px-3 font-medium text-right">Score</th>
              <th className="py-2 px-3 font-medium text-right">Rounds rated</th>
              <th className="py-2 pl-3 font-medium text-right">Share of Establishment</th>
            </tr>
          </thead>
          <tbody>
            {paps.map((x) => (
              <tr key={x.pap_id} className="border-b border-border/50 last:border-0 align-top">
                <td className="py-2 pr-3">
                  <Link href={`/monitoring/${x.pap_id}`} className="text-ink hover:text-accent">
                    {x.pap_name}
                  </Link>
                  {x.domains && (
                    <span className="block text-[11px] text-ink-400">
                      {Object.entries(x.domains)
                        .map(([o, v]) => `${o === office ? office : o} ${v.score == null ? "—" : `${fmtNum(v.score, d)}%`}`)
                        .join(" · ")}{" "}
                      (averaged)
                    </span>
                  )}
                  {!x.included && <span className="block text-[11px] text-amber-700">Not included in Establishment yet</span>}
                </td>
                <td className="py-2 px-3 text-right font-mono text-xs">{x.weight == null ? "—" : fmtNum(x.weight)}</td>
                <td className="py-2 px-3 text-right">{pct(x.score, d)}</td>
                <td className="py-2 px-3 text-right font-mono text-xs text-ink-400">
                  {x.rounds_rated} of {x.rounds_total}
                </td>
                <td className="py-2 pl-3 text-right font-mono text-xs">
                  {x.score != null && x.weight && weightsCounted
                    ? `${fmtNum((x.score * x.weight) / weightsCounted, d)} pts`
                    : "—"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-[11px] text-ink-400">
        Each Establishment deliverable is its own round. PAP score = average of its rounds (Davao del Sur and Davao City
        averaged). Establishment = Σ score × weight ÷ Σ weight
        {weightsCounted ? ` (weights counted: ${fmtNum(weightsCounted)})` : ""}, over the included PAPs this province runs.
      </p>
    </div>
  );
}
