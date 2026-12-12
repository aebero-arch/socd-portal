"use client";

import DateInput from "@/components/date-input";
import { fmtDateTime } from "@/lib/types";
import { useState } from "react";
import type { ReactNode } from "react";
import { Lock, Plus, Save, Trash2, Check, AlertCircle } from "lucide-react";
import { useSaveStatus } from "@/lib/form-status";
import { saveRatingSettings } from "@/lib/rating-settings-actions";
import { FA_CATEGORIES, PERMISSION_ROWS, PSO_OFFICES } from "@/lib/types";
import type { CropsSettings, EstMultiFamily, MultiSettings, PortalRole, RatingSettings, RatingSettingsInfo, TimelinessScale } from "@/lib/types";
import { EST_MULTI } from "@/lib/types";

const inputCls =
  "rounded-md border border-border bg-background px-2.5 py-1.5 text-sm text-ink focus:outline-none focus:ring-2 focus:ring-accent/20 disabled:opacity-50";
const numCls = `${inputCls} w-20 text-right font-mono`;
const smallBtn =
  "inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-border text-xs font-mono text-ink-400 hover:text-accent hover:border-accent/40 transition-colors cursor-pointer disabled:opacity-40";

const TABS = [
  { id: "general", label: "General" },
  { id: "household", label: "Household" },
  { id: "agri", label: "Agri" },
  { id: "establishment", label: "Establishment" },
  { id: "censuses", label: "Censuses" },
  { id: "cbms", label: "CBMS" },
] as const;
type TabId = (typeof TABS)[number]["id"];

const OTHER_TABS: { id: TabId; note: string }[] = [
  { id: "agri", note: "Rules for Agri aren't set up yet." },
  { id: "censuses", note: "Rules for Censuses aren't set up yet." },
  {
    id: "cbms",
    note: "Rules for CBMS aren't set up yet. Planned: activity types (meeting, forum, presentation) with a date of conduct, and a narrative report due a set number of working days later, skipping the holidays under General.",
  },
];

const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

/** Household carries the whole overall rating until other categories have rules. */
const DEFAULT_CATEGORY_WEIGHTS: Record<string, number> = { Household: 100, Agri: 0, Establishment: 0, Censuses: 0, CBMS: 0 };

function TabBar({ tab, onChange }: { tab: TabId; onChange: (t: TabId) => void }) {
  return (
    <div role="tablist" aria-label="Rating settings" className="flex flex-wrap gap-1 border-b border-border">
      {TABS.map((t) => (
        <button
          key={t.id}
          type="button"
          role="tab"
          aria-selected={tab === t.id}
          onClick={() => {
            onChange(t.id);
            const url = new URL(window.location.href);
            url.searchParams.set("tab", t.id);
            window.history.replaceState(null, "", url.toString());
          }}
          className={`-mb-px px-4 py-2 text-sm border-b-2 transition-colors cursor-pointer ${
            tab === t.id ? "border-accent text-accent font-medium" : "border-transparent text-ink-400 hover:text-ink"
          }`}
        >
          {t.label}
        </button>
      ))}
    </div>
  );
}

function Section({ title, lead, children }: { title: string; lead?: string; children: ReactNode }) {
  return (
    <section className="rounded-xl border border-border bg-surface p-5 space-y-4">
      <div>
        <h2 className="font-display font-semibold text-base text-ink">{title}</h2>
        {lead && <p className="mt-0.5 text-xs text-ink-400">{lead}</p>}
      </div>
      {children}
    </section>
  );
}

function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div>
      <p className="text-[10px] font-mono uppercase tracking-wider text-ink-700 mb-1">{label}</p>
      {children}
      {hint && <p className="mt-1 text-[11px] text-ink-400">{hint}</p>}
    </div>
  );
}

/** A number box that keeps what's typed and reports a number (NaN while empty). */
function Num({
  value,
  onChange,
  step = 1,
  min,
  max,
  disabled,
  label,
}: {
  value: number;
  onChange: (n: number) => void;
  step?: number;
  min?: number;
  max?: number;
  disabled?: boolean;
  label: string;
}) {
  return (
    <input
      type="number"
      aria-label={label}
      className={numCls}
      value={Number.isNaN(value) ? "" : value}
      step={step}
      min={min}
      max={max}
      disabled={disabled}
      onChange={(e) => onChange(e.target.value === "" ? NaN : Number(e.target.value))}
    />
  );
}

/** Days late → points, as an editable list of bands plus "later" and "not submitted". */
function TimelinessEditor({
  scale,
  onChange,
  disabled,
  what,
}: {
  scale: TimelinessScale;
  onChange: (s: TimelinessScale) => void;
  disabled: boolean;
  what: string;
}) {
  const setBand = (i: number, key: "max_days_late" | "points", v: number) =>
    onChange({ ...scale, bands: scale.bands.map((b, j) => (j === i ? { ...b, [key]: v } : b)) });
  return (
    <div className="space-y-1.5">
      {scale.bands.map((b, i) => (
        <div key={i} className="flex flex-wrap items-center gap-2 text-sm">
          <span className="text-ink-400 w-24">{i === 0 ? "On time, or up to" : "Up to"}</span>
          <Num label={`${what} band ${i + 1} days late`} value={b.max_days_late} min={0} max={365} disabled={disabled} onChange={(v) => setBand(i, "max_days_late", v)} />
          <span className="text-ink-400">days late →</span>
          <Num label={`${what} band ${i + 1} points`} value={b.points} min={0} max={5} step={0.5} disabled={disabled} onChange={(v) => setBand(i, "points", v)} />
          <span className="text-ink-400">points</span>
          {scale.bands.length > 1 && (
            <button
              type="button"
              aria-label={`Remove ${what} band ${i + 1}`}
              disabled={disabled}
              onClick={() => onChange({ ...scale, bands: scale.bands.filter((_, j) => j !== i) })}
              className="p-1 text-ink-400 hover:text-red-500 cursor-pointer disabled:opacity-40"
            >
              <Trash2 size={13} />
            </button>
          )}
        </div>
      ))}
      <button
        type="button"
        disabled={disabled || scale.bands.length >= 10}
        className={smallBtn}
        onClick={() => {
          const last = scale.bands[scale.bands.length - 1];
          onChange({ ...scale, bands: [...scale.bands, { max_days_late: (last?.max_days_late ?? 0) + 1, points: 0 }] });
        }}
      >
        <Plus size={12} /> Add band
      </button>
      <div className="flex flex-wrap items-center gap-2 text-sm pt-1">
        <span className="text-ink-400 w-24">Later than that</span>
        <Num label={`${what} later points`} value={scale.later_points} min={0} max={5} step={0.5} disabled={disabled} onChange={(v) => onChange({ ...scale, later_points: v })} />
        <span className="text-ink-400">points</span>
      </div>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="text-ink-400 w-24">Not submitted</span>
        <Num label={`${what} not submitted points`} value={scale.not_submitted_points} min={0} max={5} step={0.5} disabled={disabled} onChange={(v) => onChange({ ...scale, not_submitted_points: v })} />
        <span className="text-ink-400">points</span>
      </div>
    </div>
  );
}

