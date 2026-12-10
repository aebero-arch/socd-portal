"use client";

import { useState, useTransition, useCallback, Fragment } from "react";
import { DELIVERABLE_LABEL, deliverableState, todayInManila } from "@/lib/deliverable";
import {
  Filter,
  RefreshCw, Edit2, CalendarDays, Calculator, Construction, Lock,
} from "lucide-react";
import type { Pap, PapActivity, PapFaScores, PapSubmission, PapWorkload, PortalRole, RatingSettings } from "@/lib/types";
import { dueFor, fmtDateRange, mayEdit, parseTopics, periodOf, provinceOf, workloadFor } from "@/lib/types";
import { upsertSubmission, getActivities, getSubmissions } from "@/lib/monitoring-actions";
import ResponseRateCalculator from "./response-rate-calculator";
import WorkloadPanel, { workloadRate } from "./workload-panel";
import { FaBreakdownDialog, FaPointsCell } from "./fa-score";
import ChangeHistoryButton from "./change-history";
import { Dialog, DialogActions, FormError } from "@/components/dialog";
import { RatingTypeBadges } from "@/components/rating-type";
import { useSaveStatus } from "@/lib/form-status";

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];
const QUARTERS = ["Q1", "Q2", "Q3", "Q4"];

interface SubGroup {
  key: string;
  title: string;
  periodDisplay: string;
  activities: PapActivity[];
}

interface CategoryGroup {
  key: string;
  title: string;
  colorClass: string;
  badgeClass: string;
  subGroups: SubGroup[];
}

function getActivityMonth(act: PapActivity): string {
  if (act.month && act.month.trim()) {
    const match = MONTHS.find((m) => m.toLowerCase() === act.month!.trim().toLowerCase());
    if (match) return match;
    return act.month.trim();
  }
  if (act.deadline && act.deadline.includes("-")) {
    const parts = act.deadline.split("-");
    const mNum = parseInt(parts[1], 10);
    if (mNum >= 1 && mNum <= 12) {
      return MONTHS[mNum - 1];
    }
  }
  return "General / Unassigned";
}

function getActivityQuarter(act: PapActivity): string {
  if (act.quarter && act.quarter.trim()) {
    const q = act.quarter.trim().toUpperCase();
    if (q.includes("1") || q === "Q1") return "Q1";
    if (q.includes("2") || q === "Q2") return "Q2";
    if (q.includes("3") || q === "Q3") return "Q3";
    if (q.includes("4") || q === "Q4") return "Q4";
    return act.quarter.trim();
  }
  if (act.deadline && act.deadline.includes("-")) {
    const parts = act.deadline.split("-");
    const mNum = parseInt(parts[1], 10);
    if (mNum >= 1 && mNum <= 3) return "Q1";
    if (mNum >= 4 && mNum <= 6) return "Q2";
    if (mNum >= 7 && mNum <= 9) return "Q3";
    if (mNum >= 10 && mNum <= 12) return "Q4";
  }
  return "Q1";
}

function groupActivitiesHierarchical(acts: PapActivity[]): CategoryGroup[] {
  const monthlyActs = acts.filter((a) => (a.activity_type || "").toLowerCase() === "monthly");
  const quarterlyActs = acts.filter((a) => (a.activity_type || "").toLowerCase() === "quarterly");
  const oneTimeActs = acts.filter((a) => (a.activity_type || "").toLowerCase() === "one-time");

  const categories: CategoryGroup[] = [];

  // 1. Monthly
  if (monthlyActs.length > 0) {
    const subGroups: SubGroup[] = [];
    const orderedMonths = [
      ...MONTHS.filter((m) => monthlyActs.some((a) => getActivityMonth(a) === m)),
      ...Array.from(new Set(monthlyActs.map((a) => getActivityMonth(a)).filter((m) => !MONTHS.includes(m)))),
    ];

    for (const m of orderedMonths) {
      const items = monthlyActs.filter((a) => getActivityMonth(a) === m);
      if (items.length > 0) {
        subGroups.push({
          key: `month-${m}`,
          title: m,
          periodDisplay: m,
          activities: items,
        });
      }
    }

    categories.push({
      key: "monthly",
      title: "Monthly",
      colorClass: "bg-blue-50/80 border-blue-200 text-blue-950",
      badgeClass: "bg-blue-100 text-blue-800 border-blue-200/80",
      subGroups,
    });
  }

  // 2. Quarterly
  if (quarterlyActs.length > 0) {
    const subGroups: SubGroup[] = [];
    const qLabels: Record<string, string> = {
      Q1: "First Quarter (Q1)",
      Q2: "Second Quarter (Q2)",
      Q3: "Third Quarter (Q3)",
      Q4: "Fourth Quarter (Q4)",
    };
    const orderedQuarters = [
      ...["Q1", "Q2", "Q3", "Q4"].filter((q) => quarterlyActs.some((a) => getActivityQuarter(a) === q)),
      ...Array.from(new Set(quarterlyActs.map((a) => getActivityQuarter(a)).filter((q) => !["Q1", "Q2", "Q3", "Q4"].includes(q)))),
    ];

    for (const q of orderedQuarters) {
      const items = quarterlyActs.filter((a) => getActivityQuarter(a) === q);
      if (items.length > 0) {
        subGroups.push({
          key: `quarter-${q}`,
          title: qLabels[q] || q,
          periodDisplay: q,
          activities: items,
        });
      }
    }

    categories.push({
      key: "quarterly",
      title: "Quarterly",
      colorClass: "bg-purple-50/80 border-purple-200 text-purple-950",
      badgeClass: "bg-purple-100 text-purple-800 border-purple-200/80",
      subGroups,
    });
  }

  // 3. One-Time
  if (oneTimeActs.length > 0) {
    categories.push({
      key: "one-time",
      title: "One-Time",
      colorClass: "bg-amber-50/80 border-amber-200 text-amber-950",
      badgeClass: "bg-amber-100 text-amber-800 border-amber-200/80",
      subGroups: [
        {
          key: "one-time-all",
          title: "One-Time Deliverables",
          periodDisplay: "",
          activities: oneTimeActs,
        },
      ],
    });
  }

  return categories;
}

