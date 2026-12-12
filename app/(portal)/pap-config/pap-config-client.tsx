"use client";

import DateInput from "@/components/date-input";
import { useEffect, useMemo, useState, useRef } from "react";
import * as XLSX from "xlsx";
import {
  Plus, Trash2, AlertCircle,
  Settings2, ChevronRight, ChevronDown, Loader2, X, ToggleLeft, ToggleRight,
  Calendar, Edit2, CalendarDays, Check,
  FileSpreadsheet, Upload, Download, UserCheck, Copy, Search, Ellipsis,
  ChevronsDownUp, ChevronsUpDown,
} from "lucide-react";
import type { Pap, PortalRole, ActivityType, PapActivity, FocalAssignment, StaffOption, RatingType } from "@/lib/types";
import { PSO_OFFICES, PAP_SERVICES, FA_CATEGORIES, matchFaCategory, matchFaOutput, matchEstOutput, ratingTypeProblem, fmtDate, fmtDateRange, REGIONAL_FOCAL, papCoverage } from "@/lib/types";
import CoveragePicker from "@/components/coverage-picker";
import ConfirmDeleteDialog from "@/components/confirm-delete";
import type { SurveyDomain } from "@/lib/types";
import { RatingTypePicker, RatingTypeBadges } from "@/components/rating-type";
import SortableList from "@/components/sortable-list";
import FocalPersonsModal from "./focal-persons-modal";
import CopyPapsDialog from "./copy-paps-dialog";
import { Dialog, DialogActions, FormError } from "@/components/dialog";
import { useSaveStatus } from "@/lib/form-status";
import {
  createPap,
  updatePap,
  deletePap,
  addActivityToPap,
  addActivitiesBulk,
  updateActivity,
  deleteActivity,
  getPapsForYear,
  importActivitiesForYear,
  getPapConfigOverview,
  reorderActivities,
} from "./actions";
import type { PapWithDetails, ActivityTemplateItem, ImportActivityItem } from "./actions";

/** Column headers of the activity import. The whole-year file starts with a "PAP" column. */
const TEMPLATE_HEADERS = [
  "Activity Frequency",
  "Month",
  "Quarter",
  "Output / Deliverable",
  "Start Date",
  "End Date",
  "Requires Response Rate",
  "IPCR",
  "Field Awards",
  "Field Awards Category",
  "FA Output",
  "Monitoring Only",
];

/**
 * Downloads the activity import template. Without options it is the per-PAP file;
 * with a year it is the whole-year file: a "PAP" column first, plus a PAPs sheet
 * listing that year's PAP names to copy from.
 */
export function downloadActivityTemplate(options?: { year: number; papNames: string[]; rows?: string[][] }) {
  const forYear = !!options;
  const headers = forYear ? ["PAP", ...TEMPLATE_HEADERS] : TEMPLATE_HEADERS;
  const rows = options?.rows ?? [];

  // The template is blank (headers only); an export fills in the year's activities.
  const ws = XLSX.utils.aoa_to_sheet([headers, ...rows]);
  ws["!cols"] = [
    ...(forYear ? [{ wch: 40 }] : []),
    { wch: 20 }, { wch: 14 }, { wch: 10 }, { wch: 50 }, { wch: 14 }, { wch: 14 }, { wch: 24 },
    { wch: 8 }, { wch: 14 }, { wch: 22 }, { wch: 18 }, { wch: 16 },
  ];

  const instructionHeaders = ["Column / Field", "Required?", "Accepted Values", "Notes / Instructions"];
  const instructionRows = [
    ...(forYear
      ? [[
          "PAP",
          "Yes",
          "The PAP's name, exactly as on the PAPs sheet",
          `Each row is added to the ${options!.year} PAP with this name. Add new PAPs in the portal first.`,
        ]]
      : []),
    ["Activity Frequency", "Yes", "Monthly, Quarterly, or One-Time", "How often this deliverable is due"],
    [
      "Month",
      "If Monthly",
      "January, February, March, April, May, June, July, August, September, October, November, December",
      "Which month the activity belongs to (e.g. March)",
    ],
    ["Quarter", "If Quarterly", "Q1, Q2, Q3, Q4", "Which quarter (e.g. Q1 or First Quarter)"],
    ["Output / Deliverable", "Yes", "Text (e.g. Weekly Status Report - 1st Week)", "The full description or title of the deliverable"],
    [
      "Start Date",
      "Yes",
      "YYYY-MM-DD (e.g. 2026-03-03) or a normal Excel date",
      "When the deliverable is due to start. Use the End Date too if it is a single day.",
    ],
    [
      "End Date",
      "Yes",
      "YYYY-MM-DD (e.g. 2026-03-03) or a normal Excel date",
      "The deadline. Timeliness is counted from this date. (A column named Deadline also works.)",
    ],
    ["Requires Response Rate", "No", "Yes or No", "Yes if provinces must enter a response rate (%)"],
    ["IPCR", "No", "Yes or No", "Yes if this activity counts toward the IPCR rating"],
    ["Field Awards", "No", "Yes or No", "Yes if this activity counts toward the Field Awards rating"],
    [
      "Field Awards Category",
      "If Field Awards is Yes",
      FA_CATEGORIES.join(", "),
      "Exactly one category. Leave blank when Field Awards is No.",
    ],
    [
      "FA Output",
      "No",
      "Household: Narrative Report or Data Files (NR or DF also work). Establishment: its scoring tag, e.g. CROPS or QNR. Blank for no tag",
      "Household: which output of the round this is; each PAP has at most one of each per month or quarter. Establishment: which rubric scores it.",
    ],
    [
      "Monitoring Only",
      "No",
      "Yes or No",
      "Yes for deliverables tracked but never rated (e.g. a training). Leave IPCR and Field Awards blank.",
    ],
  ];

  const wsInst = XLSX.utils.aoa_to_sheet([instructionHeaders, ...instructionRows]);
  wsInst["!cols"] = [{ wch: 26 }, { wch: 22 }, { wch: 60 }, { wch: 60 }];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Activities Template");
  XLSX.utils.book_append_sheet(wb, wsInst, "Instructions");
  if (forYear) {
    const wsPaps = XLSX.utils.aoa_to_sheet([["PAP names for " + options!.year], ...options!.papNames.map((n) => [n])]);
    wsPaps["!cols"] = [{ wch: 60 }];
    XLSX.utils.book_append_sheet(wb, wsPaps, "PAPs");
  }

  XLSX.writeFile(
    wb,
    options?.rows
      ? `PAP_Activities_${options.year}.xlsx`
      : forYear
        ? `PAP_Activities_${options!.year}_Import_Template.xlsx`
        : "PAP_Activities_Import_Template.xlsx"
  );
}

const yesNo = (v: boolean) => (v ? "Yes" : "No");
const FREQUENCY_LABEL: Record<string, string> = { monthly: "Monthly", quarterly: "Quarterly", "one-time": "One-Time" };

/**
 * Downloads a year's activities in the whole-year template's layout, so the file
 * can be edited and imported again. Dates are written as YYYY-MM-DD text.
 */
export function downloadYearActivities(year: number, paps: PapWithDetails[]) {
  const rows = paps.flatMap((pap) =>
    pap.activities.map((a) => [
      pap.name,
      FREQUENCY_LABEL[a.activity_type] ?? a.activity_type,
      a.activity_type === "monthly" ? a.month ?? "" : "",
      a.activity_type === "quarterly" ? a.quarter ?? "" : "",
      a.output_deliverable,
      a.start_date ?? "",
      a.deadline ?? "",
      yesNo(a.response_rate_fillable),
      a.monitoring_only ? "" : yesNo(a.rate_ipcr),
      a.monitoring_only ? "" : yesNo(a.rate_field_awards),
      a.rate_field_awards ? a.fa_category ?? "" : "",
      a.rate_field_awards ? a.fa_output ?? "" : "",
      yesNo(a.monitoring_only),
    ])
  );
  downloadActivityTemplate({ year, papNames: paps.map((p) => p.name), rows });
}