/** "2 days early", "on the due date", "3 days late" for a signed day count. */
function signedDays(d: number) {
  if (Number.isNaN(d)) return "…";
  if (d < 0) return `${-d} day${d === -1 ? "" : "s"} early`;
  if (d === 0) return "the due date";
  return `${d} day${d === 1 ? "" : "s"} late`;
}

/** Crops rubric: signed-days timeliness bands, quantity points, standards and their points. */
function CropsEditor({
  crops,
  onChange,
  disabled,
  name = "Crops",
  intro,
}: {
  crops: CropsSettings;
  onChange: (c: CropsSettings) => void;
  disabled: boolean;
  /** Prefix for field labels (screen readers). */
  name?: string;
  /** Replaces the crops rubric's opening paragraph. */
  intro?: (total: string) => ReactNode;
}) {
  const ts = crops.timeliness;
  const setTs = (patch: Partial<CropsSettings["timeliness"]>) => onChange({ ...crops, timeliness: { ...ts, ...patch } });
  const setBand = (i: number, key: "max_days" | "points", v: number) =>
    setTs({ bands: ts.bands.map((b, j) => (j === i ? { ...b, [key]: v } : b)) });
  const tMax = Math.max(...ts.bands.map((b) => b.points), ts.later_points);
  const qnMax = Math.max(crops.quantity_points.all, crops.quantity_points.half, crops.quantity_points.less);
  const qlMax = Math.max(...crops.standard_points);
  const total = tMax + qnMax + qlMax;

  function setStandards(names: string[]) {
    // One points entry per number met, from none to all; "all" keeps its points.
    const old = crops.standard_points;
    const allPoints = old[old.length - 1] ?? 45;
    const points = Array.from({ length: names.length + 1 }, (_, i) => {
      if (i === names.length) return allPoints;
      if (i < old.length - 1) return old[i];
      return old[Math.max(0, old.length - 2)] ?? 0;
    });
    onChange({ ...crops, standards: names, standard_points: points });
  }

  return (
    <div className="space-y-5">
      {intro ? (
        <p className="text-xs text-ink-400">{intro(Number.isNaN(total) ? "…" : String(total))}</p>
      ) : (
      <p className="text-xs text-ink-400">
        For deliverables tagged Field Awards → Establishment → Crops rubric (RCSS:C, CrPS:E, PPS:E, CPS:E, MPCSRS:E). A
        deliverable&apos;s score = (Timeliness + Quantity + Quality) ÷ {Number.isNaN(total) ? "…" : total} × 100. Each
        deliverable is its own round; a PAP&apos;s score is the average of its rounds, and Davao City is averaged with
        Davao del Sur.
      </p>
      )}
      <Field
        label={`Timeliness (up to ${Number.isNaN(tMax) ? "…" : tMax} points)`}
        hint="Calendar days from the due date (or the extension). Use a negative number for days early: −2 means 2 or more days early."
      >
        <div className="space-y-1.5">
          {ts.bands.map((b, i) => (
            <div key={i} className="flex flex-wrap items-center gap-2 text-sm">
              <span className="text-ink-400 w-24">{i === 0 ? "Up to" : "Then up to"}</span>
              <Num label={`${name} band ${i + 1} days`} value={b.max_days} min={-60} max={365} disabled={disabled} onChange={(v) => setBand(i, "max_days", v)} />
              <span className="text-ink-400 w-32">({signedDays(b.max_days)}) →</span>
              <Num label={`${name} band ${i + 1} points`} value={b.points} min={0} max={100} disabled={disabled} onChange={(v) => setBand(i, "points", v)} />
              <span className="text-ink-400">points</span>
              {ts.bands.length > 1 && (
                <button
                  type="button"
                  aria-label={`Remove ${name} band ${i + 1}`}
                  disabled={disabled}
                  onClick={() => setTs({ bands: ts.bands.filter((_, j) => j !== i) })}
                  className="p-1 text-ink-400 hover:text-red-500 cursor-pointer disabled:opacity-40"
                >
                  <Trash2 size={13} />
                </button>
              )}
            </div>
          ))}
          <button
            type="button"
            disabled={disabled || ts.bands.length >= 10}
            className={smallBtn}
            onClick={() => {
              const last = ts.bands[ts.bands.length - 1];
              setTs({ bands: [...ts.bands, { max_days: (last?.max_days ?? 0) + 1, points: 0 }] });
            }}
          >
            <Plus size={12} /> Add band
          </button>
          <div className="flex flex-wrap items-center gap-2 text-sm pt-1">
            <span className="text-ink-400 w-24">Later than that</span>
            <Num label={`${name} later points`} value={ts.later_points} min={0} max={100} disabled={disabled} onChange={(v) => setTs({ later_points: v })} />
            <span className="text-ink-400">points</span>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="text-ink-400 w-24">Not submitted</span>
            <Num label={`${name} not submitted points`} value={ts.not_submitted_points} min={0} max={100} disabled={disabled} onChange={(v) => setTs({ not_submitted_points: v })} />
            <span className="text-ink-400">points</span>
          </div>
        </div>
      </Field>

      <Field label={`Quantity: documents submitted (up to ${Number.isNaN(qnMax) ? "…" : qnMax} points)`} hint="Not submitted scores 0. RSSO picks the band; it is All by default once submitted.">
        <div className="space-y-1.5">
          {(
            [
              ["all", "All required documents"],
              ["half", "50% or more, not all"],
              ["less", "Less than 50%"],
            ] as const
          ).map(([key, label]) => (
            <div key={key} className="flex items-center gap-2 text-sm">
              <span className="text-ink-700 w-48">{label}</span>
              <Num
                label={`${name} quantity ${label}`}
                value={crops.quantity_points[key]}
                min={0}
                max={100}
                disabled={disabled}
                onChange={(v) => onChange({ ...crops, quantity_points: { ...crops.quantity_points, [key]: v } })}
              />
              <span className="text-ink-400">points</span>
            </div>
          ))}
        </div>
      </Field>

      <Field label={`Quality: standards met (up to ${Number.isNaN(qlMax) ? "…" : qlMax} points)`} hint="All are met by default; RSSO unticks the ones the output tables fail.">
        <div className="space-y-1.5">
          {crops.standards.map((name, i) => (
            <div key={i} className="flex items-center gap-2">
              <input
                type="text"
                aria-label={`Standard ${i + 1}`}
                value={name}
                disabled={disabled}
                onChange={(e) => setStandards(crops.standards.map((x, j) => (j === i ? e.target.value : x)))}
                className="flex-1 rounded-md border border-border bg-background px-2 py-1 text-sm text-ink focus:outline-none focus:ring-2 focus:ring-accent/20 disabled:opacity-50"
              />
              {crops.standards.length > 1 && (
                <button
                  type="button"
                  aria-label={`Remove standard ${i + 1}`}
                  disabled={disabled}
                  onClick={() => setStandards(crops.standards.filter((_, j) => j !== i))}
                  className="p-1 text-ink-400 hover:text-red-500 cursor-pointer disabled:opacity-40"
                >
                  <Trash2 size={13} />
                </button>
              )}
            </div>
          ))}
          <button
            type="button"
            className={smallBtn}
            disabled={disabled || crops.standards.length >= 5}
            onClick={() => setStandards([...crops.standards, ""])}
          >
            <Plus size={12} /> Add standard
          </button>
        </div>
        <div className="mt-3 flex flex-wrap gap-3">
          {crops.standard_points.map((pt, i) => (
            <label key={i} className="flex items-center gap-1.5 text-sm">
              <span className="text-ink-700">{i === crops.standards.length ? `All ${i}` : i === 0 ? "None" : `${i}`} met</span>
              <Num
                label={`Points for ${i} standards met`}
                value={pt}
                min={0}
                max={100}
                disabled={disabled}
                onChange={(v) => onChange({ ...crops, standard_points: crops.standard_points.map((x, j) => (j === i ? v : x)) })}
              />
            </label>
          ))}
        </div>
      </Field>
    </div>
  );
}