/** A rating cell while the criteria are being set up: "—" if the activity is rated for this type, else N/A. */
function PendingRating({ applies, label, monitoringOnly }: { applies: boolean; label: string; monitoringOnly?: boolean }) {
  // Monitoring-only activities are never rated, by choice: their cells stay blank.
  if (monitoringOnly) return null;
  if (!applies) {
    return <span className="text-[10px] text-ink-400/30 font-mono" title={`Not rated for ${label}`}>N/A</span>;
  }
  return (
    <span className="text-xs text-ink-400/60 italic" title={`${label} rating: under construction`}>
      —
    </span>
  );
}

// ── Edit Submission Modal ───────────────────────────────────────────────────
interface EditModalProps {
  activity: PapActivity;
  submission: PapSubmission | undefined;
  office: string;
  userRole: PortalRole | null;
  /** From the year's permissions grid. */
  canEditActualDates: boolean;
  /** The PAP tracks workload: the response rate comes from the workload section. */
  workloadOn: boolean;
  workloadRate: number | null;
  /** Workload (total samples) for this period, from the workload section: error counts are divided by it. */
  totalSamples: number | null;
  sampleLabel: string;
  /** The year's rating settings (topics, how errors are entered) and permissions. */
  settings: RatingSettings | null;
  isHead: boolean;
  onClose: () => void;
  onSave: (patch: Parameters<typeof upsertSubmission>[2]) => Promise<void>;
}