/** YYYY-MM-DD from calendar parts, with no time-zone conversion. */
function ymd(y: number, m: number, d: number): string {
  return `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

/**
 * A date cell as YYYY-MM-DD. Keeps the calendar day the person typed: converting
 * through UTC would turn "March 3, 2026" into 2026-03-02 at Philippine time.
 */
function parseExcelDate(val: unknown): string {
  if (val === null || val === undefined || val === "") return "";
  if (typeof val === "number") {
    // An Excel date serial: SheetJS splits it into its calendar parts.
    const p = XLSX.SSF.parse_date_code(val);
    return p ? ymd(p.y, p.m, p.d) : String(val);
  }
  if (val instanceof Date) {
    return ymd(val.getFullYear(), val.getMonth() + 1, val.getDate());
  }
  const str = String(val).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) {
    return str;
  }
  // Text such as "3/3/2026" or "March 3, 2026" parses as local midnight: read the local day back.
  const d = new Date(str);
  if (!isNaN(d.getTime())) {
    return ymd(d.getFullYear(), d.getMonth() + 1, d.getDate());
  }
  return str;
}

interface Props {
  year: number;
  initialPaps: PapWithDetails[];
  userRole: PortalRole | null;
  initialFocal: FocalAssignment[];
  staff: StaffOption[];
  /** The year is locked: the API refuses changes to its PAPs and activities. */
  locked: boolean;
}

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

const QUARTERS = [
  { id: "Q1", label: "First Quarter (Q1)" },
  { id: "Q2", label: "Second Quarter (Q2)" },
  { id: "Q3", label: "Third Quarter (Q3)" },
  { id: "Q4", label: "Fourth Quarter (Q4)" },
];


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

// ── Activity Row Item in builder ─────────────────────────────────────────────
/**
 * Due start and end dates of a deliverable. Both are required; they may be the
 * same day. Picking an end date while the start is empty fills the start with it.
 */
function DueDates({
  start,
  end,
  onStart,
  onEnd,
  disabled,
}: {
  start: string;
  end: string;
  onStart: (v: string) => void;
  onEnd: (v: string) => void;
  disabled?: boolean;
}) {
  const inputCls =
    "w-full rounded-md border border-border bg-background pl-8 pr-3 py-1.5 text-sm text-ink focus:outline-none focus:ring-2 focus:ring-accent/20 transition-all font-body disabled:opacity-50";
  const labelCls = "block text-[10px] font-mono uppercase tracking-wider text-ink-700 mb-1";
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
      <div>
        <label className={labelCls}>
          Start date <span className="text-warm">*</span>
        </label>
        <div className="relative">
          <Calendar size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-400 pointer-events-none" />
          <DateInput
            value={start}
            max={end || undefined}
            onChange={(e) => onStart(e.target.value)}
            required
            disabled={disabled}
            className={inputCls}
          />
        </div>
      </div>
      <div>
        <label className={labelCls}>
          End date (deadline) <span className="text-warm">*</span>
        </label>
        <div className="relative">
          <Calendar size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-400 pointer-events-none" />
          <DateInput
            value={end}
            min={start || undefined}
            onChange={(e) => {
              onEnd(e.target.value);
              if (!start && e.target.value) onStart(e.target.value);
            }}
            required
            disabled={disabled}
            className={inputCls}
          />
        </div>
      </div>
    </div>
  );
}

/** Why a due date range can't be saved, or null. */
function dueDatesProblem(start: string, end: string): string | null {
  if (!start || !end) return "Enter both the start and end dates (they may be the same day).";
  if (start > end) return "The start date must be on or before the end date.";
  return null;
}

function BuilderActivityRow({
  index,
  item,
  onChange,
  onRemove,
}: {
  index: number;
  item: ActivityTemplateItem;
  onChange: (field: keyof ActivityTemplateItem, value: any) => void;
  onRemove: () => void;
}) {
  return (
    <div className="border border-border/80 rounded-lg p-3.5 bg-surface space-y-2.5 relative group shadow-sm">
      <div className="flex items-center justify-between">
        <span className="font-mono text-[10px] uppercase tracking-wider text-ink-400 font-semibold">
          Activity #{index + 1}
        </span>
        <button
          type="button"
          onClick={onRemove}
          className="text-ink-400 hover:text-red-500 transition-colors p-1 rounded cursor-pointer"
          title="Remove this output"
        >
          <X size={14} />
        </button>
      </div>

      <div>
        <label className="block text-[10px] font-mono uppercase tracking-wider text-ink-700 mb-1">
          Output / Deliverable Description <span className="text-warm">*</span>
        </label>
        <textarea
          value={item.output_deliverable}
          onChange={(e) => onChange("output_deliverable", e.target.value)}
          required
          rows={2}
          placeholder="e.g. Submission of Edited data file to RSSO"
          className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-ink placeholder:text-ink-400/50 focus:outline-none focus:ring-2 focus:ring-accent/20 transition-all resize-none font-body"
        />
      </div>

      <DueDates
        start={item.start_date}
        end={item.deadline}
        onStart={(v) => onChange("start_date", v)}
        onEnd={(v) => onChange("deadline", v)}
      />

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">

        <div>
          <label className="block text-[10px] font-mono uppercase tracking-wider text-ink-700 mb-1">
            Response Rate
          </label>
          <button
            type="button"
            onClick={() => onChange("response_rate_fillable", !item.response_rate_fillable)}
            className={`w-full flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-md border text-xs font-medium transition-all cursor-pointer ${
              item.response_rate_fillable
                ? "bg-accent-50 border-accent/40 text-accent-600"
                : "bg-surface border-border text-ink-400 hover:border-ink-400/50"
            }`}
          >
            {item.response_rate_fillable ? (
              <><ToggleRight size={15} /> Requires Response Rate</>
            ) : (
              <><ToggleLeft size={15} /> Submission Date Only</>
            )}
          </button>
        </div>
      </div>

      <RatingTypePicker
        value={{
          rate_ipcr: !!item.rate_ipcr,
          rate_field_awards: !!item.rate_field_awards,
          fa_category: item.fa_category ?? null,
          fa_output: item.fa_output || null,
          monitoring_only: !!item.monitoring_only,
        }}
        onChange={(next) => {
          onChange("rate_ipcr", next.rate_ipcr);
          onChange("rate_field_awards", next.rate_field_awards);
          onChange("fa_category", next.fa_category);
          onChange("fa_output", next.fa_output);
          onChange("monitoring_only", next.monitoring_only);
        }}
      />
    </div>
  );
}

// ── Add PAP Modal (with multi-frequency builder) ─────────────────────────────
function AddPapModal({
  year,
  onClose,
  onSuccess,
}: {
  year: number;
  onClose: () => void;
  onSuccess: (pap: PapWithDetails) => void;
}) {
  const [name, setName] = useState("");
  const [service, setService] = useState("");
  const [coverage, setCoverage] = useState<string[]>([...PSO_OFFICES]);
  const [enabledFrequencies, setEnabledFrequencies] = useState<{
    monthly: boolean;
    quarterly: boolean;
    "one-time": boolean;
  }>({
    monthly: true,
    quarterly: false,
    "one-time": false,
  });

  const [activeMonth, setActiveMonth] = useState<string>("January");
  const [activeQuarter, setActiveQuarter] = useState<string>("Q1");

  // Flat list of outputs created in the builder
  const [outputs, setOutputs] = useState<ActivityTemplateItem[]>([
    {
      activity_type: "monthly",
      month: "January",
      quarter: null,
      output_deliverable: "",
      start_date: "",
      deadline: "",
      response_rate_fillable: false,
    },
  ]);

  const { busy: loading, error, run, fail } = useSaveStatus();

  function toggleFrequency(type: "monthly" | "quarterly" | "one-time") {
    setEnabledFrequencies((prev) => {
      const next = { ...prev, [type]: !prev[type] };
      // If toggled on and no outputs exist for it, create a starter output
      if (next[type] && !outputs.some((o) => o.activity_type === type)) {
        if (type === "monthly") {
          setOutputs((curr) => [
            ...curr,
            {
              activity_type: "monthly",
              month: activeMonth,
              quarter: null,
              output_deliverable: "",
              start_date: "",
              deadline: "",
              response_rate_fillable: false,
            },
          ]);
        } else if (type === "quarterly") {
          setOutputs((curr) => [
            ...curr,
            {
              activity_type: "quarterly",
              month: null,
              quarter: activeQuarter,
              output_deliverable: "",
              start_date: "",
              deadline: "",
              response_rate_fillable: false,
            },
          ]);
        } else {
          setOutputs((curr) => [
            ...curr,
            {
              activity_type: "one-time",
              month: null,
              quarter: null,
              output_deliverable: "",
              start_date: "",
              deadline: "",
              response_rate_fillable: false,
            },
          ]);
        }
      }
      return next;
    });
  }

  function addOutputFor(type: ActivityType, periodValue?: string) {
    const newItem: ActivityTemplateItem = {
      activity_type: type,
      month: type === "monthly" ? periodValue || activeMonth : null,
      quarter: type === "quarterly" ? periodValue || activeQuarter : null,
      output_deliverable: "",
      start_date: "",
      deadline: "",
      response_rate_fillable: false,
    };
    setOutputs((prev) => [...prev, newItem]);
  }

  function updateOutput(index: number, field: keyof ActivityTemplateItem, value: any) {
    setOutputs((prev) => prev.map((o, i) => (i === index ? { ...o, [field]: value } : o)));
  }

  function removeOutput(index: number) {
    setOutputs((prev) => prev.filter((_, i) => i !== index));
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();

    // Filter outputs to only those whose frequency is currently enabled
    const activeOutputs = outputs.filter(
      (o) => enabledFrequencies[o.activity_type]
    );

    if (activeOutputs.length === 0) {
      return fail("Please enable at least one frequency and add at least one deliverable.");
    }

    const incompleteIdx = activeOutputs.findIndex(
      (o) => !o.output_deliverable.trim() || !o.deadline || !o.start_date
    );
    if (incompleteIdx >= 0) {
      const inc = activeOutputs[incompleteIdx];
      const periodLabel = inc.month ? ` (${inc.month})` : inc.quarter ? ` (${inc.quarter})` : "";
      return fail(`Deliverable #${incompleteIdx + 1}${periodLabel} is missing a description, start date or end date.`);
    }

    const badRangeIdx = activeOutputs.findIndex((o) => dueDatesProblem(o.start_date, o.deadline));
    if (badRangeIdx >= 0) {
      return fail(`Deliverable #${badRangeIdx + 1}: the start date must be on or before the end date.`);
    }

    const badRatingIdx = activeOutputs.findIndex((o) => ratingTypeProblem({ ...o, fa_output: o.fa_output || null }));
    if (badRatingIdx >= 0) {
      const o = activeOutputs[badRatingIdx];
      return fail(`Deliverable #${badRatingIdx + 1}: ${ratingTypeProblem({ ...o, fa_output: o.fa_output || null })}`);
    }

    if (!service) {
      return fail("Please choose the Service this PAP belongs to.");
    }
    if (!coverage.some((o) => (PSO_OFFICES as readonly string[]).includes(o))) {
      return fail("Pick at least one province this PAP covers.");
    }

    const res = await run(
      () => createPap({ name: name.trim(), service, year, offices: coverage, outputs: activeOutputs }),
      "Failed to create PAP."
    );
    const data = res?.data;
    if (data) {
        onSuccess({
          ...data,
          activities: activeOutputs.map((o, idx) => ({
            id: `temp-${idx}`,
            pap_id: data.id,
            activity_type: o.activity_type,
            quarter: o.quarter || null,
            month: o.month || null,
            output_deliverable: o.output_deliverable,
            start_date: o.start_date,
            deadline: o.deadline,
            response_rate_fillable: o.response_rate_fillable,
            sort_order: null,
            rate_ipcr: !!o.rate_ipcr,
            rate_field_awards: !!o.rate_field_awards,
            fa_category: o.fa_category ?? null,
            fa_output: o.fa_output || null,
            monitoring_only: !!o.monitoring_only,
            created_at: new Date().toISOString(),
          })),
        });
    }
  }

  return (
    <Dialog
      title="Add PAP"
      onClose={onClose}
      busy={loading}
      onSubmit={handleSubmit}
      size="lg"
      footer={<DialogActions onCancel={onClose} busy={loading} busyLabel="Creating…" label="Create PAP" />}
    >
      {/* PAP Name */}
      <div>
        <label className="block font-mono text-[10px] uppercase tracking-wider text-ink-700 font-semibold mb-1.5">
          PAP Name <span className="text-warm">*</span>
        </label>
        <input
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          required
          placeholder="e.g. Labor Force Survey (LFS)"
          className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-ink placeholder:text-ink-400/50 focus:outline-none focus:ring-2 focus:ring-accent/20 transition-all font-body"
        />
      </div>

      {/* Service */}
      <div>
        <label className="block font-mono text-[10px] uppercase tracking-wider text-ink-700 font-semibold mb-1.5">
          Service <span className="text-warm">*</span>
        </label>
        <select
          value={service}
          onChange={(e) => setService(e.target.value)}
          required
          className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-ink focus:outline-none focus:ring-2 focus:ring-accent/20 transition-all font-body"
        >
          <option value="">Select a service…</option>
          {PAP_SERVICES.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
      </div>

      <CoveragePicker value={coverage} onChange={setCoverage} />

      {/* Multiple Activity Frequency Toggles */}
      <div>
        <label className="block font-mono text-[10px] uppercase tracking-wider text-ink-700 font-semibold mb-1.5">
          Activity Frequencies Included <span className="text-warm">*</span>
          <span className="text-ink-400 font-normal ml-1.5 normal-case">(select all that apply)</span>
        </label>
        <div className="flex flex-wrap gap-2.5">
          {(["monthly", "quarterly", "one-time"] as const).map((t) => {
            const isSelected = enabledFrequencies[t];
            return (
              <button
                key={t}
                type="button"
                onClick={() => toggleFrequency(t)}
                className={`flex items-center gap-2 py-2 px-4 rounded-lg border text-xs font-mono font-semibold transition-all cursor-pointer ${
                  isSelected
                    ? "bg-accent text-white border-accent shadow-sm"
                    : "bg-surface border-border text-ink-400 hover:border-ink-400/50 hover:text-ink"
                }`}
              >
                <div className={`w-3.5 h-3.5 rounded border flex items-center justify-center ${
                  isSelected ? "border-white bg-white/20" : "border-ink-300"
                }`}>
                  {isSelected && <Check size={10} className="text-white" />}
                </div>
                {t === "one-time" ? "One-Time Activity" : `${t.charAt(0).toUpperCase() + t.slice(1)} Activities`}
              </button>
            );
          })}
        </div>
      </div>

      {/* ── Monthly Section ─────────────────────────────── */}
      {enabledFrequencies.monthly && (
        <div className="border border-blue-200/80 rounded-xl p-4 bg-blue-50/20 space-y-4">
          <div className="flex items-center justify-between border-b border-blue-200/60 pb-2">
            <div className="flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-blue-600" />
              <h3 className="font-display font-semibold text-sm text-blue-950 uppercase tracking-wide">
                Monthly Activities
              </h3>
            </div>
            <button
              type="button"
              onClick={() => addOutputFor("monthly", activeMonth)}
              className="flex items-center gap-1 text-xs text-blue-700 hover:text-blue-900 font-mono font-semibold transition-colors cursor-pointer"
            >
              <Plus size={13} /> Add to {activeMonth}
            </button>
          </div>

          {/* Month Selector Pills */}
          <div className="flex flex-wrap gap-1.5">
            {MONTHS.map((m) => {
              const count = outputs.filter((o) => o.activity_type === "monthly" && o.month === m).length;
              const isCurrent = activeMonth === m;
              return (
                <button
                  key={m}
                  type="button"
                  onClick={() => setActiveMonth(m)}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-mono transition-all cursor-pointer flex items-center gap-1.5 ${
                    isCurrent
                      ? "bg-blue-600 text-white font-semibold shadow-sm"
                      : count > 0
                      ? "bg-blue-100 text-blue-800 border border-blue-200"
                      : "bg-surface border border-border text-ink-400 hover:text-ink"
                  }`}
                >
                  {m}
                  {count > 0 && (
                    <span className={`text-[9px] px-1 rounded-full ${
                      isCurrent ? "bg-white/30 text-white" : "bg-blue-200 text-blue-800 font-bold"
                    }`}>
                      {count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {/* Outputs list for selected activeMonth */}
          <div className="space-y-3 pt-1">
            <p className="font-mono text-[11px] text-blue-900/80 font-semibold flex items-center justify-between">
              <span>Deliverables for {activeMonth}:</span>
            </p>
            {outputs
              .map((out, idx) => ({ out, idx }))
              .filter(({ out }) => out.activity_type === "monthly" && out.month === activeMonth)
              .map(({ out, idx }, listIdx) => (
                <BuilderActivityRow
                  key={idx}
                  index={listIdx}
                  item={out}
                  onChange={(f, v) => updateOutput(idx, f, v)}
                  onRemove={() => removeOutput(idx)}
                />
              ))}
            {outputs.filter((o) => o.activity_type === "monthly" && o.month === activeMonth).length === 0 && (
              <div className="text-center py-5 border border-dashed border-blue-200 rounded-lg bg-surface/60">
                <p className="text-xs text-ink-400 font-mono">No deliverables added for {activeMonth} yet.</p>
                <button
                  type="button"
                  onClick={() => addOutputFor("monthly", activeMonth)}
                  className="mt-2 text-xs font-mono text-blue-700 hover:text-blue-900 font-semibold inline-flex items-center gap-1 cursor-pointer"
                >
                  <Plus size={13} /> Add first deliverable for {activeMonth}
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ── Quarterly Section ─────────────────────────────── */}
      {enabledFrequencies.quarterly && (
        <div className="border border-purple-200/80 rounded-xl p-4 bg-purple-50/20 space-y-4">
          <div className="flex items-center justify-between border-b border-purple-200/60 pb-2">
            <div className="flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-purple-600" />
              <h3 className="font-display font-semibold text-sm text-purple-950 uppercase tracking-wide">
                Quarterly Activities
              </h3>
            </div>
            <button
              type="button"
              onClick={() => addOutputFor("quarterly", activeQuarter)}
              className="flex items-center gap-1 text-xs text-purple-700 hover:text-purple-900 font-mono font-semibold transition-colors cursor-pointer"
            >
              <Plus size={13} /> Add to {activeQuarter}
            </button>
          </div>

          {/* Quarter Selector Pills */}
          <div className="flex flex-wrap gap-2">
            {QUARTERS.map((q) => {
              const count = outputs.filter((o) => o.activity_type === "quarterly" && o.quarter === q.id).length;
              const isCurrent = activeQuarter === q.id;
              return (
                <button
                  key={q.id}
                  type="button"
                  onClick={() => setActiveQuarter(q.id)}
                  className={`px-3 py-1.5 rounded-md text-xs font-mono transition-all cursor-pointer flex items-center gap-2 ${
                    isCurrent
                      ? "bg-purple-600 text-white font-semibold shadow-sm"
                      : count > 0
                      ? "bg-purple-100 text-purple-800 border border-purple-200"
                      : "bg-surface border border-border text-ink-400 hover:text-ink"
                  }`}
                >
                  {q.label}
                  {count > 0 && (
                    <span className={`text-[9px] px-1.5 py-0.2 rounded-full ${
                      isCurrent ? "bg-white/30 text-white" : "bg-purple-200 text-purple-800 font-bold"
                    }`}>
                      {count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {/* Outputs list for selected activeQuarter */}
          <div className="space-y-3 pt-1">
            {outputs
              .map((out, idx) => ({ out, idx }))
              .filter(({ out }) => out.activity_type === "quarterly" && out.quarter === activeQuarter)
              .map(({ out, idx }, listIdx) => (
                <BuilderActivityRow
                  key={idx}
                  index={listIdx}
                  item={out}
                  onChange={(f, v) => updateOutput(idx, f, v)}
                  onRemove={() => removeOutput(idx)}
                />
              ))}
            {outputs.filter((o) => o.activity_type === "quarterly" && o.quarter === activeQuarter).length === 0 && (
              <div className="text-center py-5 border border-dashed border-purple-200 rounded-lg bg-surface/60">
                <p className="text-xs text-ink-400 font-mono">No deliverables added for {activeQuarter} yet.</p>
                <button
                  type="button"
                  onClick={() => addOutputFor("quarterly", activeQuarter)}
                  className="mt-2 text-xs font-mono text-purple-700 hover:text-purple-900 font-semibold inline-flex items-center gap-1 cursor-pointer"
                >
                  <Plus size={13} /> Add first deliverable for {activeQuarter}
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ── One-Time Section ─────────────────────────────── */}
      {enabledFrequencies["one-time"] && (
        <div className="border border-amber-200/80 rounded-xl p-4 bg-amber-50/20 space-y-4">
          <div className="flex items-center justify-between border-b border-amber-200/60 pb-2">
            <div className="flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-amber-600" />
              <h3 className="font-display font-semibold text-sm text-amber-950 uppercase tracking-wide">
                One-Time Deliverables
              </h3>
            </div>
            <button
              type="button"
              onClick={() => addOutputFor("one-time")}
              className="flex items-center gap-1 text-xs text-amber-700 hover:text-amber-900 font-mono font-semibold transition-colors cursor-pointer"
            >
              <Plus size={13} /> Add One-Time Output
            </button>
          </div>

          <div className="space-y-3">
            {outputs
              .map((out, idx) => ({ out, idx }))
              .filter(({ out }) => out.activity_type === "one-time")
              .map(({ out, idx }, listIdx) => (
                <BuilderActivityRow
                  key={idx}
                  index={listIdx}
                  item={out}
                  onChange={(f, v) => updateOutput(idx, f, v)}
                  onRemove={() => removeOutput(idx)}
                />
              ))}
            {outputs.filter((o) => o.activity_type === "one-time").length === 0 && (
              <div className="text-center py-5 border border-dashed border-amber-200 rounded-lg bg-surface/60">
                <p className="text-xs text-ink-400 font-mono">No one-time deliverables added yet.</p>
                <button
                  type="button"
                  onClick={() => addOutputFor("one-time")}
                  className="mt-2 text-xs font-mono text-amber-700 hover:text-amber-900 font-semibold inline-flex items-center gap-1 cursor-pointer"
                >
                  <Plus size={13} /> Add first one-time deliverable
                </button>
              </div>
            )}
          </div>
        </div>
      )}
      <FormError message={error} />
    </Dialog>
  );
}

// ── Add Activity to existing PAP Modal ───────────────────────────────────────
function AddActivityToPapModal({
  pap,
  onClose,
  onSuccess,
}: {
  pap: PapWithDetails;
  onClose: () => void;
  onSuccess: (newAct: PapActivity) => void;
}) {
  const [activityType, setActivityType] = useState<ActivityType>("monthly");
  const [month, setMonth] = useState<string>("January");
  const [quarter, setQuarter] = useState<string>("Q1");
  const [deliverable, setDeliverable] = useState("");
  const [startDate, setStartDate] = useState("");
  const [deadline, setDeadline] = useState("");
  const [responseRateFillable, setResponseRateFillable] = useState(false);
  const [ratingType, setRatingType] = useState<RatingType>({
    rate_ipcr: false,
    rate_field_awards: false,
    fa_category: null,
    fa_output: null,
    monitoring_only: false,
  });

  const { busy: loading, error, run, fail } = useSaveStatus();

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    const problem = dueDatesProblem(startDate, deadline) ?? ratingTypeProblem(ratingType);
    if (problem) return fail(problem);
    const res = await run(() => addActivityToPap({
      pap_id: pap.id,
      activity_type: activityType,
      month: activityType === "monthly" ? month : null,
      quarter: activityType === "quarterly" ? quarter : null,
      output_deliverable: deliverable.trim(),
      start_date: startDate,
      deadline,
      response_rate_fillable: responseRateFillable,
      ...ratingType,
    }), "Failed to add activity.");
    if (res?.data) onSuccess(res.data);
  }

  const inputCls = "w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-ink focus:outline-none focus:ring-2 focus:ring-accent/20 transition-all font-body";

  return (
    <Dialog
      title={`Add activity · ${pap.name}`}
      onClose={onClose}
      busy={loading}
      onSubmit={handleSave}
      footer={<DialogActions onCancel={onClose} busy={loading} label="Add activity" />}
    >
      {/* Frequency picker */}
      <div>
        <label className="block text-[10px] font-mono uppercase tracking-wider text-ink-700 mb-1">
          Activity Frequency <span className="text-warm">*</span>
        </label>
        <select
          value={activityType}
          onChange={(e) => setActivityType(e.target.value as ActivityType)}
          className={inputCls}
        >
          <option value="monthly">Monthly</option>
          <option value="quarterly">Quarterly</option>
          <option value="one-time">One-Time</option>
        </select>
      </div>

      {/* Month or Quarter */}
      {activityType === "monthly" && (
        <div>
          <label className="block text-[10px] font-mono uppercase tracking-wider text-ink-700 mb-1">
            Month <span className="text-warm">*</span>
          </label>
          <select value={month} onChange={(e) => setMonth(e.target.value)} className={inputCls}>
            {MONTHS.map((m) => <option key={m} value={m}>{m}</option>)}
          </select>
        </div>
      )}

      {activityType === "quarterly" && (
        <div>
          <label className="block text-[10px] font-mono uppercase tracking-wider text-ink-700 mb-1">
            Quarter <span className="text-warm">*</span>
          </label>
          <select value={quarter} onChange={(e) => setQuarter(e.target.value)} className={inputCls}>
            {QUARTERS.map((q) => <option key={q.id} value={q.id}>{q.label}</option>)}
          </select>
        </div>
      )}

      {/* Deliverable text */}
      <div>
        <label className="block text-[10px] font-mono uppercase tracking-wider text-ink-700 mb-1">
          Output / Deliverable <span className="text-warm">*</span>
        </label>
        <textarea
          value={deliverable}
          onChange={(e) => setDeliverable(e.target.value)}
          required
          rows={3}
          placeholder="e.g. 1st Week Status Report (10:00am)"
          className={`${inputCls} resize-none`}
        />
      </div>

      <DueDates start={startDate} end={deadline} onStart={setStartDate} onEnd={setDeadline} disabled={loading} />

      {/* Response Rate Toggle */}
      <div className="border border-border rounded-md p-3.5 bg-accent-50/20">
        <label className="flex items-start gap-3 cursor-pointer">
          <input
            type="checkbox"
            checked={responseRateFillable}
            onChange={(e) => setResponseRateFillable(e.target.checked)}
            className="mt-0.5 accent-accent w-4 h-4 cursor-pointer"
          />
          <div>
            <p className="text-xs font-semibold text-ink">Requires a response rate</p>
          </div>
        </label>
      </div>

      <RatingTypePicker value={ratingType} onChange={setRatingType} disabled={loading} />
      <FormError message={error} />
    </Dialog>
  );
}

// ── Edit Activity Modal ──────────────────────────────────────────────────────
function EditActivityModal({
  activity,
  onClose,
  onSuccess,
}: {
  activity: PapActivity;
  onClose: () => void;
  onSuccess: (updated: PapActivity) => void;
}) {
  const [activityType, setActivityType] = useState<ActivityType>(activity.activity_type);
  const [month, setMonth] = useState<string>(activity.month || "January");
  const [quarter, setQuarter] = useState<string>(activity.quarter || "Q1");
  const [deliverable, setDeliverable] = useState(activity.output_deliverable);
  const [startDate, setStartDate] = useState(activity.start_date || activity.deadline);
  const [deadline, setDeadline] = useState(activity.deadline);
  const [responseRateFillable, setResponseRateFillable] = useState(activity.response_rate_fillable);
  const [ratingType, setRatingType] = useState<RatingType>({
    rate_ipcr: !!activity.rate_ipcr,
    rate_field_awards: !!activity.rate_field_awards,
    fa_category: activity.fa_category ?? null,
    fa_output: activity.fa_output ?? null,
    monitoring_only: !!activity.monitoring_only,
  });

  const { busy: loading, error, run, fail } = useSaveStatus();

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    const problem = dueDatesProblem(startDate, deadline) ?? ratingTypeProblem(ratingType);
    if (problem) return fail(problem);
    const res = await run(() => updateActivity(activity.id, {
      activity_type: activityType,
      month: activityType === "monthly" ? month : null,
      quarter: activityType === "quarterly" ? quarter : null,
      output_deliverable: deliverable.trim(),
      start_date: startDate,
      deadline,
      response_rate_fillable: responseRateFillable,
      ...ratingType,
      fa_output: ratingType.fa_output ?? "",
    }), "Failed to update activity.");
    if (res) {
        onSuccess({
          ...activity,
          activity_type: activityType,
          month: activityType === "monthly" ? month : null,
          quarter: activityType === "quarterly" ? quarter : null,
          output_deliverable: deliverable.trim(),
          start_date: startDate,
          deadline,
          response_rate_fillable: responseRateFillable,
          ...ratingType,
        });
    }
  }

  const inputCls = "w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-ink focus:outline-none focus:ring-2 focus:ring-accent/20 transition-all font-body";

  return (
    <Dialog
      title="Edit activity"
      onClose={onClose}
      busy={loading}
      onSubmit={handleSave}
      footer={<DialogActions onCancel={onClose} busy={loading} label="Save changes" />}
    >
      <div>
        <label className="block text-[10px] font-mono uppercase tracking-wider text-ink-700 mb-1">
          Activity Frequency
        </label>
        <select
          value={activityType}
          onChange={(e) => setActivityType(e.target.value as ActivityType)}
          className={inputCls}
        >
          <option value="monthly">Monthly</option>
          <option value="quarterly">Quarterly</option>
          <option value="one-time">One-Time</option>
        </select>
      </div>

      {activityType === "monthly" && (
        <div>
          <label className="block text-[10px] font-mono uppercase tracking-wider text-ink-700 mb-1">
            Month
          </label>
          <select value={month} onChange={(e) => setMonth(e.target.value)} className={inputCls}>
            {MONTHS.map((m) => <option key={m} value={m}>{m}</option>)}
          </select>
        </div>
      )}

      {activityType === "quarterly" && (
        <div>
          <label className="block text-[10px] font-mono uppercase tracking-wider text-ink-700 mb-1">
            Quarter
          </label>
          <select value={quarter} onChange={(e) => setQuarter(e.target.value)} className={inputCls}>
            {QUARTERS.map((q) => <option key={q.id} value={q.id}>{q.label}</option>)}
          </select>
        </div>
      )}

      <div>
        <label className="block text-[10px] font-mono uppercase tracking-wider text-ink-700 mb-1">
          Output / Deliverable <span className="text-warm">*</span>
        </label>
        <textarea
          value={deliverable}
          onChange={(e) => setDeliverable(e.target.value)}
          required
          rows={3}
          className={`${inputCls} resize-none`}
        />
      </div>

      <DueDates start={startDate} end={deadline} onStart={setStartDate} onEnd={setDeadline} disabled={loading} />

      <div className="border border-border rounded-md p-3.5 bg-accent-50/20">
        <label className="flex items-start gap-3 cursor-pointer">
          <input
            type="checkbox"
            checked={responseRateFillable}
            onChange={(e) => setResponseRateFillable(e.target.checked)}
            className="mt-0.5 accent-accent w-4 h-4 cursor-pointer"
          />
          <div>
            <p className="text-xs font-semibold text-ink">Requires a response rate</p>
          </div>
        </label>
      </div>

      <RatingTypePicker value={ratingType} onChange={setRatingType} disabled={loading} />
      <FormError message={error} />
    </Dialog>
  );
}

// ── Service tabs and frequency tabs ─────────────────────────────────────────
const ALL_SERVICES = "__all";
const NO_SERVICE = "__none";
/** Tab order: the services SOCD works with most first. */
const SERVICE_TABS: { key: string; label: string }[] = [
  { key: "SOCIAL SECTOR STATISTICS SERVICE", label: "Social Sector" },
  { key: "ECONOMIC SECTOR STATISTICS SERVICE", label: "Economic Sector" },
  { key: "NATIONAL CENSUSES SERVICE", label: "Censuses" },
  { key: "MACROECONOMIC ACCOUNTS SERVICE", label: "Macroeconomic" },
  { key: "COMMUNITY BASED STATISTICS SERVICE", label: "Community-Based" },
  { key: NO_SERVICE, label: "No service" },
];
function serviceKey(service: string | null | undefined): string {
  return service && SERVICE_TABS.some((t) => t.key === service) ? service : NO_SERVICE;
}

type FreqId = "monthly" | "quarterly" | "one-time";
const FREQS: { id: FreqId; label: string; on: string }[] = [
  { id: "monthly", label: "Monthly", on: "bg-blue-50 text-blue-800" },
  { id: "quarterly", label: "Quarterly", on: "bg-purple-50 text-purple-800" },
  { id: "one-time", label: "One-time", on: "bg-amber-50 text-amber-800" },
];

// ── Edit PAP Modal (name, service and year) ────────────────────────────────
function EditPapModal({
  pap,
  onClose,
  onSuccess,
}: {
  pap: PapWithDetails;
  onClose: () => void;
  onSuccess: (newName: string, newService: string | null, newYear: number, newOffices: string | null) => void;
}) {
  const [name, setName] = useState(pap.name);
  const [service, setService] = useState(pap.service ?? "");
  const [papYear, setPapYear] = useState(pap.year);
  const [coverage, setCoverage] = useState<string[]>(papCoverage(pap));
  const yearOptions = [pap.year - 1, pap.year, pap.year + 1];
  const { busy: loading, error, run, fail } = useSaveStatus();

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    if (!coverage.some((o) => (PSO_OFFICES as readonly string[]).includes(o))) {
      return fail("Pick at least one province this PAP covers.");
    }
    const res = await run(
      () => updatePap(pap.id, name.trim(), service || null, papYear, coverage),
      "Failed to update the PAP."
    );
    if (res) onSuccess(name.trim(), service || null, papYear, res.data?.offices ?? null);
  }

  return (
    <Dialog
      title="Edit PAP"
      onClose={onClose}
      busy={loading}
      onSubmit={handleSave}
      size="sm"
      footer={<DialogActions onCancel={onClose} busy={loading} label="Save" />}
    >
      <div>
        <label className="block text-[10px] font-mono uppercase tracking-wider text-ink-400 mb-1">
          PAP Name
        </label>
        <input
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          required
          className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-ink focus:outline-none focus:ring-2 focus:ring-accent/20"
        />
      </div>
      <div>
        <label className="block text-[10px] font-mono uppercase tracking-wider text-ink-400 mb-1">
          Service
        </label>
        <select
          value={service}
          onChange={(e) => setService(e.target.value)}
          className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-ink focus:outline-none focus:ring-2 focus:ring-accent/20"
        >
          <option value="">— Not set —</option>
          {PAP_SERVICES.map((sv) => (
            <option key={sv} value={sv}>
              {sv}
            </option>
          ))}
        </select>
      </div>
      <div>
        <label className="block text-[10px] font-mono uppercase tracking-wider text-ink-400 mb-1">
          Year
        </label>
        <select
          value={papYear}
          onChange={(e) => setPapYear(Number(e.target.value))}
          className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-ink focus:outline-none focus:ring-2 focus:ring-accent/20"
        >
          {yearOptions.map((y) => (
            <option key={y} value={y}>
              {y}
            </option>
          ))}
        </select>
        {papYear !== pap.year && (
          <p className="mt-1 text-[11px] text-amber-700">
            This moves the PAP, with its activities and submissions, to {papYear}.
          </p>
        )}
      </div>
      <CoveragePicker value={coverage} onChange={setCoverage} />
      <FormError message={error} />
    </Dialog>
  );
}

// ── Import Activities Modal ──────────────────────────────────────────────────
interface ParsedActivityItem extends RatingType {
  pap_name: string;
  activity_type: ActivityType;
  quarter: string | null;
  month: string | null;
  output_deliverable: string;
  start_date: string;
  deadline: string;
  response_rate_fillable: boolean;
  round_weight: number | null;
  survey_domain: SurveyDomain | null;
  isValid: boolean;
  errors: string[];
}

/** Same PAP-name matching as the API: ignores case and extra spaces. */
function papKey(name: string) {
  return name.split(/\s+/).filter(Boolean).join(" ").toLowerCase();
}

function isYes(value: unknown) {
  return ["yes", "true", "1", "y"].includes(String(value ?? "").trim().toLowerCase());
}

/** Reads one spreadsheet row. With papKeys, the row must name one of those PAPs. */
function parseActivityRow(row: Record<string, unknown>, papKeys?: Set<string>): ParsedActivityItem {
  const getVal = (keys: string[]): unknown => {
    for (const k of keys) {
      const foundKey = Object.keys(row).find((rk) => rk.trim().toLowerCase() === k.toLowerCase());
      if (foundKey && row[foundKey] !== undefined && row[foundKey] !== null && String(row[foundKey]).trim() !== "") {
        return row[foundKey];
      }
    }
    return "";
  };

  const rawPap = String(getVal(["PAP", "PAP Name", "Project", "Program"])).trim();
  const rawFreq = String(getVal(["Activity Frequency", "Frequency", "Type", "Activity Type"])).trim().toLowerCase();
  const rawMonth = String(getVal(["Month", "Month Name", "Period Month"])).trim();
  const rawQuarter = String(getVal(["Quarter", "Quarter Name", "Period Quarter"])).trim();
  const rawOutput = String(getVal(["Output / Deliverable", "Output/Deliverable", "Deliverable", "Output", "Activity", "Activity Name", "Title"])).trim();
  const rawStart = getVal(["Start Date", "Due Start Date", "Start"]);
  const rawDeadline = getVal(["End Date", "Due End Date", "Deadline", "Deadline Date", "Due Date", "Due", "End"]);
  const rawResp = getVal(["Requires Response Rate", "Response Rate", "Response Rate Required", "Response Rate (Yes/No)", "Response Rate (%)"]);
  const rawIpcr = getVal(["IPCR", "For IPCR", "IPCR Rating"]);
  const rawFa = getVal(["Field Awards", "For Field Awards", "Field Awards Rating", "FA"]);
  const rawCategory = String(getVal(["Field Awards Category", "FA Category", "Category"])).trim();
  const rawOutputTag = String(getVal(["FA Output", "Field Awards Output", "Output Type", "NR/DF"])).trim();
  const rawMonitoring = getVal(["Monitoring Only", "Monitoring"]);

  const parsedDeadline = parseExcelDate(rawDeadline);
  const parsedStart = parseExcelDate(rawStart);

  let activityType: ActivityType = "monthly";
  let month: string | null = null;
  let quarter: string | null = null;

  if (rawFreq.includes("quarter") || (!rawFreq && rawQuarter)) {
    activityType = "quarterly";
    const qUpper = rawQuarter.toUpperCase();
    if (qUpper.includes("1") || qUpper === "Q1") quarter = "Q1";
    else if (qUpper.includes("2") || qUpper === "Q2") quarter = "Q2";
    else if (qUpper.includes("3") || qUpper === "Q3") quarter = "Q3";
    else if (qUpper.includes("4") || qUpper === "Q4") quarter = "Q4";
    else quarter = rawQuarter || "Q1";
  } else if (rawFreq.includes("one") || rawFreq.includes("time") || (!rawFreq && !rawMonth && !rawQuarter)) {
    activityType = "one-time";
  } else {
    activityType = "monthly";
    const matchedMonth = MONTHS.find((m) => m.toLowerCase() === rawMonth.toLowerCase());
    month = matchedMonth || rawMonth || (parsedDeadline && parsedDeadline.includes("-") ? MONTHS[parseInt(parsedDeadline.split("-")[1], 10) - 1] : "January");
  }

  const monitoringOnly = isYes(rawMonitoring);
  const rateFieldAwards = isYes(rawFa) || (!rawFa && !!rawCategory);
  const category = rateFieldAwards ? matchFaCategory(rawCategory) : null;
  const faOutput =
    category === "Household" ? matchFaOutput(rawOutputTag) : category === "Establishment" ? matchEstOutput(rawOutputTag) : null;

  const errs: string[] = [];
  if (papKeys) {
    if (!rawPap) errs.push("Missing PAP");
    else if (!papKeys.has(papKey(rawPap))) errs.push(`No PAP named "${rawPap}" this year`);
  }
  if (!rawOutput) errs.push("Missing deliverable");
  const isIso = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d);
  if (!parsedStart || !isIso(parsedStart)) errs.push(rawStart ? "Invalid start date" : "Missing start date");
  if (!parsedDeadline || !isIso(parsedDeadline)) errs.push(rawDeadline ? "Invalid end date" : "Missing end date");
  if (isIso(parsedStart) && isIso(parsedDeadline) && parsedStart > parsedDeadline) errs.push("Start date is after the end date");
  if (rateFieldAwards && !category) {
    errs.push(rawCategory ? `Unknown Field Awards category "${rawCategory}"` : "Missing Field Awards category");
  }
  if ((category === "Household" || category === "Establishment") && rawOutputTag && !faOutput) {
    errs.push(`Unknown FA Output "${rawOutputTag}" for ${category}`);
  }
  if (rawOutputTag && category !== "Household" && category !== "Establishment") {
    errs.push("FA Output is only for Field Awards Household or Establishment");
  }
  if (monitoringOnly && (rateFieldAwards || isYes(rawIpcr))) errs.push("Monitoring Only can't be combined with IPCR or Field Awards");

  return {
    pap_name: rawPap,
    activity_type: activityType,
    quarter,
    month,
    output_deliverable: rawOutput,
    start_date: parsedStart,
    deadline: parsedDeadline,
    response_rate_fillable: isYes(rawResp),
    rate_ipcr: isYes(rawIpcr),
    rate_field_awards: rateFieldAwards,
    fa_category: category,
    fa_output: faOutput,
    monitoring_only: monitoringOnly,
    // Weights are set per PAP in Rating Settings; old Round Weight / Survey Domain columns are ignored.
    round_weight: null,
    survey_domain: null,
    isValid: errs.length === 0,
    errors: errs,
  };
}

/** The activity import: empty → reading → ready(items) → importing → (closes) | failed(message). */
type ImportStep =
  | { step: "empty" }
  | { step: "reading"; file: File }
  | { step: "ready"; file: File; items: ParsedActivityItem[] }
  | { step: "importing"; file: File; items: ParsedActivityItem[] }
  | { step: "failed"; file: File; items: ParsedActivityItem[]; message: string };

/** Where the import goes: one PAP, or the whole year with a PAP named on each row. */
type ImportTarget = { kind: "pap"; pap: PapWithDetails } | { kind: "year"; year: number; papNames: string[] };

function ImportActivitiesModal({
  target,
  onClose,
  onPapImported,
  onYearImported,
}: {
  target: ImportTarget;
  onClose: () => void;
  onPapImported?: (newActivities: PapActivity[]) => void;
  onYearImported?: (count: number, papCount: number) => void;
}) {
  const [state, setState] = useState<ImportStep>({ step: "empty" });
  const fileInputRef = useRef<HTMLInputElement>(null);
  const forYear = target.kind === "year";

  function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const selected = e.target.files?.[0];
    if (!selected) return;
    setState({ step: "reading", file: selected });

    const reader = new FileReader();
    reader.onload = (evt) => {
      try {
        const buffer = evt.target?.result as ArrayBuffer;
        const wb = XLSX.read(buffer, { type: "array" });
        const sheetName = wb.SheetNames.find((s) => s.toLowerCase().includes("activit")) || wb.SheetNames[0];
        const ws = wb.Sheets[sheetName];
        if (!ws) throw new Error("No readable worksheet found in the Excel file.");

        const rawRows: Record<string, unknown>[] = XLSX.utils.sheet_to_json(ws, { defval: "" });
        if (rawRows.length === 0) {
          throw new Error("The worksheet appears to be empty. Please fill in the template with activities.");
        }

        const papKeys = forYear ? new Set(target.papNames.map(papKey)) : undefined;
        const items = rawRows
          .map((row) => parseActivityRow(row, papKeys))
          .filter((it) => it.output_deliverable || it.deadline);
        if (items.length === 0) {
          throw new Error("No valid activity rows found in the file.");
        }
        setState({ step: "ready", file: selected, items });
      } catch (err: any) {
        setState({ step: "failed", file: selected, items: [], message: err.message || "Failed to parse Excel file." });
      }
    };
    reader.onerror = () => setState({ step: "failed", file: selected, items: [], message: "Could not read the file." });
    reader.readAsArrayBuffer(selected);
  }

  async function handleImport() {
    if (state.step !== "ready" && state.step !== "failed") return;
    const { file, items } = state;
    const valid = items.filter((it) => it.isValid);
    if (valid.length === 0) {
      setState({ step: "failed", file, items, message: "Please fix errors in the file before importing." });
      return;
    }

    const toSave = (a: ParsedActivityItem): ImportActivityItem => ({
      activity_type: a.activity_type,
      quarter: a.quarter,
      month: a.month,
      output_deliverable: a.output_deliverable,
      start_date: a.start_date,
      deadline: a.deadline,
      response_rate_fillable: a.response_rate_fillable,
      rate_ipcr: a.rate_ipcr,
      rate_field_awards: a.rate_field_awards,
      fa_category: a.fa_category,
      fa_output: a.fa_output,
      monitoring_only: a.monitoring_only,
      round_weight: a.round_weight,
      survey_domain: a.survey_domain,
    });

    setState({ step: "importing", file, items });
    try {
      if (target.kind === "pap") {
        const res = await addActivitiesBulk(target.pap.id, valid.map(toSave));
        // Done: the dialog closes and the new activities appear in the list.
        if (res.success && res.data) onPapImported?.(res.data);
        else setState({ step: "failed", file, items, message: res.error || "Failed to import activities." });
      } else {
        const res = await importActivitiesForYear(
          target.year,
          valid.map((a) => ({ ...toSave(a), pap_name: a.pap_name }))
        );
        if (res.success) onYearImported?.(res.count ?? valid.length, res.paps ?? 0);
        else setState({ step: "failed", file, items, message: res.error || "Failed to import activities." });
      }
    } catch (err: any) {
      setState({ step: "failed", file, items, message: err?.message || "Failed to import activities." });
    }
  }

  const file = state.step === "empty" ? null : state.file;
  const parsedItems = state.step === "ready" || state.step === "importing" || state.step === "failed" ? state.items : [];
  const importing = state.step === "importing";
  const validCount = parsedItems.filter((i) => i.isValid).length;
  const invalidCount = parsedItems.length - validCount;

  return (
    <Dialog
      title={forYear ? `Import activities for ${target.year}` : `Import activities · ${target.pap.name}`}
      onClose={onClose}
      busy={importing}
      size="lg"
      footer={
        <DialogActions
          onCancel={onClose}
          busy={importing}
          busyLabel="Importing…"
          label={validCount > 0 ? `Import ${validCount} ${validCount === 1 ? "activity" : "activities"}` : "Import"}
          disabled={validCount === 0 || state.step === "reading"}
          onConfirm={handleImport}
        />
      }
    >
      {forYear && (
        <p className="text-xs text-ink-400">
          Each row needs a PAP column with the name of one of the {target.papNames.length} PAPs in {target.year}. Rows with
          problems are skipped; the rest go in together.
        </p>
      )}
      <div
        onClick={() => !importing && fileInputRef.current?.click()}
        className={`border-2 border-dashed rounded-xl p-6 text-center cursor-pointer transition-colors ${
          file ? "border-accent bg-accent-50/10" : "border-border hover:border-accent/60 hover:bg-ink/[0.01]"
        }`}
      >
        <input
          ref={fileInputRef}
          type="file"
          accept=".xlsx, .xls, .csv"
          onChange={handleFileChange}
          disabled={importing}
          className="hidden"
        />
        {state.step === "reading" ? (
          <Loader2 size={32} className="mx-auto mb-2 animate-spin text-accent" />
        ) : (
          <FileSpreadsheet size={32} className={`mx-auto mb-2 ${file ? "text-accent" : "text-ink-400/40"}`} />
        )}
        <p className="text-xs font-semibold text-ink">{file ? file.name : "Choose an Excel or CSV file"}</p>
      </div>

      <button
        type="button"
        onClick={() =>
          forYear
            ? downloadActivityTemplate({ year: target.year, papNames: target.papNames })
            : downloadActivityTemplate()
        }
        className="inline-flex items-center gap-1.5 text-[11px] font-mono text-ink-400 hover:text-accent transition-colors cursor-pointer"
      >
        <Download size={12} /> Download {forYear ? `${target.year} ` : ""}template
      </button>

      <FormError message={state.step === "failed" ? state.message : null} />

      {/* Parsed Preview Table */}
      {parsedItems.length > 0 && (
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="font-mono text-xs font-bold text-ink">
              Preview ({parsedItems.length} activities found)
            </span>
            <div className="flex items-center gap-2 text-[10px] font-mono">
              <span className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 font-semibold border border-emerald-200">
                {validCount} ready
              </span>
              {invalidCount > 0 && (
                <span className="px-2 py-0.5 rounded bg-red-50 text-red-700 font-semibold border border-red-200">
                  {invalidCount} with problems
                </span>
              )}
            </div>
          </div>

          <div className="max-h-72 overflow-y-auto border border-border rounded-lg divide-y divide-border/60 bg-surface text-xs">
            {parsedItems.map((item, idx) => (
              <div
                key={idx}
                className={`p-2.5 flex items-start justify-between gap-3 ${
                  !item.isValid ? "bg-red-50/40" : "hover:bg-ink/[0.01]"
                }`}
              >
                <div className="flex-1 min-w-0">
                  {forYear && item.pap_name && (
                    <p className="text-[10px] font-mono text-ink-400 truncate mb-0.5">{item.pap_name}</p>
                  )}
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={`text-[9px] font-mono uppercase px-1.5 py-0.5 rounded font-semibold ${
                      item.activity_type === "monthly" ? "bg-blue-100 text-blue-800" :
                      item.activity_type === "quarterly" ? "bg-purple-100 text-purple-800" :
                      "bg-amber-100 text-amber-800"
                    }`}>
                      {item.activity_type}
                    </span>
                    {(item.month || item.quarter) && (
                      <span className="text-[10px] font-mono text-ink-500 font-medium">
                        {item.activity_type === "monthly" ? item.month : item.quarter}
                      </span>
                    )}
                    <span className="text-[10px] font-mono text-ink-400">
                      Due: {fmtDateRange(item.start_date, item.deadline)}
                    </span>
                    {!!item.response_rate_fillable && (
                      <span className="text-[9px] font-mono text-accent-600 bg-accent-50 px-1 py-0.5 rounded border border-accent/20">
                        Rate Required
                      </span>
                    )}
                    <RatingTypeBadges value={item} />
                  </div>
                  <p className="text-ink font-medium mt-1 leading-snug">{item.output_deliverable || "<Missing Output Name>"}</p>
                  {item.errors.length > 0 && (
                    <p className="text-[10px] text-red-600 font-mono mt-0.5">
                      ⚠️ {item.errors.join(", ")}
                    </p>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </Dialog>
  );
}

// ── Main PAP Configuration Client ───────────────────────────────────────────

/** The one dialog this page can have open at a time. */
type PapDialog =
  | null
  | { kind: "addPap" }
  | { kind: "editPap"; pap: PapWithDetails }
  | { kind: "addActivity"; pap: PapWithDetails }
  | { kind: "editActivity"; activity: PapActivity }
  | { kind: "focal"; pap: PapWithDetails }
  | { kind: "import"; pap: PapWithDetails }
  | { kind: "importYear" }
  | { kind: "deletePap"; pap: PapWithDetails }
  | { kind: "deleteActivity"; activity: PapActivity; papName: string }
  | { kind: "copy"; fromYear: number; toYear: number; sourcePaps: Pap[]; targetPaps: Pap[] };
export default function PapConfigClient({ year, initialPaps, userRole, initialFocal, staff, locked }: Props) {
  const [copying, setCopying] = useState(false);

  // Load both years' PAPs, then open the dialog to pick which ones to copy.
  async function handleCopy(fromYear: number, toYear: number) {
    setCopying(true);
    try {
      const [sourcePaps, targetPaps] = await Promise.all([getPapsForYear(fromYear), getPapsForYear(toYear)]);
      setDialog({ kind: "copy", fromYear, toYear, sourcePaps, targetPaps });
    } catch {
      setPageError(`Could not load the ${fromYear} and ${toYear} PAPs. Please try again.`);
    } finally {
      setCopying(false);
    }
  }

  const [paps, setPaps] = useState<PapWithDetails[]>(initialPaps);
  const [focal, setFocal] = useState<FocalAssignment[]>(initialFocal);
  const [dialog, setDialog] = useState<PapDialog>(null);
  const close = () => setDialog(null);
  // PAPs start closed. Which ones are open (and the service tab) is remembered in this
  // browser per year, so coming back to the page keeps your place.
  const viewKey = `pap-config-view-${year}`;
  const [expandedPaps, setExpandedPaps] = useState<Record<string, boolean>>({});
  const [serviceTab, setServiceTab] = useState<string>(ALL_SERVICES);
  const [query, setQuery] = useState("");
  // The frequency shown inside each opened PAP (Monthly / Quarterly / One-time).
  const [freqTab, setFreqTab] = useState<Record<string, FreqId>>({});
  const moreRef = useRef<HTMLDetailsElement>(null);

  useEffect(() => {
    try {
      const saved = JSON.parse(window.localStorage.getItem(viewKey) ?? "null");
      if (saved && typeof saved === "object") {
        if (saved.open && typeof saved.open === "object") setExpandedPaps(saved.open);
        if (typeof saved.tab === "string") setServiceTab(saved.tab);
      }
    } catch {
      // Storage can be unavailable (private mode); the page just starts closed.
    }
    return undefined;
  }, [viewKey]);

  function remember(open: Record<string, boolean>, tab: string) {
    try {
      window.localStorage.setItem(viewKey, JSON.stringify({ open, tab }));
    } catch {
      // Nothing to do: remembering is only a convenience.
    }
  }

  function chooseTab(tab: string) {
    setServiceTab(tab);
    remember(expandedPaps, tab);
  }

  function setAllExpanded(ids: string[], open: boolean) {
    setExpandedPaps((prev) => {
      const next = { ...prev };
      ids.forEach((id) => {
        if (open) next[id] = true;
        else delete next[id];
      });
      remember(next, serviceTab);
      return next;
    });
  }

  const [pageError, setPageError] = useState<string | null>(null);
  const [pageNotice, setPageNotice] = useState<string | null>(null);

  function toggleExpand(id: string) {
    setExpandedPaps((prev) => {
      const next = { ...prev };
      if (next[id]) delete next[id];
      else next[id] = true;
      remember(next, serviceTab);
      return next;
    });
  }

  // Service tabs with their PAP counts, and the PAPs shown under the current tab and search.
  const serviceCounts = useMemo(() => {
    const counts: Record<string, number> = { [ALL_SERVICES]: paps.length };
    for (const p of paps) {
      const key = serviceKey(p.service);
      counts[key] = (counts[key] ?? 0) + 1;
    }
    return counts;
  }, [paps]);
  const activeTab = serviceTab === ALL_SERVICES || serviceCounts[serviceTab] ? serviceTab : ALL_SERVICES;
  const needle = query.trim().toLowerCase();
  const visiblePaps = paps.filter(
    (p) =>
      (activeTab === ALL_SERVICES || serviceKey(p.service) === activeTab) &&
      (!needle || p.name.toLowerCase().includes(needle))
  );
  // Under "All", PAPs are grouped by service in the tab order; otherwise one group.
  const groups: { key: string; label: string | null; paps: PapWithDetails[] }[] =
    activeTab === ALL_SERVICES
      ? SERVICE_TABS.map((t) => ({
          key: t.key,
          label: t.label,
          paps: visiblePaps.filter((p) => serviceKey(p.service) === t.key),
        })).filter((g) => g.paps.length > 0)
      : [{ key: activeTab, label: null, paps: visiblePaps }];
  const visibleIds = visiblePaps.map((p) => p.id);
  const anyOpen = visibleIds.some((id) => expandedPaps[id]);

  // Deleting opens a guarded dialog: read what is lost, tick the statements, type "DELETE <name>".
  function handleDeletePap(id: string) {
    const pap = paps.find((p) => p.id === id);
    if (pap) setDialog({ kind: "deletePap", pap });
  }

  function handleDeleteActivity(actId: string, papId: string) {
    const pap = paps.find((p) => p.id === papId);
    const activity = pap?.activities.find((a) => a.id === actId);
    if (pap && activity) setDialog({ kind: "deleteActivity", activity, papName: pap.name });
  }

  /**
   * Save a new order for one period's deliverables. `groupIds` is that period's
   * activities in their new order; the PAP's other activities keep their places.
   * The list updates at once and goes back if saving fails.
   */
  async function handleReorder(papId: string, groupIds: string[]) {
    const pap = paps.find((p) => p.id === papId);
    if (!pap) return;
    const inGroup = new Set(groupIds);
    const byId = new Map(pap.activities.map((a) => [a.id, a]));
    let next = 0;
    const reordered = pap.activities.map((a) => (inGroup.has(a.id) ? byId.get(groupIds[next++])! : a));
    const previous = pap.activities;
    setPaps((prev) => prev.map((p) => (p.id === papId ? { ...p, activities: reordered } : p)));
    const res = await reorderActivities(papId, reordered.map((a) => a.id));
    if (!res.success) {
      setPaps((prev) => prev.map((p) => (p.id === papId ? { ...p, activities: previous } : p)));
      setPageError(res.error || "Could not save the new order. Please try again.");
    }
  }

  return (
    <div className="space-y-6">
      {/* Toolbar: Add PAP, plus the less frequent actions under More */}
      <div className="flex flex-wrap items-center justify-end gap-3">
        <details ref={moreRef} className="relative">
          <summary
            className="list-none [&::-webkit-details-marker]:hidden flex items-center gap-1.5 px-3.5 py-2 border border-border hover:border-accent/50 hover:text-accent bg-surface text-ink text-xs font-mono rounded-md transition-colors cursor-pointer"
            title="Copy, template and import"
          >
            {copying ? <Loader2 size={15} className="animate-spin" /> : <Ellipsis size={15} />}
            <span>More</span>
          </summary>
          <div className="absolute right-0 z-30 mt-1 w-64 rounded-lg border border-border bg-surface p-1 shadow-lg">
            {paps.length > 0 && (
              <button
                onClick={() => {
                  moreRef.current?.removeAttribute("open");
                  handleCopy(year, year + 1);
                }}
                disabled={copying}
                className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-left text-xs font-mono text-ink hover:bg-ink/[0.04] cursor-pointer disabled:opacity-60"
                title={`Copy these PAPs, their activities and focal persons into ${year + 1}`}
              >
                <Copy size={14} /> Copy PAPs to {year + 1}
              </button>
            )}
            <button
              onClick={() => {
                moreRef.current?.removeAttribute("open");
                downloadActivityTemplate({ year, papNames: paps.map((p) => p.name) });
              }}
              className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-left text-xs font-mono text-ink hover:bg-ink/[0.04] cursor-pointer"
              title={`Excel template for importing activities into any ${year} PAP, with a PAP column`}
            >
              <FileSpreadsheet size={14} className="text-emerald-600" /> Download {year} template
            </button>
            {paps.some((p) => p.activities.length > 0) && (
              <button
                onClick={() => {
                  moreRef.current?.removeAttribute("open");
                  downloadYearActivities(year, paps);
                }}
                className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-left text-xs font-mono text-ink hover:bg-ink/[0.04] cursor-pointer"
                title={`All ${year} activities in the import template's layout: edit and import them again`}
              >
                <Download size={14} className="text-emerald-600" /> Export {year} activities
              </button>
            )}
            {paps.length > 0 && (
              <button
                onClick={() => {
                  moreRef.current?.removeAttribute("open");
                  setDialog({ kind: "importYear" });
                }}
                className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-left text-xs font-mono text-ink hover:bg-ink/[0.04] cursor-pointer"
                title={`Import activities for several ${year} PAPs from one Excel file`}
              >
                <Upload size={14} className="text-emerald-600" /> Import activities for {year}
              </button>
            )}
          </div>
        </details>
        <button
          onClick={() => setDialog({ kind: "addPap" })}
          className="flex items-center gap-2 px-4 py-2 bg-accent hover:bg-accent-600 text-white text-sm font-mono rounded-md transition-colors cursor-pointer shadow-sm"
        >
          <Plus size={15} />
          Add PAP
        </button>
      </div>

      {/* Service tabs, search, expand/collapse all */}
      {paps.length > 0 && (
        <div className="space-y-3">
          <div role="tablist" aria-label="Service" className="flex flex-wrap gap-x-1 border-b border-border">
            {[{ key: ALL_SERVICES, label: "All" }, ...SERVICE_TABS].map((t) => {
              const count = serviceCounts[t.key] ?? 0;
              if (t.key === NO_SERVICE && count === 0) return null;
              const selected = activeTab === t.key;
              return (
                <button
                  key={t.key}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  onClick={() => chooseTab(t.key)}
                  className={`-mb-px border-b-2 px-3 py-2 text-sm transition-colors cursor-pointer ${
                    selected ? "border-accent text-accent font-medium" : "border-transparent text-ink-400 hover:text-ink"
                  } ${t.key === NO_SERVICE ? "text-amber-700" : ""}`}
                >
                  {t.label}
                  <span className="ml-1.5 font-mono text-[11px] text-ink-400">{count}</span>
                </button>
              );
            })}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <label className="relative block w-full sm:w-72">
              <Search size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-400" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search PAPs (e.g. LFS, ASPBI)"
                aria-label="Search PAPs by name"
                className="w-full rounded-md border border-border bg-surface py-1.5 pl-8 pr-3 text-sm text-ink focus:outline-none focus:ring-2 focus:ring-accent/20"
              />
            </label>
            {visibleIds.length > 0 && (
              <button
                type="button"
                onClick={() => setAllExpanded(visibleIds, !anyOpen)}
                className="flex items-center gap-1.5 text-xs font-mono text-ink-400 hover:text-accent cursor-pointer"
              >
                {anyOpen ? <ChevronsDownUp size={14} /> : <ChevronsUpDown size={14} />}
                {anyOpen ? "Collapse all" : "Expand all"}
              </button>
            )}
          </div>
        </div>
      )}

      {pageError && (
        <div className="flex items-start gap-2 bg-red-50 border border-red-200 text-red-700 text-xs p-3 rounded-lg">
          <AlertCircle size={14} className="shrink-0 mt-0.5" />
          <span>{pageError}</span>
        </div>
      )}

      {locked && (
        <div role="status" className="flex items-start gap-2 bg-amber-50 border border-amber-200 text-amber-800 text-xs p-3 rounded-lg">
          <AlertCircle size={14} className="shrink-0 mt-0.5" />
          <span>
            {year} is locked, so its PAPs and activities can&apos;t be added, changed or deleted. Focal persons and the
            order of activities can still change. RSSO or SuperAdmin can unlock it on PAP Monitoring.
          </span>
        </div>
      )}

      {pageNotice && (
        <div role="status" className="flex items-start gap-2 bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs p-3 rounded-lg">
          <Check size={14} className="shrink-0 mt-0.5" />
          <span className="flex-1">{pageNotice}</span>
          <button type="button" onClick={() => setPageNotice(null)} className="text-emerald-700 hover:text-emerald-900" aria-label="Dismiss">
            <X size={13} />
          </button>
        </div>
      )}

      {/* PAP List */}
      {paps.length === 0 ? (
        <div className="tick-corners border border-border rounded-xl bg-surface p-16 text-center">
          <Settings2 size={36} className="mx-auto text-ink-400/30 mb-4" />
          <h3 className="font-display font-semibold text-base text-ink">No PAPs for {year} yet</h3>
          <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
            <button
              onClick={() => setDialog({ kind: "addPap" })}
              className="inline-flex items-center gap-2 px-4 py-2 bg-accent hover:bg-accent-600 text-white text-sm font-mono rounded-md transition-colors cursor-pointer"
            >
              <Plus size={14} /> Add First PAP
            </button>
            <button
              onClick={() => handleCopy(year - 1, year)}
              disabled={copying}
              className="inline-flex items-center gap-2 px-4 py-2 border border-border hover:border-accent/50 hover:text-accent bg-surface text-ink text-sm font-mono rounded-md transition-colors cursor-pointer disabled:opacity-60"
            >
              {copying ? <Loader2 size={14} className="animate-spin" /> : <Copy size={14} />} Copy from {year - 1}
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-6">
          {visiblePaps.length === 0 && (
            <div className="rounded-xl border border-dashed border-border bg-surface px-5 py-10 text-center text-sm text-ink-400">
              {needle ? <>No PAPs match &ldquo;{query.trim()}&rdquo; here.</> : <>No PAPs under this service.</>}{" "}
              <button
                type="button"
                onClick={() => {
                  setQuery("");
                  chooseTab(ALL_SERVICES);
                }}
                className="text-accent hover:underline cursor-pointer"
              >
                Show all PAPs
              </button>
            </div>
          )}
          {groups.map((group) => (
          <section key={group.key} className="space-y-3">
            {group.label && (
              <h2 className="flex items-center gap-2 font-mono text-[10px] uppercase tracking-widest text-ink-400">
                {group.label}
                <span className="text-ink-400/70">· {group.paps.length}</span>
              </h2>
            )}
          {group.paps.map((pap) => {
            const isExpanded = !!expandedPaps[pap.id];
            const monthlyCount = pap.activities.filter((a) => a.activity_type === "monthly").length;
            const quarterlyCount = pap.activities.filter((a) => a.activity_type === "quarterly").length;
            const oneTimeCount = pap.activities.filter((a) => a.activity_type === "one-time").length;

            // One frequency at a time: the one picked, else the first that has deliverables.
            const freqs = FREQS.filter((f) =>
              f.id === "monthly" ? monthlyCount > 0 : f.id === "quarterly" ? quarterlyCount > 0 : oneTimeCount > 0
            );
            const activeFreq: FreqId | undefined = freqs.some((f) => f.id === freqTab[pap.id])
              ? freqTab[pap.id]
              : freqs[0]?.id;
            const isMonthlyOpen = activeFreq === "monthly";
            const isQuarterlyOpen = activeFreq === "quarterly";
            const isOneTimeOpen = activeFreq === "one-time";

            return (
              <div
                key={pap.id}
                className="bg-surface border border-border rounded-xl overflow-hidden shadow-sm transition-all"
              >
                {/* PAP Card Header */}
                <div className={`p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4 bg-surface ${isExpanded ? "border-b border-border/60" : ""}`}>
                  <div className="flex items-center gap-3 flex-1 min-w-[260px]">
                    <button
                      type="button"
                      onClick={() => toggleExpand(pap.id)}
                      className="p-1 rounded text-ink-400 hover:text-ink transition-colors cursor-pointer"
                      title={isExpanded ? "Collapse" : "Expand"}
                    >
                      {isExpanded ? <ChevronDown size={18} /> : <ChevronRight size={18} />}
                    </button>
                    <div>
                      <p
                        className={`font-mono text-[9px] uppercase tracking-widest mb-0.5 ${
                          pap.service ? "text-accent" : "text-amber-700"
                        }`}
                      >
                        {pap.service ?? "No service"}
                      </p>
                      <div className="flex items-center gap-2">
                        <h3 className="font-display font-semibold text-base text-ink">
                          <button
                            type="button"
                            onClick={() => toggleExpand(pap.id)}
                            aria-expanded={isExpanded}
                            className="text-left hover:text-accent transition-colors cursor-pointer"
                          >
                            {pap.name}
                          </button>
                        </h3>
                        <button
                          onClick={() => setDialog({ kind: "editPap", pap })}
                          className="p-1 text-ink-400/60 hover:text-ink transition-colors"
                          title="Edit PAP name and service"
                        >
                          <Edit2 size={12} />
                        </button>
                      </div>
                      <div className="flex items-center gap-2 mt-1">
                        {monthlyCount > 0 && (
                          <span className="text-[9px] font-mono font-semibold px-2 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200/60">
                            Monthly ({monthlyCount})
                          </span>
                        )}
                        {quarterlyCount > 0 && (
                          <span className="text-[9px] font-mono font-semibold px-2 py-0.5 rounded bg-purple-50 text-purple-700 border border-purple-200/60">
                            Quarterly ({quarterlyCount})
                          </span>
                        )}
                        {oneTimeCount > 0 && (
                          <span className="text-[9px] font-mono font-semibold px-2 py-0.5 rounded bg-amber-50 text-amber-700 border border-amber-200/60">
                            One-Time ({oneTimeCount})
                          </span>
                        )}
                        <span className="text-[10px] font-mono text-ink-400 ml-1">
                          • {pap.activities.length} total deliverable{pap.activities.length !== 1 ? "s" : ""}
                        </span>
                        {(() => {
                          // Provinces and domains (Davao City) the PAP covers: each has its own focal person.
                          const provinces = papCoverage(pap);
                          const assigned = focal.filter(
                            (f) => f.pap_id === pap.id && f.focal_id && provinces.includes(f.office)
                          ).length;
                          const hasRegional = focal.some(
                            (f) => f.pap_id === pap.id && f.focal_id && f.office === REGIONAL_FOCAL
                          );
                          const complete = assigned === provinces.length && hasRegional;
                          return (
                            <span
                              className={`text-[9px] font-mono font-semibold px-2 py-0.5 rounded border ml-1 ${
                                complete
                                  ? "bg-emerald-50 text-emerald-700 border-emerald-200/60"
                                  : "bg-ink/[0.03] text-ink-400 border-border"
                              }`}
                              title={`Regional focal person ${hasRegional ? "set" : "not set"}; provinces with a focal person: ${assigned} of ${provinces.length}`}
                            >
                              Focal {hasRegional ? "R ✓ · " : "R – · "}{assigned}/{provinces.length}
                            </span>
                          );
                        })()}
                      </div>
                    </div>
                  </div>

                  {/* Actions */}
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => setDialog({ kind: "focal", pap })}
                      className="flex items-center gap-1.5 text-xs font-mono font-semibold text-ink bg-surface border border-border hover:border-accent/50 hover:text-accent px-3 py-1.5 rounded-md transition-all cursor-pointer"
                      title={`Assign focal persons for ${pap.name}`}
                    >
                      <UserCheck size={13} /> Focal Persons
                    </button>
                    <button
                      onClick={() => setDialog({ kind: "import", pap })}
                      className="flex items-center gap-1.5 text-xs font-mono font-semibold text-emerald-700 bg-emerald-50 border border-emerald-300/80 hover:bg-emerald-100/80 px-3 py-1.5 rounded-md transition-all cursor-pointer shadow-2xs"
                      title={`Import activities from Excel (.xlsx) into ${pap.name}`}
                    >
                      <Upload size={13} className="text-emerald-600" /> Import
                    </button>
                    <button
                      onClick={() => setDialog({ kind: "addActivity", pap })}
                      className="flex items-center gap-1.5 text-xs font-mono font-semibold text-accent bg-accent-50 border border-accent/30 hover:bg-accent-100 px-3 py-1.5 rounded-md transition-all cursor-pointer"
                    >
                      <Plus size={13} /> Add Activity
                    </button>
                    <a
                      href={`/monitoring/${pap.id}`}
                      className="flex items-center gap-1.5 text-xs text-ink-400 hover:text-ink font-mono border border-border px-3 py-1.5 rounded-md transition-all"
                    >
                      Monitoring <ChevronRight size={12} />
                    </a>
                    <button
                      onClick={() => handleDeletePap(pap.id)}
                      className="p-1.5 text-ink-400 hover:text-red-500 hover:bg-red-50 rounded-md transition-all cursor-pointer"
                      title="Delete PAP"
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                </div>

                {/* PAP Expanded Activities Content */}
                {isExpanded && (
                  <div className="p-4 sm:p-5 space-y-4 bg-ink/[0.01]">
                    {pap.activities.length === 0 ? (
                      <div className="text-center py-6 border border-dashed border-border rounded-lg bg-surface">
                        <p className="text-xs font-mono text-ink-400">No activities configured for this PAP yet.</p>
                        <button
                          onClick={() => setDialog({ kind: "addActivity", pap })}
                          className="mt-2 text-xs font-mono text-accent hover:underline inline-flex items-center gap-1"
                        >
                          <Plus size={13} /> Add first activity
                        </button>
                      </div>
                    ) : (
                      <div className="space-y-4">
                        {freqs.length > 1 && (
                          <div role="tablist" aria-label={`${pap.name} deliverables`} className="inline-flex rounded-lg border border-border bg-surface p-0.5">
                            {freqs.map((f) => {
                              const n = f.id === "monthly" ? monthlyCount : f.id === "quarterly" ? quarterlyCount : oneTimeCount;
                              const selected = activeFreq === f.id;
                              return (
                                <button
                                  key={f.id}
                                  type="button"
                                  role="tab"
                                  aria-selected={selected}
                                  onClick={() => setFreqTab((prev) => ({ ...prev, [pap.id]: f.id }))}
                                  className={`rounded-md px-3 py-1.5 text-xs font-mono font-semibold transition-colors cursor-pointer ${
                                    selected ? f.on : "text-ink-400 hover:text-ink"
                                  }`}
                                >
                                  {f.label} <span className="font-normal opacity-80">{n}</span>
                                </button>
                              );
                            })}
                          </div>
                        )}
                        {/* 1. Monthly Section */}
                        {isMonthlyOpen && (
                          <div className="border border-blue-200/80 rounded-xl overflow-hidden bg-surface shadow-2xs">

                            {/* Monthly Items List */}
                            {isMonthlyOpen && (
                              <div className="divide-y divide-border/60">
                                {[
                                  ...MONTHS.filter((m) =>
                                    pap.activities.some((a) => (a.activity_type || "").toLowerCase() === "monthly" && getActivityMonth(a) === m)
                                  ),
                                  ...Array.from(
                                    new Set(
                                      pap.activities
                                        .filter((a) => (a.activity_type || "").toLowerCase() === "monthly")
                                        .map((a) => getActivityMonth(a))
                                        .filter((m) => !MONTHS.includes(m))
                                    )
                                  ),
                                ].map((m) => {
                                  const monthActs = pap.activities.filter(
                                    (a) => (a.activity_type || "").toLowerCase() === "monthly" && getActivityMonth(a) === m
                                  );
                                  return (
                                    <div key={m} className="p-3.5 bg-surface">
                                      <p className="font-mono text-xs font-bold text-blue-900 mb-2.5 flex items-center gap-1.5">
                                        <CalendarDays size={13} className="text-blue-600" />
                                        {m}
                                      </p>
                                      <div className="space-y-2 pl-3 border-l-2 border-blue-200">
                                        <SortableList
                                          items={monthActs}
                                          enabled
                                          onReorder={(ids) => handleReorder(pap.id, ids)}
                                          label={(a) => a.output_deliverable}
                                          className="space-y-2"
                                        >
                                          {(act, handle) => (
                                          <div
                                            className="flex flex-wrap items-center justify-between gap-2 text-xs py-2 px-3 bg-background border border-border/70 rounded-lg hover:border-accent/40 transition-all"
                                          >
                                            {handle}
                                            <div className="flex-1 min-w-[200px]">
                                              <p className="font-medium text-ink leading-snug">{act.output_deliverable}</p>
                                              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-1 text-[11px] font-mono text-ink-400">
                                                <span>Due: <strong className="text-ink">{fmtDateRange(act.start_date, act.deadline)}</strong></span>
                                                {!!act.response_rate_fillable && (
                                                  <span className="text-[9px] px-1.5 py-0.2 rounded bg-accent-50 text-accent-600 border border-accent/20 font-semibold">
                                                    Response Rate Required
                                                  </span>
                                                )}
                                                <RatingTypeBadges value={act} />
                                              </div>
                                            </div>
                                            <div className="flex items-center gap-1.5">
                                              <button
                                                onClick={() => setDialog({ kind: "editActivity", activity: act })}
                                                className="flex items-center gap-1 text-xs font-mono px-2.5 py-1 rounded bg-surface border border-border hover:border-accent hover:text-accent transition-colors shadow-2xs cursor-pointer"
                                                title="Edit deliverable, deadline, or period"
                                              >
                                                <Edit2 size={12} className="text-accent" />
                                                <span>Edit</span>
                                              </button>
                                              <button
                                                onClick={() => handleDeleteActivity(act.id, pap.id)}
                                                className="p-1 text-ink-400 hover:text-red-500 hover:bg-red-50 rounded transition-colors cursor-pointer"
                                                title="Delete activity"
                                              >
                                                <Trash2 size={13} />
                                              </button>
                                            </div>
                                          </div>
                                        )}
                                      </SortableList>
                                      </div>
                                    </div>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        )}

                        {/* 2. Quarterly Section */}
                        {isQuarterlyOpen && (
                          <div className="border border-purple-200/80 rounded-xl overflow-hidden bg-surface shadow-2xs">

                            {/* Quarterly Items List */}
                            {isQuarterlyOpen && (
                              <div className="divide-y divide-border/60">
                                {[
                                  ...["Q1", "Q2", "Q3", "Q4"].filter((q) =>
                                    pap.activities.some((a) => (a.activity_type || "").toLowerCase() === "quarterly" && getActivityQuarter(a) === q)
                                  ),
                                  ...Array.from(
                                    new Set(
                                      pap.activities
                                        .filter((a) => (a.activity_type || "").toLowerCase() === "quarterly")
                                        .map((a) => getActivityQuarter(a))
                                        .filter((q) => !["Q1", "Q2", "Q3", "Q4"].includes(q))
                                    )
                                  ),
                                ].map((q) => {
                                  const qObj = QUARTERS.find((item) => item.id === q);
                                  const qLabel = qObj ? qObj.label : q;
                                  const qActs = pap.activities.filter(
                                    (a) => (a.activity_type || "").toLowerCase() === "quarterly" && getActivityQuarter(a) === q
                                  );
                                  return (
                                    <div key={q} className="p-3.5 bg-surface">
                                      <p className="font-mono text-xs font-bold text-purple-900 mb-2.5 flex items-center gap-1.5">
                                        <CalendarDays size={13} className="text-purple-600" />
                                        {qLabel}
                                      </p>
                                      <div className="space-y-2 pl-3 border-l-2 border-purple-200">
                                        <SortableList
                                          items={qActs}
                                          enabled
                                          onReorder={(ids) => handleReorder(pap.id, ids)}
                                          label={(a) => a.output_deliverable}
                                          className="space-y-2"
                                        >
                                          {(act, handle) => (
                                          <div
                                            className="flex flex-wrap items-center justify-between gap-2 text-xs py-2 px-3 bg-background border border-border/70 rounded-lg hover:border-accent/40 transition-all"
                                          >
                                            {handle}
                                            <div className="flex-1 min-w-[200px]">
                                              <p className="font-medium text-ink leading-snug">{act.output_deliverable}</p>
                                              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-1 text-[11px] font-mono text-ink-400">
                                                <span>Due: <strong className="text-ink">{fmtDateRange(act.start_date, act.deadline)}</strong></span>
                                                {!!act.response_rate_fillable && (
                                                  <span className="text-[9px] px-1.5 py-0.2 rounded bg-accent-50 text-accent-600 border border-accent/20 font-semibold">
                                                    Response Rate Required
                                                  </span>
                                                )}
                                                <RatingTypeBadges value={act} />
                                              </div>
                                            </div>
                                            <div className="flex items-center gap-1.5">
                                              <button
                                                onClick={() => setDialog({ kind: "editActivity", activity: act })}
                                                className="flex items-center gap-1 text-xs font-mono px-2.5 py-1 rounded bg-surface border border-border hover:border-accent hover:text-accent transition-colors shadow-2xs cursor-pointer"
                                                title="Edit deliverable, deadline, or period"
                                              >
                                                <Edit2 size={12} className="text-accent" />
                                                <span>Edit</span>
                                              </button>
                                              <button
                                                onClick={() => handleDeleteActivity(act.id, pap.id)}
                                                className="p-1 text-ink-400 hover:text-red-500 hover:bg-red-50 rounded transition-colors cursor-pointer"
                                                title="Delete activity"
                                              >
                                                <Trash2 size={13} />
                                              </button>
                                            </div>
                                          </div>
                                        )}
                                      </SortableList>
                                      </div>
                                    </div>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        )}

                        {/* 3. One-Time Section */}
                        {isOneTimeOpen && (
                          <div className="border border-amber-200/80 rounded-xl overflow-hidden bg-surface shadow-2xs">

                            {/* One-time Items List */}
                            {isOneTimeOpen && (
                              <div className="p-3.5 space-y-2 bg-surface">
                                {(() => {
                                  const oneTimeActs = pap.activities.filter((a) => a.activity_type === "one-time");
                                  return (
                                <SortableList
                                  items={oneTimeActs}
                                  enabled
                                  onReorder={(ids) => handleReorder(pap.id, ids)}
                                  label={(a) => a.output_deliverable}
                                  className="space-y-2"
                                >
                                  {(act, handle) => (
                                    <div
                                      className="flex flex-wrap items-center justify-between gap-2 text-xs py-2 px-3 bg-background border border-border/70 rounded-lg hover:border-accent/40 transition-all"
                                    >
                                      {handle}
                                      <div className="flex-1 min-w-[200px]">
                                        <p className="font-medium text-ink leading-snug">{act.output_deliverable}</p>
                                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-1 text-[11px] font-mono text-ink-400">
                                          <span>Due: <strong className="text-ink">{fmtDateRange(act.start_date, act.deadline)}</strong></span>
                                          {!!act.response_rate_fillable && (
                                            <span className="text-[9px] px-1.5 py-0.2 rounded bg-accent-50 text-accent-600 border border-accent/20 font-semibold">
                                              Response Rate Required
                                            </span>
                                          )}
                                          <RatingTypeBadges value={act} />
                                        </div>
                                      </div>
                                      <div className="flex items-center gap-1.5">
                                        <button
                                          onClick={() => setDialog({ kind: "editActivity", activity: act })}
                                          className="flex items-center gap-1 text-xs font-mono px-2.5 py-1 rounded bg-surface border border-border hover:border-accent hover:text-accent transition-colors shadow-2xs cursor-pointer"
                                          title="Edit deliverable, deadline, or period"
                                        >
                                          <Edit2 size={12} className="text-accent" />
                                          <span>Edit</span>
                                        </button>
                                        <button
                                          onClick={() => handleDeleteActivity(act.id, pap.id)}
                                          className="p-1 text-ink-400 hover:text-red-500 hover:bg-red-50 rounded transition-colors cursor-pointer"
                                          title="Delete activity"
                                        >
                                          <Trash2 size={13} />
                                        </button>
                                      </div>
                                    </div>
                                  )}
                                </SortableList>
                                );
                                })()}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
          </section>
          ))}
        </div>
      )}

      {dialog?.kind === "deletePap" && (
        <ConfirmDeleteDialog
          title="Delete PAP"
          name={dialog.pap.name}
          consequences={[
            `${dialog.pap.name} (${dialog.pap.year}) and all ${dialog.pap.activities.length} of its deliverables.`,
            "Every province's actual dates, extensions, score inputs and workload for this PAP.",
            "Its focal persons, Field Awards weights and change history.",
          ]}
          checks={[
            `I understand all ${dialog.pap.activities.length} deliverables and every province's entries for this PAP will be deleted.`,
            `I've checked this is the ${dialog.pap.year} PAP I mean to delete, not another year's copy.`,
          ]}
          onConfirm={() => deletePap(dialog.pap.id)}
          onClose={close}
          onDeleted={() => {
            const id = dialog.pap.id;
            setPaps((prev) => prev.filter((p) => p.id !== id));
            setPageError(null);
          }}
        />
      )}

      {dialog?.kind === "deleteActivity" && (
        <ConfirmDeleteDialog
          title="Delete deliverable"
          name={dialog.activity.output_deliverable}
          consequences={[
            `"${dialog.activity.output_deliverable}" from ${dialog.papName} (${
              dialog.activity.activity_type === "monthly"
                ? getActivityMonth(dialog.activity)
                : dialog.activity.activity_type === "quarterly"
                  ? getActivityQuarter(dialog.activity)
                  : "one-time"
            }, due ${fmtDateRange(dialog.activity.start_date, dialog.activity.deadline)}).`,
            "Every province's actual dates, extensions and score inputs for it.",
          ]}
          checks={[
            "I understand every province's entries for this deliverable will be deleted, and its round's ratings will change.",
          ]}
          onConfirm={() => deleteActivity(dialog.activity.id)}
          onClose={close}
          onDeleted={() => {
            const { id, pap_id } = dialog.activity;
            setPaps((prev) =>
              prev.map((p) => (p.id === pap_id ? { ...p, activities: p.activities.filter((a) => a.id !== id) } : p))
            );
          }}
        />
      )}

      {dialog?.kind === "addPap" && (
        <AddPapModal
          year={year}
          onClose={close}
          onSuccess={(newPap) => {
            setPaps((prev) => [newPap, ...prev]);
            close();
          }}
        />
      )}

      {dialog?.kind === "addActivity" && (
        <AddActivityToPapModal
          pap={dialog.pap}
          onClose={close}
          onSuccess={(newAct) => {
            const papId = dialog.pap.id;
            setPaps((prev) => prev.map((p) => (p.id === papId ? { ...p, activities: [...p.activities, newAct] } : p)));
            close();
          }}
        />
      )}

      {dialog?.kind === "editActivity" && (
        <EditActivityModal
          activity={dialog.activity}
          onClose={close}
          onSuccess={(updated) => {
            setPaps((prev) =>
              prev.map((p) => ({
                ...p,
                activities: p.activities.map((a) => (a.id === updated.id ? updated : a)),
              }))
            );
            close();
          }}
        />
      )}

      {dialog?.kind === "editPap" && (
        <EditPapModal
          pap={dialog.pap}
          onClose={close}
          onSuccess={(newName, newService, newYear, newOffices) => {
            const papId = dialog.pap.id;
            setPaps((prev) =>
              newYear !== year
                ? prev.filter((p) => p.id !== papId)
                : prev.map((p) =>
                    p.id === papId ? { ...p, name: newName, service: newService, year: newYear, offices: newOffices } : p
                  )
            );
            close();
          }}
        />
      )}

      {dialog?.kind === "copy" && (
        <CopyPapsDialog
          fromYear={dialog.fromYear}
          toYear={dialog.toYear}
          sourcePaps={dialog.sourcePaps}
          targetPaps={dialog.targetPaps}
          onClose={close}
        />
      )}

      {dialog?.kind === "focal" && (
        <FocalPersonsModal
          papId={dialog.pap.id}
          papName={dialog.pap.name}
          assignments={focal.filter((f) => f.pap_id === dialog.pap.id)}
          staff={staff}
          offices={[REGIONAL_FOCAL, ...papCoverage(dialog.pap)]}
          onClose={close}
          onSaved={(updated) => {
            const papId = dialog.pap.id;
            setFocal((prev) => [...prev.filter((f) => f.pap_id !== papId), ...updated]);
          }}
        />
      )}

      {dialog?.kind === "import" && (
        <ImportActivitiesModal
          target={{ kind: "pap", pap: dialog.pap }}
          onClose={close}
          onPapImported={(freshActivities) => {
            const papId = dialog.pap.id;
            setPaps((prev) => prev.map((p) => (p.id === papId ? { ...p, activities: freshActivities } : p)));
            close();
          }}
        />
      )}

      {dialog?.kind === "importYear" && (
        <ImportActivitiesModal
          target={{ kind: "year", year, papNames: paps.map((p) => p.name) }}
          onClose={close}
          onYearImported={async (count, papCount) => {
            close();
            const fresh = await getPapConfigOverview(year);
            setPaps(fresh.paps);
            setPageNotice(`Imported ${count} ${count === 1 ? "activity" : "activities"} into ${papCount} PAP${papCount === 1 ? "" : "s"}.`);
          }}
        />
      )}
    </div>
  );
}