type MonthlyPoints = RatingSettings["establishment"]["monthly"];

/** MISSI / PPS: points for each part, as shares of the month's workload. */
function MonthlyEditor({ monthly, onChange, disabled }: { monthly: MonthlyPoints; onChange: (m: MonthlyPoints) => void; disabled: boolean }) {
  const total = monthly.t_points + monthly.qn_points + monthly.ql_points;
  const rows: [keyof MonthlyPoints, string, string][] = [
    ["t_points", "Timeliness", "received by the cut-off ÷ workload"],
    ["qn_points", "Quantity", "received ÷ workload"],
    ["ql_points", "Quality", "good questionnaires ÷ workload"],
  ];
  return (
    <div className="space-y-3">
      <p className="text-xs text-ink-400">
        {`For monthly deliverables tagged Establishment → MISSI / PPS questionnaires; the due date is the month's cut-off. The province enters the workload and the counts Received by cut-off, Received and Good in the PAP's Workload panel (turn them on in General → Workload). Month score = (Timeliness + Quantity + Quality) ÷ ${Number.isNaN(total) ? "…" : total} × 100. A PAP's Timeliness and Quality are averaged over its months; Quantity uses the year's totals. Months with no workload are left out.`}
      </p>
      <div className="space-y-1.5">
        {rows.map(([key, name, how]) => (
          <label key={key} className="flex flex-wrap items-center gap-2 text-sm">
            <span className="w-24 text-ink-700">{name}</span>
            <Num label={`MISSI / PPS ${name} points`} value={monthly[key]} min={0} max={100} disabled={disabled} onChange={(v) => onChange({ ...monthly, [key]: v })} />
            <span className="text-xs text-ink-400">{`points × ${how}`}</span>
          </label>
        ))}
      </div>
    </div>
  );
}

/** LPS:E and LaPAD output weights: one weight per output; a round re-scales them over the outputs it has. */
function OutputWeightsEditor({
  multi,
  onChange,
  disabled,
}: {
  multi: MultiSettings;
  onChange: (m: MultiSettings) => void;
  disabled: boolean;
}) {
  return (
    <div className="grid gap-5 md:grid-cols-2">
      {(Object.keys(EST_MULTI) as EstMultiFamily[]).map((fam) => {
        const rows = multi.outputs[fam] ?? [];
        const sum = rows.reduce((t, o) => t + (Number.isNaN(o.weight) ? 0 : o.weight), 0);
        return (
          <Field
            key={fam}
            label={`${EST_MULTI[fam].name} output weights (total ${sum})`}
            hint={sum === 100 ? undefined : `Totals ${sum}: each round's weights are re-scaled to 100.`}
          >
            <div className="space-y-1.5">
              {rows.map((o, i) => (
                <label key={o.code} className="flex items-center gap-2 text-sm">
                  <span className="flex-1 text-ink-700">{o.name}</span>
                  <Num
                    label={`${EST_MULTI[fam].name} ${o.name} weight`}
                    value={o.weight}
                    min={0}
                    max={100}
                    disabled={disabled}
                    onChange={(v) =>
                      onChange({ ...multi, outputs: { ...multi.outputs, [fam]: rows.map((x, j) => (j === i ? { ...x, weight: v } : x)) } })
                    }
                  />
                  <span className="w-4 text-ink-400">%</span>
                </label>
              ))}
            </div>
          </Field>
        );
      })}
    </div>
  );
}