function SubmissionEditModal({ activity, submission, office, userRole, canEditActualDates, workloadOn, workloadRate: rateFromWorkload, totalSamples, sampleLabel, settings, isHead, onClose, onSave }: EditModalProps) {
  const isRSSO = userRole === "RSSO" || userRole === "SuperAdmin";
  const isPSO  = userRole === "PSO";

  const [actualStart, setActualStart]           = useState(submission?.actual_start ?? submission?.actual_submission ?? "");
  const [actualSubmission, setActualSubmission] = useState(submission?.actual_submission ?? "");
  const [psoRemarks, setPsoRemarks]             = useState(submission?.pso_remarks ?? "");
  const [rssoRemarks, setRssoRemarks]           = useState(submission?.rsso_remarks ?? "");
  const [responseRate, setResponseRate]         = useState(
    submission?.response_rate != null ? String(submission.response_rate) : ""
  );
  const { busy: saving, error, run, fail } = useSaveStatus();
  const [showCalculator, setShowCalculator] = useState(false);

  // Field Awards score inputs (Household NR / DF, and extensions for any Field Awards deliverable).
  const household = activity.rate_field_awards && activity.fa_category === "Household";
  const isNR = household && activity.fa_output === "NR";
  const isDF = household && activity.fa_output === "DF";
  const topicNames = settings?.household.nr_topics ?? [];
  const errorByCount = settings?.household.error_entry === "count";
  const canTopics = mayEdit(userRole, settings, "nr_topics", isHead);
  const canErrors = mayEdit(userRole, settings, "error_rate", isHead);
  const canExtension = mayEdit(userRole, settings, "extension", isHead);
  // Establishment crops rubric: documents submitted and standards met (RSSO by default).
  const isCrops = activity.rate_field_awards && activity.fa_category === "Establishment" && activity.fa_output === "CROPS";
  const standardNames = settings?.establishment?.crops.standards ?? [];
  const canQuantity = mayEdit(userRole, settings, "est_quantity", isHead);
  const canStandards = mayEdit(userRole, settings, "est_standards", isHead);
  const initialQuantity = submission?.est_quantity ?? null;
  const [quantity, setQuantity] = useState<"all" | "half" | "less" | null>(initialQuantity);
  const initialStandards = parseTopics(submission?.est_standards);
  const [standardsMet, setStandardsMet] = useState<number[] | null>(initialStandards);
  const initialTopics = parseTopics(submission?.nr_topics);
  const [topics, setTopics] = useState<number[] | null>(initialTopics);
  const initialPct = submission?.df_error_pct != null ? String(Number(submission.df_error_pct)) : "";
  const initialCount = submission?.df_error_count != null ? String(submission.df_error_count) : "";
  const [errorPct, setErrorPct] = useState(initialPct);
  const [errorCount, setErrorCount] = useState(initialCount);
  const initialExt = submission?.extension_date ? String(submission.extension_date).slice(0, 10) : "";
  const [extension, setExtension] = useState(initialExt);
  // This province's own due dates (RSSO only). Empty = the deliverable's due dates.
  const initialDueStart = submission?.due_end && submission?.due_start ? String(submission.due_start).slice(0, 10) : "";
  const initialDueEnd = submission?.due_end ? String(submission.due_end).slice(0, 10) : "";
  const [dueStart, setDueStart] = useState(initialDueStart);
  const [dueEnd, setDueEnd] = useState(initialDueEnd);
  // The due end date that applies here: the province's own (as being edited), else the deliverable's.
  const effectiveDeadline = (dueEnd || activity.deadline || "").slice(0, 10);
  // Error rate = samples with errors ÷ the period's workload (total samples).
  const countPct =
    errorCount.trim() !== "" && totalSamples ? Math.round((Number(errorCount) / totalSamples) * 1000) / 10 : null;

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    // Actual dates are a pair: both filled (they may be the same day) or both empty.
    if (!!actualStart !== !!actualSubmission) {
      return fail("Enter both the actual start and end dates, or clear both.");
    }
    if (actualStart && actualSubmission && actualStart > actualSubmission) {
      return fail("The actual start date must be on or before the actual end date.");
    }
    const patch: Parameters<typeof upsertSubmission>[2] = {};
    if (isRSSO && (dueStart !== initialDueStart || dueEnd !== initialDueEnd)) {
      if (!!dueStart !== !!dueEnd) {
        return fail("Enter both of this province's due dates, or clear both to use the deliverable's.");
      }
      if (dueStart && dueEnd && dueStart > dueEnd) {
        return fail("The province's due start date must be on or before its due end date.");
      }
      patch.due_start = dueStart;
      patch.due_end = dueEnd;
    }
    patch.actual_start = actualStart || "";
    patch.actual_submission = actualSubmission || "";
    if (isPSO || isRSSO) {
      patch.pso_remarks = psoRemarks || null;
      if (activity.response_rate_fillable && !workloadOn) {
        patch.response_rate = responseRate ? parseFloat(responseRate) : null;
      }
    }
    if (isRSSO) {
      patch.rsso_remarks    = rssoRemarks || null;
    }
    // Score inputs go only when changed, so an account without that permission can
    // still save its other fields.
    if (isNR && JSON.stringify(topics) !== JSON.stringify(initialTopics)) {
      patch.nr_topics = topics;
    }
    if (isDF && !errorByCount && errorPct.trim() !== initialPct) {
      const v = errorPct.trim() === "" ? null : Number(errorPct);
      if (v != null && (Number.isNaN(v) || v < 0 || v > 100)) return fail("The error rate must be from 0 to 100%.");
      patch.df_error_pct = v;
    }
    if (isDF && errorByCount && errorCount.trim() !== initialCount) {
      const v = errorCount.trim() === "" ? null : Number(errorCount);
      if (v != null && (!Number.isInteger(v) || v < 0)) return fail(`Enter the number of ${sampleLabel} with errors as a whole number.`);
      if (v != null && totalSamples != null && v > totalSamples) {
        return fail(`${sampleLabel} with errors (${v}) can't be more than the workload (${totalSamples}).`);
      }
      patch.df_error_count = v;
    }
    if (isCrops && quantity !== initialQuantity) {
      patch.est_quantity = quantity;
    }
    if (isCrops && JSON.stringify(standardsMet) !== JSON.stringify(initialStandards)) {
      patch.est_standards = standardsMet;
    }
    if (activity.rate_field_awards && extension !== initialExt) {
      if (extension && effectiveDeadline && extension <= effectiveDeadline) {
        return fail("An extension must be later than the due end date.");
      }
      patch.extension_date = extension;
    }
    const ok = await run(async () => {
      await onSave(patch);
      return { success: true };
    }, "Failed to save.");
    if (ok) onClose();
  }

  const inputCls  = "w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-ink focus:outline-none focus:ring-2 focus:ring-accent/20 transition-all font-body disabled:opacity-40 disabled:cursor-not-allowed";
  const labelCls  = "block font-mono text-[10px] uppercase tracking-wider text-ink-400 mb-1";

  return (
    <>
      <Dialog
        title={activity.output_deliverable}
        onClose={onClose}
        busy={saving}
        onSubmit={handleSave}
        footer={<DialogActions onCancel={onClose} busy={saving} label="Save changes" />}
      >
        {/* Due dates context: the province's own dates if RSSO set them, else the deliverable's */}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 bg-ink-50/40 border border-border rounded-md px-3 py-2 text-xs">
          <span className="font-mono text-ink-400 uppercase tracking-wider text-[10px] shrink-0">Due</span>
          <span className="font-mono text-ink font-semibold">
            {initialDueEnd ? fmtDateRange(initialDueStart || null, initialDueEnd) : fmtDateRange(activity.start_date, activity.deadline)}
          </span>
          {initialDueEnd && (
            <span className="text-[11px] text-ink-400">
              {office}&apos;s own dates · regional: {fmtDateRange(activity.start_date, activity.deadline)}
            </span>
          )}
        </div>

        {/* RSSO: this province's own due dates (e.g. provincial deadlines set at training) */}
        {isRSSO && (
          <div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className={labelCls}>{office} due start</label>
                <input type="date" value={dueStart} onChange={(e) => setDueStart(e.target.value)} className={inputCls} />
              </div>
              <div>
                <label className={labelCls}>{office} due end</label>
                <input
                  type="date"
                  value={dueEnd}
                  onChange={(e) => {
                    const end = e.target.value;
                    if (end && (!dueStart || dueStart === dueEnd || dueStart > end)) setDueStart(end);
                    setDueEnd(end);
                  }}
                  className={inputCls}
                />
              </div>
            </div>
            <p className="mt-1 text-[11px] text-ink-400">
              Only when {office}&apos;s due dates differ from the deliverable&apos;s. Leave both empty to use{" "}
              {fmtDateRange(activity.start_date, activity.deadline)}. Ratings and overdue alerts use these dates.
              {(dueStart || dueEnd) && (
                <>
                  {" "}
                  <button
                    type="button"
                    onClick={() => {
                      setDueStart("");
                      setDueEnd("");
                    }}
                    className="text-accent hover:underline cursor-pointer"
                  >
                    Clear
                  </button>
                </>
              )}
            </p>
          </div>
        )}

        {/* Actual dates: both or neither; they may be the same day. Who may change them
            follows the year's permissions grid (Rating Settings). */}
        {!canEditActualDates && (
          <p className="text-[11px] text-ink-400 -mb-1">Your account can&apos;t change the actual dates for this year.</p>
        )}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className={labelCls}>Actual start date</label>
            <input
              type="date"
              value={actualStart}
              disabled={!canEditActualDates}
              onChange={(e) => setActualStart(e.target.value)}
              className={inputCls}
            />
          </div>
          <div>
            <label className={labelCls}>Actual end date (submitted)</label>
            <input
              type="date"
              value={actualSubmission}
              disabled={!canEditActualDates}
              onChange={(e) => {
                const end = e.target.value;
                // The start follows the end while they match (a one-day submission, the
                // usual case), or when the start would fall after the new end. Any date
                // works, before or after the due dates; Save checks start ≤ end.
                if (end && (!actualStart || actualStart === actualSubmission || actualStart > end)) {
                  setActualStart(end);
                }
                setActualSubmission(end);
              }}
              className={inputCls}
            />
          </div>
        </div>

        {/* PSO Remarks — PSO + RSSO/SuperAdmin */}
        {(isPSO || isRSSO) && (
          <div>
            <label className={labelCls}>PSO Remarks</label>
            <textarea
              value={psoRemarks}
              onChange={(e) => setPsoRemarks(e.target.value)}
              rows={3}
              placeholder="Enter PSO remarks or notes..."
              className={`${inputCls} resize-none`}
            />
          </div>
        )}

        {/* Response Rate — PSO + RSSO, only if fillable */}
        {activity.response_rate_fillable && workloadOn && (
          <div>
            <label className={labelCls}>Response Rate (%)</label>
            <p className="text-sm text-ink">
              {rateFromWorkload != null ? `${rateFromWorkload}%` : "—"}
              <span className="ml-2 text-[11px] text-ink-400">from the Workload section above the table</span>
            </p>
          </div>
        )}

        {(isPSO || isRSSO) && activity.response_rate_fillable && !workloadOn && (
          <div>
            <label className={labelCls}>
              Response Rate (%)
              <span className="ml-2 text-accent normal-case tracking-normal">required for this output</span>
            </label>
            <div className="flex gap-2">
              <input
                type="number" min="0" max="100" step="0.01"
                value={responseRate}
                onChange={(e) => setResponseRate(e.target.value)}
                placeholder="e.g. 92.5"
                className={inputCls}
              />
              <button
                type="button"
                onClick={() => setShowCalculator(true)}
                className="shrink-0 inline-flex items-center gap-1.5 px-3 py-2 text-xs font-mono text-ink border border-border rounded-md hover:border-accent/50 hover:text-accent transition-colors cursor-pointer"
                title="Work out the rate from total collected and total workload"
              >
                <Calculator size={14} /> Calculate
              </button>
            </div>
          </div>
        )}

        {/* Field Awards score inputs */}
        {activity.rate_field_awards && (
          <div className="rounded-md border border-purple-200/70 bg-purple-50/30 px-3 py-3 space-y-3">
            <p className="text-[10px] font-mono uppercase tracking-wider text-purple-700">Field Awards</p>

            {isNR && (
              <div>
                <div className="flex items-center justify-between">
                  <label className={labelCls}>Topics covered in the narrative report</label>
                  {topics !== null && canTopics && (
                    <button type="button" onClick={() => setTopics(null)} className="text-[10px] text-ink-400 hover:text-accent cursor-pointer">
                      Reset to all covered
                    </button>
                  )}
                </div>
                <div className="space-y-1">
                  {topicNames.map((name, i) => (
                    <label
                      key={i}
                      className={`flex items-start gap-2 text-sm ${canTopics ? "text-ink cursor-pointer" : "text-ink-400 opacity-60 cursor-not-allowed"}`}
                    >
                      <input
                        type="checkbox"
                        className="mt-0.5"
                        checked={topics === null || topics.includes(i)}
                        disabled={!canTopics}
                        onChange={(e) => {
                          // Unticking starts from "all covered" (the default).
                          const cur = topics ?? topicNames.map((_, j) => j);
                          setTopics(e.target.checked ? [...cur, i].sort((a, b) => a - b) : cur.filter((x) => x !== i));
                        }}
                      />
                      {name}
                    </label>
                  ))}
                </div>
                <p className="mt-1 text-[11px] text-ink-400">
                  {topics === null
                    ? "All covered (default). Untick any topic the report is missing."
                    : `${topics.length} of ${topicNames.length} covered.`}
                  {!canTopics && " Your account can't change this."}
                </p>
              </div>
            )}

            {isDF && (
              <div>
                <label className={labelCls}>
                  {errorByCount ? `${sampleLabel} with errors` : `${sampleLabel} with errors (%)`}
                </label>
                {errorByCount ? (
                  <>
                    <input
                      type="number" min="0" step="1"
                      value={errorCount}
                      disabled={!canErrors}
                      onChange={(e) => setErrorCount(e.target.value)}
                      placeholder="e.g. 12"
                      className={inputCls}
                    />
                    <p className="mt-1 text-[11px] text-ink-400">
                      {totalSamples
                        ? `Out of a workload of ${totalSamples} ${sampleLabel}${countPct != null ? ` → ${countPct}% with errors` : ""}.`
                        : `Enter the workload in the Workload section to work out the rate.`}
                      {!canErrors && " Your account can't change this."}
                    </p>
                  </>
                ) : (
                  <>
                    <input
                      type="number" min="0" max="100" step="0.01"
                      value={errorPct}
                      disabled={!canErrors}
                      onChange={(e) => setErrorPct(e.target.value)}
                      placeholder="e.g. 4.5"
                      className={inputCls}
                    />
                    {!canErrors && <p className="mt-1 text-[11px] text-ink-400">Your account can&apos;t change this.</p>}
                  </>
                )}
              </div>
            )}

            {isCrops && (
              <>
                <div>
                  <label className={labelCls}>Documents submitted (quantity)</label>
                  <select
                    value={quantity ?? "all"}
                    disabled={!canQuantity}
                    onChange={(e) => {
                      const v = e.target.value as "all" | "half" | "less";
                      setQuantity(v === "all" && initialQuantity === null ? null : v);
                    }}
                    className={inputCls}
                  >
                    <option value="all">All required documents</option>
                    <option value="half">50% or more, not all</option>
                    <option value="less">Less than 50%</option>
                  </select>
                  <p className="mt-1 text-[11px] text-ink-400">
                    {quantity === null ? "All, by default once submitted. " : ""}
                    For RCSS:C, count the six documents (data files, output tables, compiling systems, narrative report,
                    spot-check forms, supervisor&apos;s reports).
                    {!canQuantity && " Your account can't change this."}
                  </p>
                </div>
                <div>
                  <div className="flex items-center justify-between">
                    <label className={labelCls}>Standards met (quality)</label>
                    {standardsMet !== null && canStandards && (
                      <button type="button" onClick={() => setStandardsMet(null)} className="text-[10px] text-ink-400 hover:text-accent cursor-pointer">
                        Reset to all met
                      </button>
                    )}
                  </div>
                  <div className="space-y-1">
                    {standardNames.map((name, i) => (
                      <label
                        key={i}
                        className={`flex items-start gap-2 text-sm ${canStandards ? "text-ink cursor-pointer" : "text-ink-400 opacity-60 cursor-not-allowed"}`}
                      >
                        <input
                          type="checkbox"
                          className="mt-0.5"
                          checked={standardsMet === null || standardsMet.includes(i)}
                          disabled={!canStandards}
                          onChange={(e) => {
                            // Unticking starts from "all met" (the default).
                            const cur = standardsMet ?? standardNames.map((_, j) => j);
                            setStandardsMet(e.target.checked ? [...cur, i].sort((a, b) => a - b) : cur.filter((x) => x !== i));
                          }}
                        />
                        {name}
                      </label>
                    ))}
                  </div>
                  <p className="mt-1 text-[11px] text-ink-400">
                    {standardsMet === null
                      ? "All met (default). Untick any standard the output tables fail."
                      : `${standardsMet.length} of ${standardNames.length} met.`}
                    {!canStandards && " Your account can't change this."}
                  </p>
                </div>
              </>
            )}

            <div>
              <label className={labelCls}>Approved extension (new due date)</label>
              <input
                type="date"
                value={extension}
                min={effectiveDeadline || undefined}
                disabled={!canExtension}
                onChange={(e) => setExtension(e.target.value)}
                className={inputCls}
              />
              <p className="mt-1 text-[11px] text-ink-400">
                Days late are counted from this date instead of the due end date.
                {!canExtension && " Your account can't change this."}
              </p>
            </div>
          </div>
        )}

        {/* RSSO Remarks — RSSO/SuperAdmin only */}
        {isRSSO && (
          <div>
            <label className={labelCls}>RSSO Remarks</label>
            <textarea
              value={rssoRemarks}
              onChange={(e) => setRssoRemarks(e.target.value)}
              rows={3}
              placeholder="Enter RSSO remarks or notes..."
              className={`${inputCls} resize-none`}
            />
          </div>
        )}

        <FormError message={error} />
      </Dialog>
      {showCalculator && (
        <ResponseRateCalculator
          onClose={() => setShowCalculator(false)}
          onUse={(rate) => {
            setResponseRate(rate);
            setShowCalculator(false);
          }}
        />
      )}
    </>
  );
}