/** Problems the page can spot before saving (the API checks them again). */
function problems(s: RatingSettings): string[] {
  const out: string[] = [];
  const nums = (xs: number[]) => xs.some((x) => Number.isNaN(x));
  const crops = s.establishment?.crops;
  if (crops) {
    const days = crops.timeliness.bands.map((b) => b.max_days);
    if (
      nums([
        ...days,
        ...crops.timeliness.bands.map((b) => b.points),
        crops.timeliness.later_points,
        crops.timeliness.not_submitted_points,
        crops.quantity_points.all,
        crops.quantity_points.half,
        crops.quantity_points.less,
        ...crops.standard_points,
      ])
    ) {
      out.push("Crops rubric: fill in every number.");
    } else if (days.some((d, i) => i > 0 && d <= days[i - 1])) {
      out.push("Crops rubric timeliness: list the bands from earliest to latest, each different.");
    }
    if (crops.standards.some((t) => !t.trim())) out.push("Every crops rubric standard needs a name.");
  }
  const monthly = s.establishment?.monthly;
  if (monthly) {
    const m = [monthly.t_points, monthly.qn_points, monthly.ql_points];
    if (nums(m)) out.push("MISSI / PPS: fill in every number.");
    else if (m.reduce((a, b) => a + b, 0) <= 0) out.push("MISSI / PPS: give at least one part some points.");
  }
  const multi = s.establishment?.multi;
  if (multi) {
    const days = multi.timeliness.bands.map((b) => b.max_days);
    const weights = Object.values(multi.outputs).flat().map((o) => o.weight);
    if (
      nums([
        ...days,
        ...multi.timeliness.bands.map((b) => b.points),
        multi.timeliness.later_points,
        multi.timeliness.not_submitted_points,
        multi.quantity_points.all,
        multi.quantity_points.half,
        multi.quantity_points.less,
        ...multi.standard_points,
        ...weights,
      ])
    ) {
      out.push("LPS:E / LaPAD: fill in every number.");
    } else if (days.some((d, i) => i > 0 && d <= days[i - 1])) {
      out.push("LPS:E / LaPAD timeliness: list the bands from earliest to latest, each different.");
    }
    if (multi.standards.some((t) => !t.trim())) out.push("Every LPS:E / LaPAD standard needs a name.");
    for (const fam of Object.keys(EST_MULTI) as EstMultiFamily[]) {
      if ((multi.outputs[fam] ?? []).reduce((t, o) => t + (o.weight || 0), 0) <= 0) {
        out.push(`${EST_MULTI[fam].name}: give at least one output a weight.`);
      }
    }
  }
  const h = s.household;
  const w = h.weights;
  if (nums([w.tnr, w.qlnr, w.tdf, w.qldf]) || Math.abs(w.tnr + w.qlnr + w.tdf + w.qldf - 100) > 0.001) {
    out.push("The four component weights must add up to 100.");
  }
  for (const [label, sc] of [
    ["Narrative report timeliness", h.nr_timeliness],
    ["Data files timeliness", h.df_timeliness],
  ] as const) {
    const days = sc.bands.map((b) => b.max_days_late);
    if (nums([...days, ...sc.bands.map((b) => b.points), sc.later_points, sc.not_submitted_points])) {
      out.push(`${label}: fill in every number.`);
    } else if (days.some((d, i) => i > 0 && d <= days[i - 1])) {
      out.push(`${label}: list the bands from fewest to most days late, each different.`);
    }
  }
  const pcts = h.error_bands.map((b) => b.max_pct);
  if (nums([...pcts, ...h.error_bands.map((b) => b.points), h.above_points])) {
    out.push("Error-rate bands: fill in every number.");
  } else if (pcts.some((p, i) => i > 0 && p <= pcts[i - 1])) {
    out.push("Error-rate bands: list them from lowest to highest, each different.");
  }
  if (h.nr_topics.some((t) => !t.trim())) out.push("Every narrative report topic needs a name.");
  if (nums(h.topic_points)) out.push("Give points for each number of topics covered.");
  const codes = h.classes.map((c) => c.code.trim().toUpperCase());
  if (codes.some((c) => !c) || new Set(codes).size !== codes.length) out.push("Each province class needs a different code.");
  if (nums(h.classes.map((c) => c.multiplier))) out.push("Each province class needs a multiplier.");
  if (PSO_OFFICES.some((o) => !codes.includes((h.province_class[o] ?? "").toUpperCase()))) {
    out.push("Choose a class for each province.");
  }
  if (Number.isNaN(s.general.decimals)) out.push("Set the number of decimal places.");
  const cw = { ...DEFAULT_CATEGORY_WEIGHTS, ...(s.general.category_weights ?? {}) };
  const cwVals = FA_CATEGORIES.map((c) => cw[c] ?? 0);
  if (nums(cwVals) || Math.abs(cwVals.reduce((a, b) => a + b, 0) - 100) > 0.001) {
    out.push("The category weights must add up to 100.");
  }
  if (s.general.extension_cap != null && Number.isNaN(s.general.extension_cap)) out.push("Set the extension cap points.");
  return out;
}

export default function RatingSettingsClient({
  info,
  userRole,
  generalExtra,
  householdExtra,
  establishmentExtra,
  initialTab,
}: {
  info: RatingSettingsInfo;
  /** From ?tab= in the address. */
  initialTab?: string;
  userRole: PortalRole | null;
  /** Sections with their own Save buttons, shown under the General and Household tabs. */
  generalExtra?: ReactNode;
  householdExtra?: ReactNode;
  /** Establishment PAPs and weights (its own Save button). */
  establishmentExtra?: ReactNode;
}) {
  const [tab, setTab] = useState<TabId>(TABS.some((x) => x.id === initialTab) ? (initialTab as TabId) : "general");
  const [settings, setSettings] = useState<RatingSettings>(info.settings);
  const [saved, setSaved] = useState(info.saved);
  // The permissions as last saved: RSSO may turn a switch off, but only SuperAdmin
  // can give RSSO a permission it doesn't have.
  const [savedPerms, setSavedPerms] = useState(info.settings.permissions);
  const [newHoliday, setNewHoliday] = useState({ date: "", name: "" });
  // What was last loaded or saved, to tell whether there are unsaved changes.
  const [savedJson, setSavedJson] = useState(() => JSON.stringify(info.settings));
  const dirty = JSON.stringify(settings) !== savedJson;
  const status = useSaveStatus();
  const locked = info.locked;
  const disabled = locked || status.busy;
  const isSuperAdmin = userRole === "SuperAdmin";

  const g = settings.general;
  const h = settings.household;
  const setGeneral = (patch: Partial<RatingSettings["general"]>) =>
    setSettings((s) => ({ ...s, general: { ...s.general, ...patch } }));
  const setHousehold = (patch: Partial<RatingSettings["household"]>) =>
    setSettings((s) => ({ ...s, household: { ...s.household, ...patch } }));
  const setCrops = (crops: CropsSettings) =>
    setSettings((s) => ({ ...s, establishment: { ...s.establishment, crops } }));
  const setMonthly = (monthly: MonthlyPoints) =>
    setSettings((s) => ({ ...s, establishment: { ...s.establishment, monthly } }));
  const setMulti = (multi: MultiSettings) =>
    setSettings((s) => ({ ...s, establishment: { ...s.establishment, multi } }));

  const weightTotal = h.weights.tnr + h.weights.qlnr + h.weights.tdf + h.weights.qldf;
  const categoryWeights = { ...DEFAULT_CATEGORY_WEIGHTS, ...(g.category_weights ?? {}) };
  const categoryTotal = FA_CATEGORIES.reduce((sum, c) => sum + (categoryWeights[c] ?? 0), 0);
  const found = problems(settings);

  async function save() {
    if (found.length) return status.fail(found[0]);
    const res = await status.run(() => saveRatingSettings(info.year, settings), "Could not save the settings.");
    if (res?.data) {
      setSettings(res.data.settings);
      setSavedJson(JSON.stringify(res.data.settings));
      setSavedPerms(res.data.settings.permissions);
      setSaved(true);
    }
  }

  function setTopics(topics: string[]) {
    // topic_points has one entry per number covered, from none to all. "All" keeps its
    // points when topics are added or removed; new in-between counts copy the one below.
    const old = h.topic_points;
    const allPoints = old[old.length - 1] ?? 5;
    const points = Array.from({ length: topics.length + 1 }, (_, i) => {
      if (i === topics.length) return allPoints;
      if (i < old.length - 1) return old[i];
      return old[Math.max(0, old.length - 2)] ?? 0;
    });
    setHousehold({ nr_topics: topics, topic_points: points });
  }

  return (
    <div className="space-y-5">
      {locked && (
        <div role="status" className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs text-amber-800">
          <Lock size={14} className="mt-0.5 shrink-0" />
          <span>
            {info.year} is locked
            {info.locked_by_name ? ` by ${info.locked_by_name}` : ""}
            {info.locked_at ? ` on ${fmtDateTime(info.locked_at)}` : ""}, so these settings
            can&apos;t change. RSSO or SuperAdmin can unlock it on PAP Monitoring.
          </span>
        </div>
      )}
      {!saved && !locked && (
        <div role="note" className="rounded-lg border border-border bg-surface px-3 py-2.5 text-xs text-ink-400">
          {info.year} has no saved settings yet. These are carried over from an earlier year, or are the defaults from
          the 2026 PSA Awards manual. Save to keep them for {info.year}.
        </div>
      )}

      <TabBar tab={tab} onChange={setTab} />

      <div className={tab === "general" ? "space-y-5" : "hidden"}>
      <Section title="General" lead="Applies to every category in this year.">
        <Field
          label="Holidays"
          hint="For deadlines counted in working days, such as a CBMS narrative report due 15 working days after the date of conduct (coming with the CBMS rules). Household surveys have set deadlines and count days late in calendar days."
        >
          <div className="space-y-1.5">
            {g.holidays.length === 0 && <p className="text-xs text-ink-400">No holidays added yet.</p>}
            {g.holidays.map((hd, i) => (
              <div key={hd.date} className="flex items-center gap-2 text-sm">
                <span className="font-mono w-28">{hd.date}</span>
                <span className="flex-1 text-ink-700">{hd.name || "—"}</span>
                <button
                  type="button"
                  aria-label={`Remove holiday ${hd.date}`}
                  disabled={disabled}
                  onClick={() => setGeneral({ holidays: g.holidays.filter((_, j) => j !== i) })}
                  className="p-1 text-ink-400 hover:text-red-500 cursor-pointer disabled:opacity-40"
                >
                  <Trash2 size={13} />
                </button>
              </div>
            ))}
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <DateInput
                aria-label="Holiday date"
                className={inputCls}
                value={newHoliday.date}
                disabled={disabled}
                onChange={(e) => setNewHoliday((n) => ({ ...n, date: e.target.value }))}
              />
              <input
                type="text"
                aria-label="Holiday name"
                placeholder="Name (optional)"
                maxLength={100}
                className={`${inputCls} flex-1 min-w-[180px]`}
                value={newHoliday.name}
                disabled={disabled}
                onChange={(e) => setNewHoliday((n) => ({ ...n, name: e.target.value }))}
              />
              <button
                type="button"
                className={smallBtn}
                disabled={disabled || !newHoliday.date || g.holidays.some((x) => x.date === newHoliday.date)}
                onClick={() => {
                  setGeneral({
                    holidays: [...g.holidays, { date: newHoliday.date, name: newHoliday.name.trim() }].sort((a, b) =>
                      a.date.localeCompare(b.date)
                    ),
                  });
                  setNewHoliday({ date: "", name: "" });
                }}
              >
                <Plus size={12} /> Add holiday
              </button>
            </div>
          </div>
        </Field>

        <div className="flex flex-wrap gap-8">
          <Field label="Decimal places shown">
            <Num label="Decimal places" value={g.decimals} min={0} max={4} disabled={disabled} onChange={(v) => setGeneral({ decimals: v })} />
          </Field>
          <Field label="Cap ratings at 100%">
            <label className="inline-flex items-center gap-2 text-sm cursor-pointer">
              <input type="checkbox" checked={g.cap_100} disabled={disabled} onChange={(e) => setGeneral({ cap_100: e.target.checked })} />
              No rating above 100%, as the manual says
            </label>
          </Field>
          <Field label="Province class weight (PCW)">
            <label className="inline-flex items-center gap-2 text-sm cursor-pointer">
              <input
                type="checkbox"
                checked={!!g.apply_pcw}
                disabled={disabled}
                onChange={(e) => setGeneral({ apply_pcw: e.target.checked })}
              />
              Multiply provincial ratings by the class weight below (PSA awards style)
            </label>
          </Field>
        </div>

        <Field
          label="Overall Field Awards rating: category weights (%)"
          hint={`Each province's overall rating = the weighted average of its category ratings. Categories without a rating yet are left out. Total: ${Number.isNaN(categoryTotal) ? "—" : categoryTotal} (must be 100)`}
        >
          <div className="flex flex-wrap gap-4 text-sm">
            {FA_CATEGORIES.map((c) => (
              <label key={c} className="inline-flex items-center gap-2">
                <span className="text-ink-700">{c}</span>
                <Num
                  label={`${c} weight`}
                  value={g.category_weights?.[c] ?? 0}
                  min={0}
                  max={100}
                  disabled={disabled}
                  onChange={(v) => setGeneral({ category_weights: { ...categoryWeights, [c]: v } })}
                />
              </label>
            ))}
          </div>
        </Field>

        <div className="grid gap-6 lg:grid-cols-2">
          <Field label="Mid-year review covers" hint="Monthly and quarterly rounds up to the end of this month, and one-time deliverables due by then. Year-end covers the whole year.">
            <select
              className={inputCls}
              value={g.midyear_end_month ?? 6}
              disabled={disabled}
              onChange={(e) => setGeneral({ midyear_end_month: Number(e.target.value) })}
            >
              {MONTH_NAMES.slice(0, 11).map((m, i) => (
                <option key={m} value={i + 1}>
                  January to {m}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Rounds still waiting for a score at review time">
            <select
              className={inputCls}
              value={g.unfinished_rounds ?? "leave_out"}
              disabled={disabled}
              onChange={(e) => setGeneral({ unfinished_rounds: e.target.value as "leave_out" | "zero" })}
            >
              <option value="leave_out">Leave them out of the average</option>
              <option value="zero">Count the missing parts as 0</option>
            </select>
          </Field>
        </div>

        <Field
          label="Submissions under an approved extension"
          hint="Applies when a deliverable is submitted after its original due date but by the extension."
        >
          <div className="flex flex-wrap items-center gap-3 text-sm">
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={g.extension_cap != null}
                disabled={disabled}
                onChange={(e) => setGeneral({ extension_cap: e.target.checked ? 4 : null })}
              />
              Cap their timeliness points at
            </label>
            <Num
              label="Extension cap points"
              value={g.extension_cap ?? 4}
              min={0}
              max={5}
              step={0.5}
              disabled={disabled || g.extension_cap == null}
              onChange={(v) => setGeneral({ extension_cap: v })}
            />
            <span className="text-ink-400">points (off: full points)</span>
          </div>
        </Field>

        <Field
          label="Province classes"
          hint="Used only when the PCW switch above is on: provincial ratings are then multiplied by the province's class weight."
        >
          <div className="space-y-1.5">
            {h.classes.map((c, i) => (
              <div key={i} className="flex flex-wrap items-center gap-2 text-sm">
                <input
                  type="text"
                  aria-label={`Class ${i + 1} code`}
                  maxLength={4}
                  className={`${inputCls} w-16 font-mono uppercase`}
                  value={c.code}
                  disabled={disabled}
                  onChange={(e) => setHousehold({ classes: h.classes.map((x, j) => (j === i ? { ...x, code: e.target.value.toUpperCase() } : x)) })}
                />
                <input
                  type="text"
                  aria-label={`Class ${i + 1} name`}
                  maxLength={40}
                  className={`${inputCls} w-40`}
                  value={c.name}
                  disabled={disabled}
                  onChange={(e) => setHousehold({ classes: h.classes.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)) })}
                />
                <span className="text-ink-400">×</span>
                <Num
                  label={`Class ${i + 1} multiplier`}
                  value={c.multiplier}
                  min={0.5}
                  max={2}
                  step={0.01}
                  disabled={disabled}
                  onChange={(v) => setHousehold({ classes: h.classes.map((x, j) => (j === i ? { ...x, multiplier: v } : x)) })}
                />
                {h.classes.length > 1 && (
                  <button
                    type="button"
                    aria-label={`Remove class ${c.code}`}
                    disabled={disabled}
                    onClick={() => setHousehold({ classes: h.classes.filter((_, j) => j !== i) })}
                    className="p-1 text-ink-400 hover:text-red-500 cursor-pointer disabled:opacity-40"
                  >
                    <Trash2 size={13} />
                  </button>
                )}
              </div>
            ))}
            <button
              type="button"
              className={smallBtn}
              disabled={disabled || h.classes.length >= 10}
              onClick={() => setHousehold({ classes: [...h.classes, { code: "", name: "", multiplier: 1 }] })}
            >
              <Plus size={12} /> Add class
            </button>
          </div>
          <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {PSO_OFFICES.map((office) => (
              <label key={office} className="flex items-center justify-between gap-2 text-sm rounded-md border border-border/60 px-3 py-1.5">
                <span className="text-ink-700">{office}</span>
                <select
                  className={inputCls}
                  value={h.province_class[office] ?? ""}
                  disabled={disabled}
                  onChange={(e) => setHousehold({ province_class: { ...h.province_class, [office]: e.target.value } })}
                >
                  <option value="">—</option>
                  {h.classes.map((c, i) => (
                    <option key={i} value={c.code}>
                      {c.code} ×{c.multiplier}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </div>
        </Field>

      </Section>

      <Section
        title="Who edits what"
        lead="SuperAdmin can always edit everything. A head of office (Chief Statistical Specialist or Officer-in-Charge) edits their own province where their column is on, even if PSO is off. RSSO can turn switches off; only SuperAdmin can give RSSO a permission it doesn't have."
      >
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left font-mono text-[10px] uppercase tracking-wider text-ink-400 border-b border-border">
                <th className="py-2 pr-3 font-medium">Input</th>
                <th className="py-2 px-3 font-medium text-center">PSO (own province)</th>
                <th className="py-2 px-3 font-medium text-center" title="Chief Statistical Specialist or Officer-in-Charge of a PSO office, for their own province">
                  Head of office
                </th>
                <th className="py-2 px-3 font-medium text-center">RSSO</th>
                <th className="py-2 pl-3 font-medium text-center">SuperAdmin</th>
              </tr>
            </thead>
            <tbody>
              {PERMISSION_ROWS.map(({ key, label }) => {
                const perm = settings.permissions[key];
                const rssoNeedsSuper = !isSuperAdmin && !savedPerms[key]?.rsso;
                return (
                  <tr key={key} className="border-b border-border/50 last:border-0">
                    <td className="py-2 pr-3 text-ink-700">{label}</td>
                    <td className="py-2 px-3 text-center">
                      <input
                        type="checkbox"
                        aria-label={`PSO may edit: ${label}`}
                        checked={perm.pso}
                        disabled={disabled}
                        onChange={(e) =>
                          setSettings((s) => ({
                            ...s,
                            permissions: { ...s.permissions, [key]: { ...s.permissions[key], pso: e.target.checked } },
                          }))
                        }
                      />
                    </td>
                    <td className="py-2 px-3 text-center">
                      <input
                        type="checkbox"
                        aria-label={`Head of office may edit: ${label}`}
                        checked={perm.pso || !!perm.head}
                        disabled={disabled || perm.pso}
                        title={perm.pso ? "On for all PSO accounts, heads included" : undefined}
                        onChange={(e) =>
                          setSettings((s) => ({
                            ...s,
                            permissions: { ...s.permissions, [key]: { ...s.permissions[key], head: e.target.checked } },
                          }))
                        }
                      />
                    </td>
                    <td className="py-2 px-3 text-center">
                      <input
                        type="checkbox"
                        aria-label={`RSSO may edit: ${label}`}
                        title={rssoNeedsSuper ? "Only SuperAdmin can give RSSO this permission" : undefined}
                        checked={perm.rsso}
                        disabled={disabled || (rssoNeedsSuper && !perm.rsso)}
                        onChange={(e) =>
                          setSettings((s) => ({
                            ...s,
                            permissions: { ...s.permissions, [key]: { ...s.permissions[key], rsso: e.target.checked } },
                          }))
                        }
                      />
                    </td>
                    <td className="py-2 pl-3 text-center text-emerald-600">
                      <Check size={14} className="inline" aria-label="Always" />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Section>
      {generalExtra}
      </div>

      <div className={tab === "household" ? "space-y-5" : "hidden"}>

      <Section
        title="Field Awards: Household"
        lead="Each round scores a Narrative Report (NR) and Data Files (DF). Points run from 0 to 5."
      >
        <Field label="Component weights (%)" hint={`Total: ${Number.isNaN(weightTotal) ? "—" : weightTotal} (must be 100)`}>
          <div className="flex flex-wrap gap-4 text-sm">
            {(
              [
                ["tnr", "NR timeliness"],
                ["qlnr", "NR quality"],
                ["tdf", "DF timeliness"],
                ["qldf", "DF quality"],
              ] as const
            ).map(([k, label]) => (
              <label key={k} className="inline-flex items-center gap-2">
                <span className="text-ink-700">{label}</span>
                <Num
                  label={`${label} weight`}
                  value={h.weights[k]}
                  min={0}
                  max={100}
                  disabled={disabled}
                  onChange={(v) => setHousehold({ weights: { ...h.weights, [k]: v } })}
                />
              </label>
            ))}
          </div>
        </Field>

        <div className="grid gap-6 lg:grid-cols-2">
          <Field label="NR timeliness: days late → points">
            <TimelinessEditor what="NR timeliness" scale={h.nr_timeliness} disabled={disabled} onChange={(sc) => setHousehold({ nr_timeliness: sc })} />
          </Field>
          <Field label="DF timeliness: days late → points">
            <TimelinessEditor what="DF timeliness" scale={h.df_timeliness} disabled={disabled} onChange={(sc) => setHousehold({ df_timeliness: sc })} />
          </Field>
        </div>

        <Field label="NR required topics">
          <div className="space-y-1.5">
            {h.nr_topics.map((t, i) => (
              <div key={i} className="flex items-center gap-2">
                <span className="text-xs font-mono text-ink-400 w-4">{i + 1}.</span>
                <input
                  type="text"
                  aria-label={`Topic ${i + 1}`}
                  maxLength={200}
                  className={`${inputCls} flex-1`}
                  value={t}
                  disabled={disabled}
                  onChange={(e) => setTopics(h.nr_topics.map((x, j) => (j === i ? e.target.value : x)))}
                />
                {h.nr_topics.length > 1 && (
                  <button
                    type="button"
                    aria-label={`Remove topic ${i + 1}`}
                    disabled={disabled}
                    onClick={() => setTopics(h.nr_topics.filter((_, j) => j !== i))}
                    className="p-1 text-ink-400 hover:text-red-500 cursor-pointer disabled:opacity-40"
                  >
                    <Trash2 size={13} />
                  </button>
                )}
              </div>
            ))}
            <button type="button" className={smallBtn} disabled={disabled || h.nr_topics.length >= 10} onClick={() => setTopics([...h.nr_topics, ""])}>
              <Plus size={12} /> Add topic
            </button>
          </div>
        </Field>

        <Field label="NR quality: topics covered → points" hint="Every submitted report starts with all topics covered; RSSO unticks the missing ones. Check the points again after adding or removing a topic.">
          <div className="flex flex-wrap gap-4 text-sm">
            {h.topic_points
              .map((p, i) => ({ p, i }))
              .reverse()
              .map(({ p, i }) => (
                <label key={i} className="inline-flex items-center gap-2">
                  <span className="text-ink-700">{i === h.nr_topics.length ? `All ${i}` : i === 0 ? "None" : `${i}`}</span>
                  <Num
                    label={`Points for ${i} topics`}
                    value={p}
                    min={0}
                    max={5}
                    step={0.5}
                    disabled={disabled}
                    onChange={(v) => setHousehold({ topic_points: h.topic_points.map((x, j) => (j === i ? v : x)) })}
                  />
                </label>
              ))}
          </div>
        </Field>

        <Field
          label="DF errors are entered as"
          hint="Applies to every Household Data Files deliverable this year."
        >
          <select
            className={inputCls}
            value={h.error_entry}
            disabled={disabled}
            onChange={(e) => setHousehold({ error_entry: e.target.value as "percent" | "count" })}
          >
            <option value="percent">A percentage: % of samples with errors</option>
            <option value="count">A count: number of samples with errors (the portal divides by the workload)</option>
          </select>
        </Field>

        <Field label="DF quality: households with errors → points" hint="Upper limits are inclusive: 5.0% falls in the 'up to 5%' band.">
          <div className="space-y-1.5">
            {h.error_bands.map((b, i) => (
              <div key={i} className="flex flex-wrap items-center gap-2 text-sm">
                <span className="text-ink-400 w-24">{i === 0 ? "No errors, or up to" : "Up to"}</span>
                <Num
                  label={`Error band ${i + 1} percent`}
                  value={b.max_pct}
                  min={0}
                  max={100}
                  step={0.5}
                  disabled={disabled}
                  onChange={(v) => setHousehold({ error_bands: h.error_bands.map((x, j) => (j === i ? { ...x, max_pct: v } : x)) })}
                />
                <span className="text-ink-400">% →</span>
                <Num
                  label={`Error band ${i + 1} points`}
                  value={b.points}
                  min={0}
                  max={5}
                  step={0.5}
                  disabled={disabled}
                  onChange={(v) => setHousehold({ error_bands: h.error_bands.map((x, j) => (j === i ? { ...x, points: v } : x)) })}
                />
                <span className="text-ink-400">points</span>
                {h.error_bands.length > 1 && (
                  <button
                    type="button"
                    aria-label={`Remove error band ${i + 1}`}
                    disabled={disabled}
                    onClick={() => setHousehold({ error_bands: h.error_bands.filter((_, j) => j !== i) })}
                    className="p-1 text-ink-400 hover:text-red-500 cursor-pointer disabled:opacity-40"
                  >
                    <Trash2 size={13} />
                  </button>
                )}
              </div>
            ))}
            <button
              type="button"
              className={smallBtn}
              disabled={disabled || h.error_bands.length >= 10}
              onClick={() => {
                const last = h.error_bands[h.error_bands.length - 1];
                setHousehold({ error_bands: [...h.error_bands, { max_pct: (last?.max_pct ?? 0) + 5, points: 0 }] });
              }}
            >
              <Plus size={12} /> Add band
            </button>
            <div className="flex flex-wrap items-center gap-2 text-sm pt-1">
              <span className="text-ink-400 w-24">Above that</span>
              <Num label="Points above every band" value={h.above_points} min={0} max={5} step={0.5} disabled={disabled} onChange={(v) => setHousehold({ above_points: v })} />
              <span className="text-ink-400">points</span>
            </div>
          </div>
        </Field>

        <Field label="A round missing its NR or DF">
          <select
            className={inputCls}
            value={h.missing_output}
            disabled={disabled}
            onChange={(e) => setHousehold({ missing_output: e.target.value as "strict" | "reweight" })}
          >
            <option value="strict">Strict: the missing output scores 0 for its components</option>
            <option value="reweight">Leave it out and spread its weight over the rest</option>
          </select>
        </Field>
      </Section>
      {householdExtra}
      </div>

      {/* Establishment: which PAPs count, and their weights. Scoring rules come family by family. */}
      <div className={tab === "establishment" ? "space-y-5" : "hidden"}>
        {establishmentExtra}
        {settings.establishment?.crops && (
          <Section title="Crops rubric" lead="Saved with the button at the bottom right, like the other settings on this page.">
            <CropsEditor crops={settings.establishment.crops} onChange={setCrops} disabled={disabled} />
          </Section>
        )}
        {settings.establishment?.monthly && (
          <Section title="MISSI and PPS (monthly questionnaires)" lead="Saved with the button at the bottom right, like the other settings on this page.">
            <MonthlyEditor monthly={settings.establishment.monthly} onChange={setMonthly} disabled={disabled} />
          </Section>
        )}
        {settings.establishment?.multi && (
          <Section title="LPS:E and LaPAD (outputs per quarter)" lead="Saved with the button at the bottom right, like the other settings on this page.">
            <div className="space-y-6">
              <CropsEditor
                name="LPS:E / LaPAD"
                crops={settings.establishment.multi}
                onChange={(c) => setMulti({ ...settings.establishment.multi, ...c })}
                disabled={disabled}
                intro={(total) =>
                  `For deliverables tagged with an LPS:E or LaPAD output (e.g. LPS:E · EDRW). Each output scores (Timeliness + Quantity + Quality) ÷ ${total} × 100. A quarter's outputs make one round: the output scores weighted by the output weights below, re-scaled over the outputs the round has. A PAP's score is the average of its rounds.`
                }
              />
              <OutputWeightsEditor multi={settings.establishment.multi} onChange={setMulti} disabled={disabled} />
            </div>
          </Section>
        )}
        <div className="rounded-xl border border-dashed border-border bg-surface px-5 py-6 text-center text-sm text-ink-400">
          More scoring families come one at a time: ASPBI/STEP next, then the administrative data, QSPBI, CFS and price
          surveys.
        </div>
      </div>

      {OTHER_TABS.map((t) =>
        tab === t.id ? (
          <div key={t.id} className="rounded-xl border border-dashed border-border bg-surface px-5 py-10 text-center text-sm text-ink-400">
            {t.note}
          </div>
        ) : null
      )}


      {!locked && (
        <div className="fixed bottom-4 right-4 z-40 flex items-center gap-3 rounded-xl border border-border bg-surface px-4 py-2.5 shadow-lg">
          {status.error && (
            <span className="flex items-center gap-1.5 text-xs text-red-600 max-w-xs">
              <AlertCircle size={13} className="shrink-0" /> {status.error}
            </span>
          )}
          {!status.error && !status.busy && (
            dirty ? (
              <span className="text-xs text-amber-700">Unsaved changes</span>
            ) : status.saved ? (
              <span className="flex items-center gap-1.5 text-xs text-emerald-700">
                <Check size={13} /> Saved
              </span>
            ) : null
          )}
          <button
            type="button"
            onClick={save}
            disabled={status.busy || (saved && !dirty)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md bg-accent text-white text-sm font-medium hover:bg-accent-600 transition-colors cursor-pointer disabled:opacity-60"
          >
            <Save size={14} /> {status.busy ? "Saving…" : `Save ${info.year} settings`}
          </button>
        </div>
      )}
    </div>
  );
}