/** Small labels for a deliverable's entered scores: topics covered, errors, documents, standards. */
function ScoreChips({ act, sub, settings }: { act: PapActivity; sub?: PapSubmission; settings: RatingSettings | null }) {
  if (!act.rate_field_awards || !sub) return null;
  const chip = "text-[9px] px-1.5 py-0.5 rounded border font-mono whitespace-nowrap bg-surface text-ink-700 border-border";
  if (act.fa_category === "Establishment" && act.fa_output === "CROPS") {
    const met = parseTopics(sub.est_standards);
    const docs = sub.est_quantity === "half" ? "Docs ≥50%" : sub.est_quantity === "less" ? "Docs <50%" : null;
    if (!docs && met === null) return null;
    return (
      <>
        {docs && <span className={chip}>{docs}</span>}
        {met !== null && (
          <span className={chip}>
            Standards {met.length}/{settings?.establishment?.crops.standards.length ?? "?"}
          </span>
        )}
      </>
    );
  }
  if (act.fa_category !== "Household") return null;
  if (act.fa_output === "NR") {
    const topics = parseTopics(sub.nr_topics);
    if (topics === null) return null;
    return <span className={chip}>Topics {topics.length}/{settings?.household.nr_topics.length ?? "?"}</span>;
  }
  if (act.fa_output === "DF") {
    if (sub.df_error_pct != null) return <span className={chip}>Errors {Number(sub.df_error_pct)}%</span>;
    if (sub.df_error_count != null) return <span className={chip}>Errors {sub.df_error_count}</span>;
  }
  return null;
}

// ── Main Province Tab Component ─────────────────────────────────────────────
interface Props {
  pap: Pap;
  office: string;
  activities: PapActivity[];
  submissions: PapSubmission[];
  userRole: PortalRole | null;
  /** RSSO always; PSO once RSSO releases this PAP year's ratings. */
  showRatings: boolean;
  /** The year is locked: no edits. */
  locked: boolean;
  ratingSettings: RatingSettings | null;
  /** The signed-in account's office (a province for PSO). */
  userOffice: string | null;
  /** Head of a PSO office (the Head column of the permissions grid applies). */
  isHead?: boolean;
  workload: PapWorkload | null;
  onWorkloadChange: (data: PapWorkload) => void;
  /** Field Awards points; null when not shown or not loaded. */
  faScores: PapFaScores | null;
  onScoresStale: () => void;
  onActivitiesChange: (acts: PapActivity[]) => void;
  onSubmissionsChange: (subs: PapSubmission[]) => void;
}

export default function ProvinceTab({
  pap,
  office,
  activities,
  submissions,
  userRole,
  showRatings,
  locked,
  ratingSettings,
  userOffice,
  isHead = false,
  workload,
  onWorkloadChange,
  faScores,
  onScoresStale,
  onActivitiesChange,
  onSubmissionsChange,
}: Props) {
  const [selectedQuarter, setSelectedQuarter] = useState("");
  const [selectedMonth,   setSelectedMonth]   = useState("");
  const [editingAct,      setEditingAct]       = useState<PapActivity | null>(null);
  const [isPending,       startTransition]     = useTransition();

  const isRSSO = userRole === "RSSO" || userRole === "SuperAdmin";
  const workloadOn = !!workload?.settings.enabled;
  const [breakdownAct, setBreakdownAct] = useState<PapActivity | null>(null);
  const canEditWorkload =
    mayEdit(userRole, ratingSettings, "workload", isHead) && (userRole !== "PSO" || userOffice === provinceOf(office));
  // IPCR column switch: RSSO/SuperAdmin only, so PSO accounts never see the IPCR column.
  const [ipcrSwitch, setShowIpcr] = useState(false);
  const showIpcr = isRSSO && ipcrSwitch;
  const today = todayInManila();

  const subMap = new Map<string, PapSubmission>();
  for (const s of submissions) {
    if (s.office === office) subMap.set(s.pap_monitoring_id, s);
  }

  const reload = useCallback(() => {
    startTransition(async () => {
      const [freshActs, freshSubs] = await Promise.all([
        getActivities(pap.id, selectedQuarter || undefined, selectedMonth || undefined),
        getSubmissions(pap.id),
      ]);
      onActivitiesChange(freshActs);
      onSubmissionsChange(freshSubs);
    });
  }, [pap.id, selectedQuarter, selectedMonth, onActivitiesChange, onSubmissionsChange]);

  function handleQuarterChange(q: string) {
    setSelectedQuarter(q);
    startTransition(async () => {
      const fresh = await getActivities(pap.id, q || undefined, selectedMonth || undefined);
      onActivitiesChange(fresh);
    });
  }

  function handleMonthChange(m: string) {
    setSelectedMonth(m);
    startTransition(async () => {
      const fresh = await getActivities(pap.id, selectedQuarter || undefined, m || undefined);
      onActivitiesChange(fresh);
    });
  }

  async function handleSave(activityId: string, patch: Parameters<typeof upsertSubmission>[2]) {
    const result = await upsertSubmission(activityId, office, patch);
    if (!result.success) throw new Error(result.error);
    const freshSubs = await getSubmissions(pap.id);
    onSubmissionsChange(freshSubs);
    onScoresStale();
  }

  const displayed = activities.filter((a) => {
    if (selectedQuarter && a.quarter !== selectedQuarter) return false;
    if (selectedMonth   && a.month   !== selectedMonth)   return false;
    return true;
  });

  const baseHeaders = [
    "Period", "Output / Deliverable", "Due",
    "Actual", "RSSO Remarks", "PSO Remarks", "Response Rate (%)"
  ];
  // Field Awards ratings come first; IPCR ratings are a later release, so their
  // column is off unless switched on. Both are empty until the criteria are added.
  const ratingHeaders = [
    "FA Timeliness",
    "FA Quality",
    ...(showIpcr ? ["IPCR Rating"] : []),
  ];
  const headers = showRatings ? [...baseHeaders, ...ratingHeaders, ""] : [...baseHeaders, ""];

  const hierarchicalGroups = groupActivitiesHierarchical(displayed);

  return (
    <div className="flex flex-col gap-4">
      {/* Filter toolbar */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-2">
          <Filter size={13} className="text-ink-400" />
          <select
            value={selectedQuarter}
            onChange={(e) => handleQuarterChange(e.target.value)}
            className="appearance-none rounded-md border border-border bg-surface px-3 py-1.5 pr-7 text-xs text-ink font-body focus:outline-none focus:ring-2 focus:ring-accent/20 cursor-pointer"
          >
            <option value="">All Quarters</option>
            {QUARTERS.map((q) => <option key={q} value={q}>{q}</option>)}
          </select>
        </div>
        <select
          value={selectedMonth}
          onChange={(e) => handleMonthChange(e.target.value)}
          className="appearance-none rounded-md border border-border bg-surface px-3 py-1.5 pr-7 text-xs text-ink font-body focus:outline-none focus:ring-2 focus:ring-accent/20 cursor-pointer"
        >
          <option value="">All Months</option>
          {MONTHS.map((m) => <option key={m} value={m}>{m}</option>)}
        </select>
        <button
          onClick={reload}
          disabled={isPending}
          className="flex items-center gap-1.5 px-3 py-1.5 border border-border rounded-md text-xs font-mono text-ink-400 hover:text-ink hover:border-ink/30 transition-colors disabled:opacity-50"
        >
          <RefreshCw size={12} className={isPending ? "animate-spin" : ""} />
          Refresh
        </button>
        <ChangeHistoryButton papId={pap.id} office={office} />
        {showRatings && isRSSO && (
          <button
            type="button"
            role="switch"
            aria-checked={showIpcr}
            onClick={() => setShowIpcr((v) => !v)}
            className={`flex items-center gap-1.5 px-3 py-1.5 border rounded-md text-xs font-mono transition-colors cursor-pointer ${
              showIpcr ? "border-accent/40 bg-accent-50 text-accent-600" : "border-border text-ink-400 hover:text-ink hover:border-ink/30"
            }`}
            title="Show or hide the IPCR rating column"
          >
            IPCR column {showIpcr ? "on" : "off"}
          </button>
        )}
        <span className={`ml-auto font-mono text-[10px] px-2.5 py-1 rounded-full uppercase tracking-wider ${
          isRSSO ? "bg-accent/10 text-accent border border-accent/20" : "bg-ink/10 text-ink-400 border border-border"
        }`}>
          {userRole ?? "Guest"} role
        </span>
      </div>

      {workloadOn && workload && (
        <WorkloadPanel
          key={office}
          data={workload}
          office={office}
          canEdit={canEditWorkload}
          locked={locked}
          onSaved={onWorkloadChange}
        />
      )}

      {locked && (
        <div role="status" className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
          <Lock size={14} className="mt-0.5 shrink-0" />
          <span>{pap.year} is locked, so submissions can&apos;t be edited.</span>
        </div>
      )}

      {showRatings && (
        <div role="note" className="flex items-start gap-2 rounded-lg border border-border bg-surface px-3 py-2 text-xs text-ink-400">
          <Construction size={14} className="mt-0.5 shrink-0" />
          <span>
            Field Awards points run from 5 (best) to 0 for Household Narrative Reports and Data Files. Hover a number
            for a summary, or click it for the full computation. &ldquo;…&rdquo; means not rated yet.
            {showIpcr ? " IPCR ratings will follow in a later release." : ""}
          </span>
        </div>
      )}

      {/* Table */}
      <div className="overflow-x-auto rounded-lg border border-border bg-surface shadow-sm">
        <table className="min-w-full text-sm">
          <thead>
            <tr className="bg-ink/5 border-b border-border">
              {headers.map((h, i) => (
                <th key={i} className="px-3 py-3 text-left font-mono text-[10px] uppercase tracking-wider text-ink-400 whitespace-nowrap">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          {displayed.length === 0 ? (
            <tbody className="divide-y divide-border/50">
              <tr>
                <td colSpan={headers.length} className="px-4 py-12 text-center">
                  <p className="font-mono text-[11px] text-ink-400/60 uppercase tracking-widest">No activities found</p>
                </td>
              </tr>
            </tbody>
          ) : (
            hierarchicalGroups.map((cat) => (
              <tbody key={cat.key} className="divide-y divide-border/50">
                {/* Level 1 Category Header: Monthly, Quarterly, One-Time */}
                <tr className={`${cat.colorClass} border-t-2 border-border font-display`}>
                  <td colSpan={headers.length} className="px-4 py-2 font-bold text-xs uppercase tracking-wider">
                    {cat.title}
                  </td>
                </tr>

                {/* Level 2 Sub-groups: Months, Quarters, etc. */}
                {cat.subGroups.map((subGroup) => (
                  <Fragment key={subGroup.key}>
                    {cat.key !== "one-time" && (
                      <tr className="bg-ink/[0.02] border-t border-border/70">
                        <td colSpan={headers.length} className="px-4 py-1.5">
                          <div className="flex items-center gap-2">
                            <CalendarDays size={12} className="text-accent" />
                            <span className="font-mono font-semibold text-xs text-ink-700">
                              {subGroup.title}
                            </span>
                            <span className="text-[10px] font-mono text-ink-400">
                              ({subGroup.activities.length} item{subGroup.activities.length !== 1 ? "s" : ""})
                            </span>
                          </div>
                        </td>
                      </tr>
                    )}

                    {subGroup.activities.map((act) => {
                      const sub             = subMap.get(act.id);

                      const periodText = act.activity_type === "monthly"
                        ? getActivityMonth(act)
                        : act.activity_type === "quarterly"
                        ? getActivityQuarter(act)
                        : "";

                      return (
                        <tr key={act.id} className="hover:bg-ink/[0.02] transition-colors group">
                          {/* Period (Month or Quarter, blank for one-time) */}
                          <td className="px-3 py-3 whitespace-nowrap">
                            <span className="text-xs text-ink-500 font-mono">
                              {periodText || <span className="text-ink-300">—</span>}
                            </span>
                          </td>

                          {/* Deliverable */}
                          <td className="px-3 py-3 max-w-[260px]">
                            <span className="text-xs text-ink leading-snug line-clamp-3 font-body">{act.output_deliverable}</span>
                            <span className="mt-1 flex flex-wrap gap-1">
                              <RatingTypeBadges value={act} showUnset={isRSSO} />
                              <ScoreChips act={act} sub={sub} settings={ratingSettings} />
                            </span>
                          </td>

                          {/* Deadline */}
                          <td className="px-3 py-3 whitespace-nowrap">
                            {(() => {
                              const due = dueFor(act, sub);
                              return due.own ? (
                                <span
                                  className="text-xs font-mono text-ink"
                                  title={`${office}'s own due dates · regional: ${fmtDateRange(act.start_date, act.deadline)}`}
                                >
                                  {fmtDateRange(due.start, due.end)}
                                  <span className="block text-[10px] text-sky-700">Province date</span>
                                </span>
                              ) : (
                                <span className="text-xs font-mono text-ink-400">{fmtDateRange(act.start_date, act.deadline)}</span>
                              );
                            })()}
                            {sub?.extension_date && (
                              <span className="block mt-0.5 text-[10px] font-mono text-purple-700" title="Approved extension">
                                Extended to {fmtDateRange(null, String(sub.extension_date).slice(0, 10))}
                              </span>
                            )}
                          </td>

                          {/* Actual Submission */}
                          <td className="px-3 py-3 whitespace-nowrap">
                            {(() => {
                              const state = deliverableState(dueFor(act, sub).end ?? act.deadline, sub?.actual_submission, today);
                              if (sub?.actual_submission) {
                                return (
                                  <span className={`text-xs font-mono font-medium ${state === "late" ? "text-orange-700" : "text-ink"}`}>
                                    {fmtDateRange(sub.actual_start, sub.actual_submission)}
                                  </span>
                                );
                              }
                              return (
                                <span className={`text-xs ${state === "overdue" ? "text-red-600 font-medium" : state === "due_soon" ? "text-amber-700" : "text-ink-400/60"}`}>
                                  {DELIVERABLE_LABEL[state]}
                                </span>
                              );
                            })()}
                          </td>

                          {/* RSSO Remarks */}
                          <td className="px-3 py-3 max-w-[160px]">
                            <span className="text-xs text-ink-400 line-clamp-2 leading-relaxed">
                              {sub?.rsso_remarks || <span className="text-ink-400/30">—</span>}
                            </span>
                          </td>

                          {/* PSO Remarks */}
                          <td className="px-3 py-3 max-w-[160px]">
                            <span className="text-xs text-ink-400 line-clamp-2 leading-relaxed">
                              {sub?.pso_remarks || <span className="text-ink-400/30">—</span>}
                            </span>
                          </td>

                          {/* Response Rate */}
                          <td className="px-3 py-3 whitespace-nowrap">
                            {act.response_rate_fillable && workloadOn
                              ? (() => {
                                  const rate = workloadRate(workload, office, periodOf(act));
                                  return rate != null
                                    ? <span className="text-xs font-mono text-ink" title="From the Workload section">{rate}%</span>
                                    : <span className="text-xs text-ink-400/40 italic">—</span>;
                                })()
                              : act.response_rate_fillable
                              ? sub?.response_rate != null
                                ? <span className="text-xs font-mono text-ink">{sub.response_rate}%</span>
                                : <span className="text-xs text-ink-400/40 italic">—</span>
                              : <span className="text-[10px] text-ink-400/30 font-mono">N/A</span>}
                          </td>

                          {/* Ratings: RSSO always, PSO once released. Empty until the criteria are added. */}
                          {showRatings && (
                            <>
                              {(["timeliness", "quality"] as const).map((kind) => (
                                <td key={kind} className="px-3 py-3 text-center">
                                  <FaPointsCell
                                    score={faScores?.activities[act.id]?.[office]}
                                    kind={kind}
                                    monitoringOnly={act.monitoring_only}
                                    ratedForFa={act.rate_field_awards}
                                    onOpen={() => setBreakdownAct(act)}
                                  />
                                </td>
                              ))}
                              {showIpcr && (
                                <td className="px-3 py-3">
                                  <PendingRating applies={act.rate_ipcr} label="IPCR" monitoringOnly={act.monitoring_only} />
                                </td>
                              )}
                            </>
                          )}

                          {/* Action - Edit only */}
                          <td className="px-3 py-3">
                            <button
                              onClick={() => setEditingAct(act)}
                              disabled={locked}
                              className="p-1.5 text-ink-400 hover:text-accent hover:bg-accent-50 rounded transition-colors disabled:opacity-30 disabled:hover:bg-transparent disabled:hover:text-ink-400"
                              title={locked ? `${pap.year} is locked` : "Edit submission"}
                            >
                              <Edit2 size={13} />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </Fragment>
                ))}
              </tbody>
            ))
          )}
        </table>
      </div>

      <p className="text-[11px] font-mono text-ink-400/60">
        {displayed.length} activit{displayed.length === 1 ? "y" : "ies"} shown
      </p>

      {editingAct && (
        <SubmissionEditModal
          activity={editingAct}
          submission={subMap.get(editingAct.id)}
          office={office}
          userRole={userRole}
          canEditActualDates={mayEdit(userRole, ratingSettings, "actual_dates", isHead)}
          isHead={isHead}
          workloadOn={workloadOn}
          workloadRate={workloadRate(workload, office, periodOf(editingAct))}
          totalSamples={workloadFor(workload, office, periodOf(editingAct)).workload}
          sampleLabel={workload?.settings.sample_label ?? "samples"}
          settings={ratingSettings}
          onClose={() => setEditingAct(null)}
          onSave={(patch) => handleSave(editingAct.id, patch)}
        />
      )}
      {breakdownAct && faScores && (
        <FaBreakdownDialog
          activity={breakdownAct}
          office={office}
          scores={faScores}
          sampleLabel={workload?.settings.sample_label ?? "samples"}
          year={pap.year}
          onClose={() => setBreakdownAct(null)}
        />
      )}
    </div>
  );
}
