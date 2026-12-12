export type Office =
  | "ORD"
  | "CRASD"
  | "SOCD"
  | "Davao del Norte"
  | "Davao del Sur"
  | "Davao Oriental"
  | "Davao de Oro"
  | "Davao Occidental";

export const OFFICES: Office[] = [
  "ORD",
  "CRASD",
  "SOCD",
  "Davao del Norte",
  "Davao del Sur",
  "Davao Oriental",
  "Davao de Oro",
  "Davao Occidental",
];

export type PortalRole = "SuperAdmin" | "RSSO" | "PSO";


// Offices that belong to RSSO role
export const RSSO_OFFICES: Office[] = ["ORD", "CRASD", "SOCD"];
// Offices that belong to PSO role (provinces)
export const PSO_OFFICES: Office[] = [
  "Davao del Norte",
  "Davao del Sur",
  "Davao Oriental",
  "Davao de Oro",
  "Davao Occidental",
];

// Derive portal role from office selection
export function derivePortalRole(office: Office | null): PortalRole | null {
  if (!office) return null;
  if (RSSO_OFFICES.includes(office)) return "RSSO";
  if (PSO_OFFICES.includes(office)) return "PSO";
  return null;
}

export type StaffMember = {
  id: string;
  name: string;
  role: string;
  unit: string;
  office: Office | null;
  portal_role: PortalRole | null;
  email: string;
  local_ext: string | null;
  status: "in-office" | "wfh" | "on-leave" | "fieldwork";
  photo_url: string | null;
};

export const PAP_SERVICES = [
  "NATIONAL CENSUSES SERVICE",
  "MACROECONOMIC ACCOUNTS SERVICE",
  "COMMUNITY BASED STATISTICS SERVICE",
  "SOCIAL SECTOR STATISTICS SERVICE",
  "ECONOMIC SECTOR STATISTICS SERVICE",
] as const;

export type PapService = (typeof PAP_SERVICES)[number];

export type Pap = {
  id: string;
  name: string;
  service: string | null;
  year: number;
  created_at: string;
  /** Provinces and domains covered, as stored (JSON list); null = the five provinces. Read with papCoverage. */
  offices?: string | null;
  /** Field Awards Establishment: counts toward the category, and its weight. */
  est_included?: boolean | number | null;
  est_weight?: number | string | null;
};

/** Davao City: a survey domain of some PAPs under Davao del Sur (own tab, due dates and
 * submissions, entered by Davao del Sur's accounts; averaged with Davao del Sur). */
export const DAVAO_CITY = "Davao City";
export const DOMAIN_PARENT: Record<string, string> = { [DAVAO_CITY]: "Davao del Sur" };
/** The five provinces, then the domains under them. */
export const DOMAIN_OFFICES: string[] = [
  "Davao del Norte",
  "Davao del Sur",
  "Davao Oriental",
  "Davao de Oro",
  "Davao Occidental",
  DAVAO_CITY,
];

/** The province a province or domain belongs to (Davao City → Davao del Sur). */
export function provinceOf(office: string): string {
  return DOMAIN_PARENT[office] ?? office;
}

/** Provinces and domains a PAP covers, in display order (none set = the five provinces). */
export function papCoverage(pap: Pick<Pap, "offices"> | null | undefined): string[] {
  const five = DOMAIN_OFFICES.filter((o) => !DOMAIN_PARENT[o]);
  const raw = pap?.offices;
  if (!raw) return five;
  try {
    const items = JSON.parse(raw);
    if (!Array.isArray(items)) return five;
    const chosen = DOMAIN_OFFICES.filter((o) => items.includes(o));
    return chosen.length ? chosen : five;
  } catch {
    return five;
  }
}

export type PapYears = {
  years: number[];        // years that have PAPs, newest first
  current_year: number;   // this year in Manila
  default_year: number;   // year pages open on when none is chosen
};

/** Reads ?year=YYYY, falling back to the default year. */
export function pickYear(param: string | undefined, fallback: number): number {
  return param && /^\d{4}$/.test(param) ? Number(param) : fallback;
}

export type ActivityType = "monthly" | "quarterly" | "one-time";

// ── Rating types ─────────────────────────────────────────────────────────────
// An activity counts toward IPCR, Field Awards (in exactly one category), both, or
// neither yet. RSSO sets this per activity.
export const FA_CATEGORIES = ["Household", "Agri", "Establishment", "Censuses", "CBMS"] as const;
export type FaCategory = (typeof FA_CATEGORIES)[number];

/** A Field Awards Household deliverable is the round's Narrative Report or its Data Files. */
export const FA_OUTPUTS = [
  { id: "NR", label: "Narrative Report" },
  { id: "DF", label: "Data Files" },
] as const;
/**
 * Multi-output Establishment families (LPS:E, LaPAD): each deliverable is one output,
 * tagged "<family>:<output>"; a quarter's outputs make one round, weighted by output.
 */
export const EST_MULTI = {
  LPS: {
    name: "LPS:E",
    outputs: [
      { code: "DF", name: "Data Files" },
      { code: "PSW", name: "PSW-E" },
      { code: "EDRW", name: "EDRW" },
      { code: "LPF", name: "Provincial LPFPAS" },
      { code: "FMF", name: "FMF" },
      { code: "NR", name: "Provincial Narrative Report" },
      { code: "AUX", name: "Summary Report of Auxiliary Info" },
    ],
  },
  LPD: {
    name: "LaPAD",
    outputs: [
      { code: "DF", name: "Data Files" },
      { code: "OT", name: "Output Tables" },
      { code: "EDRW", name: "EDRW" },
      { code: "FMF", name: "FMF" },
    ],
  },
} as const;
export type EstMultiFamily = keyof typeof EST_MULTI;

/** An Establishment deliverable is tagged with its scoring family (and, for LPS:E / LaPAD, its output). */
export const EST_OUTPUTS: { id: string; label: string; group: string; short: string }[] = [
  { id: "CROPS", label: "Crops rubric", group: "Crops rubric", short: "Crops" },
  { id: "QNR", label: "MISSI / PPS questionnaires", group: "MISSI / PPS", short: "MISSI/PPS" },
  ...(Object.entries(EST_MULTI) as [EstMultiFamily, (typeof EST_MULTI)[EstMultiFamily]][]).flatMap(([fam, info]) =>
    info.outputs.map((o) => ({ id: `${fam}:${o.code}`, label: `${info.name} · ${o.name}`, group: info.name, short: `${info.name} ${o.code}` }))
  ),
];
export type FaOutput = (typeof FA_OUTPUTS)[number]["id"] | string;

/** "crops", "monthly", "LPS" or "LPD" for an Establishment tag; null if untagged. */
export function estFamily(tag: string | null | undefined): "crops" | "monthly" | EstMultiFamily | null {
  if (tag === "CROPS") return "crops";
  if (tag === "QNR") return "monthly";
  const fam = (tag ?? "").split(":")[0];
  return (tag ?? "").includes(":") && fam in EST_MULTI ? (fam as EstMultiFamily) : null;
}

/** An Establishment tag from its code or name (Crops rubric, LPS:EDRW, LaPAD Output Tables…); null if none matches. */
export function matchEstOutput(value: string | null | undefined): FaOutput | null {
  const norm = (v: string) => v.trim().replace(/\s*·\s*/g, " ").replace(/\s+/g, " ").toLowerCase();
  const wanted = norm(value ?? "");
  if (!wanted) return null;
  if (wanted === "crops" || wanted === "crops rubric") return "CROPS";
  if (["qnr", "missi / pps", "missi/pps", "missi / pps questionnaires", "monthly questionnaires"].includes(wanted)) return "QNR";
  for (const o of EST_OUTPUTS) {
    if (!o.id.includes(":")) continue;
    const [fam, code] = o.id.split(":");
    const info = EST_MULTI[fam as EstMultiFamily];
    const name = info.outputs.find((x) => x.code === code)?.name ?? code;
    if ([o.id, o.label, `${info.name} ${name}`, `${info.name} ${code}`].some((a) => norm(a) === wanted)) return o.id;
  }
  return null;
}

/** "NR" / "DF" from NR, DF, Narrative Report or Data Files (any case); null if none matches. */
export function matchFaOutput(value: string | null | undefined): FaOutput | null {
  const wanted = (value ?? "").trim().replace(/\s+/g, " ").toLowerCase();
  if (wanted === "nr" || wanted === "narrative report") return "NR";
  if (wanted === "df" || wanted === "data files" || wanted === "data file") return "DF";
  return null;
}

export type RatingType = {
  rate_ipcr: boolean;
  rate_field_awards: boolean;
  fa_category: FaCategory | null;
  /** Household: which output of its round this deliverable is (NR/DF). Establishment: its
   * scoring family (CROPS). null = not tagged, so not scored. */
  fa_output: FaOutput | null;
  /** Listed for monitoring only (e.g. a training): never rated, by choice. */
  monitoring_only: boolean;
};

/** The category with the same name, ignoring case and spaces; null if none matches. */
export function matchFaCategory(value: string | null | undefined): FaCategory | null {
  const wanted = (value ?? "").trim().toLowerCase();
  return FA_CATEGORIES.find((c) => c.toLowerCase() === wanted) ?? null;
}

/** Why a rating type can't be saved, or null when it can. */
export function ratingTypeProblem(t: Partial<RatingType>): string | null {
  if (t.rate_field_awards && !t.fa_category) return "Choose a Field Awards category.";
  return null;
}

/** An activity with no rating type and not marked monitoring only: RSSO still has to choose. */
export function ratingTypeUnset(t: Partial<RatingType>): boolean {
  return !t.rate_ipcr && !t.rate_field_awards && !t.monitoring_only;
}

// ── Field Awards rounds ──────────────────────────────────────────────────────
export const SURVEY_DOMAINS = ["Provincial", "Regional", "National"] as const;
export type SurveyDomain = (typeof SURVEY_DOMAINS)[number];

/** A Household round: one PAP + period with a tagged Narrative Report and/or Data Files. */
export type RatingRound = {
  pap_id: string;
  pap_name: string;
  /** A month name, Q1–Q4, or "one-time". */
  period: string;
  weight: number | null;
  domain: SurveyDomain | null;
  nr: { id: string; output_deliverable: string; deadline: string | null } | null;
  df: { id: string; output_deliverable: string; deadline: string | null } | null;
};

/** A PAP with Household rounds and its share of the province's Household rating (all add up to 100). */
export type FaPapWeight = { pap_id: string; pap_name: string; weight: number | null };

export type RatingRoundsInfo = { year: number; rounds: RatingRound[]; paps: FaPapWeight[]; locked: boolean };

// ── Workload ─────────────────────────────────────────────────────────────────
/** Per PAP: whether workload is tracked, whether it is the same every period, and
 *  what a sample is called ("households", "establishments", ...). */
export type WorkloadSettings = {
  enabled: boolean;
  uniform: boolean;
  sample_label: string;
  /** Count columns entered per period beside the workload (ids from the catalogue). */
  count_columns: string[];
};

/** A count a province may enter per period beside the workload (e.g. Received by cut-off). */
export type CountColumn = { id: string; label: string };

export type PapWorkloadSetting = WorkloadSettings & { pap_id: string; pap_name: string };
export type WorkloadSettingsInfo = { year: number; locked: boolean; paps: PapWorkloadSetting[]; count_columns: CountColumn[] };

/** One province's figures for one period, or for "all" periods (uniform workload). */
export type WorkloadRow = {
  office: string;
  period: string;
  workload: number | null;
  responded: number | null;
  counts?: Record<string, number>;
};

export type PapWorkload = {
  pap_id: string;
  settings: WorkloadSettings;
  /** The PAP's periods in calendar order: months, Q1–Q4, "one-time". */
  periods: string[];
  rows: WorkloadRow[];
  count_columns: CountColumn[];
};

/** The period an activity belongs to: its month, its quarter, or "one-time". */
export function periodOf(a: Pick<PapActivity, "activity_type" | "quarter" | "month">): string {
  if (a.activity_type === "monthly" && a.month) return a.month;
  if (a.activity_type === "quarterly" && a.quarter) return a.quarter;
  return "one-time";
}

/** A province's workload and responded for one period, and the response rate (%, 1 decimal). */
export function workloadFor(
  data: PapWorkload | null,
  office: string,
  period: string
): { workload: number | null; responded: number | null; rate: number | null } {
  if (!data?.settings.enabled) return { workload: null, responded: null, rate: null };
  const row = (p: string) => data.rows.find((r) => r.office === office && r.period === p);
  const workload = (data.settings.uniform ? row("all") : row(period))?.workload ?? null;
  const responded = row(period)?.responded ?? null;
  const rate = workload && responded != null ? Math.round((responded / workload) * 1000) / 10 : null;
  return { workload, responded, rate };
}

/** "January", "Q1", "One-time". */
export function periodLabel(period: string): string {
  return period === "one-time" ? "One-time" : period;
}

export type PapActivity = {
  id: string;
  pap_id: string;
  pap_name?: string; // joined from paps table
  activity_type: ActivityType;
  quarter: string | null;
  month: string | null;
  output_deliverable: string;
  /** Due start date (ISO). May equal the deadline. */
  start_date: string;
  /** Due end date (ISO): the deadline that ratings and status use. */
  deadline: string;
  response_rate_fillable: boolean;
  /** Order within the activity's period, set by dragging in PAP Configuration. */
  sort_order?: number | null;
  rate_ipcr: boolean;
  rate_field_awards: boolean;
  fa_category: FaCategory | null;
  fa_output: FaOutput | null;
  monitoring_only: boolean;
  created_at: string;
};

export type PapSubmission = {
  id: string;
  pap_monitoring_id: string;
  office: string;
  /** Actual start date (ISO); set together with actual_submission. */
  actual_start: string | null;
  /** Actual end date (ISO): the submission date that ratings and status use. */
  actual_submission: string | null;
  pso_remarks: string | null;
  response_rate: number | null;
  rsso_remarks: string | null;
  /** Field Awards NR: JSON list of the positions of topics covered (see parseTopics). */
  nr_topics?: string | null;
  /** Field Awards DF: % of samples with errors, or the number with errors. */
  df_error_pct?: number | string | null;
  df_error_count?: number | null;
  /** Establishment crops rubric: "all" | "half" | "less"; null = all (default). */
  est_quantity?: "all" | "half" | "less" | null;
  /** Establishment crops rubric: JSON list of standards met; null = all met (default). */
  est_standards?: string | null;
  /** Approved extension: lateness counts from this date instead of the due end date. */
  extension_date?: string | null;
  /** This province's own due dates (RSSO), used instead of the deliverable's; null = the deliverable's. */
  due_start?: string | null;
  due_end?: string | null;
  created_at: string;
};

/** The due dates that apply in one province: its own if RSSO set them, else the deliverable's. */
export function dueFor(
  act: { start_date?: string | null; deadline: string | null },
  sub: Pick<PapSubmission, "due_start" | "due_end"> | null | undefined,
): { start: string | null; end: string | null; own: boolean } {
  if (sub?.due_end) {
    return { start: sub.due_start ? String(sub.due_start).slice(0, 10) : null, end: String(sub.due_end).slice(0, 10), own: true };
  }
  return { start: act.start_date ?? null, end: act.deadline, own: false };
}

/** Topic positions covered, from a submission's nr_topics; null if never entered. */
export function parseTopics(value: string | null | undefined): number[] | null {
  if (value == null) return null;
  try {
    const list = JSON.parse(value);
    return Array.isArray(list) ? list.filter((n) => Number.isInteger(n)) : null;
  } catch {
    return null;
  }
}

// ── Focal persons ─────────────────────────────────────────────────────────────
/** `office` of a PAP's regional focal person and alternate (chosen from RSSO staff). */
export const REGIONAL_FOCAL = "Regional";
/** Offices whose staff can be a regional focal person. */
export const REGIONAL_STAFF_OFFICES: readonly string[] = ["ORD", "CRASD", "SOCD", "RSSO"];

// ── Dates ─────────────────────────────────────────────────────────────────────
// Day first, month as a word, so a date can't be misread as MM/DD or DD/MM:
// "4 Nov 2026" in tables and lists, "4 November 2026" in dialogs. Formatted by hand,
// not with the browser's locale, so the server and every computer show the same text.
const MONTHS_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTHS_LONG = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
export type DateStyle = "short" | "long";

function dateParts(iso: string): { y: number; m: number; d: number } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!match) return null;
  const [y, m, d] = [Number(match[1]), Number(match[2]), Number(match[3])];
  return m >= 1 && m <= 12 ? { y, m, d } : null;
}
const monthName = (m: number, style: DateStyle) => (style === "long" ? MONTHS_LONG : MONTHS_SHORT)[m - 1];

/** "4 Nov 2026" (short) or "4 November 2026" (long) from YYYY-MM-DD; "—" when unset. */
export function fmtDate(iso: string | null | undefined, style: DateStyle = "short"): string {
  const p = iso ? dateParts(String(iso)) : null;
  if (!p) return iso ? String(iso) : "—";
  return `${p.d} ${monthName(p.m, style)} ${p.y}`;
}

/** "Thursday, 4 November 2026": echoes what was picked in a date box. */
export function fmtDateWithDay(iso: string | null | undefined): string {
  const p = iso ? dateParts(String(iso)) : null;
  if (!p) return "";
  const day = WEEKDAYS[new Date(Date.UTC(p.y, p.m - 1, p.d)).getUTCDay()];
  return `${day}, ${p.d} ${monthName(p.m, "long")} ${p.y}`;
}

/**
 * One date, or a range written once: "9–11 Dec 2026", "28 Nov – 2 Dec 2026",
 * "30 Dec 2026 – 2 Jan 2027"; "—" when unset.
 */
export function fmtDateRange(
  start: string | null | undefined,
  end: string | null | undefined,
  style: DateStyle = "short",
): string {
  if (!end && !start) return "—";
  if (!start || !end || start.slice(0, 10) === end.slice(0, 10)) return fmtDate((end || start)!, style);
  const a = dateParts(String(start));
  const b = dateParts(String(end));
  if (!a || !b) return `${fmtDate(start, style)} – ${fmtDate(end, style)}`;
  if (a.y === b.y && a.m === b.m) return `${a.d}–${b.d} ${monthName(b.m, style)} ${b.y}`;
  if (a.y === b.y) return `${a.d} ${monthName(a.m, style)} – ${b.d} ${monthName(b.m, style)} ${b.y}`;
  return `${fmtDate(start, style)} – ${fmtDate(end, style)}`;
}

/**
 * A moment from the API (UTC, often without a zone) in Manila time:
 * "4 Nov 2026, 3:05 PM".
 */
export function fmtDateTime(value: string | null | undefined): string {
  if (!value) return "—";
  const utc = /[zZ]|[+-]\d\d:?\d\d$/.test(value) ? value : `${value.replace(" ", "T")}Z`;
  const t = new Date(utc);
  if (Number.isNaN(t.getTime())) return value;
  // Manila is UTC+8 all year (no daylight saving).
  const m = new Date(t.getTime() + 8 * 3600 * 1000);
  const h = m.getUTCHours();
  const mm = String(m.getUTCMinutes()).padStart(2, "0");
  return `${m.getUTCDate()} ${MONTHS_SHORT[m.getUTCMonth()]} ${m.getUTCFullYear()}, ${h % 12 || 12}:${mm} ${h < 12 ? "AM" : "PM"}`;
}

/** Office of a focal assignment (a province, or REGIONAL_FOCAL). */
export type FocalAssignment = {
  pap_id: string;
  office: string;
  focal_id: string | null;
  alternate_id: string | null;
  focal_name: string | null;
  alternate_name: string | null;
};

export type StaffOption = {
  id: string;
  name: string;
  office: string;
  role: string;
};

// ── Comms & Announcements ─────────────────────────────────────────────────────
export type Announcement = {
  id: string;
  title: string;
  body: string;
  audience: string[];          // empty = everyone; otherwise the offices it is for
  link_url: string | null;
  pinned: boolean;
  created_by: string | null;
  author_name: string | null;
  created_at: string;
  updated_at: string;
};

export type AnnouncementInput = {
  title: string;
  body: string;
  audience: string[];          // empty = everyone
  link_url: string | null;
  pinned: boolean;
};

// ── Rating settings (per PAP year) ───────────────────────────────────────────
// Mirrors DEFAULT_RATING_SETTINGS in backend/main.py. RSSO and SuperAdmin edit
// them on PAP Configuration → Rating Settings.
export type TimelinessScale = {
  /** Points by days late: the first band whose max_days_late covers it. */
  bands: { max_days_late: number; points: number }[];
  /** Later than every band. */
  later_points: number;
  not_submitted_points: number;
};

export type RatingSettings = {
  general: {
    day_count: "calendar" | "working";
    holidays: { date: string; name: string }[];
    decimals: number;
    cap_100: boolean;
    /** Multiply provincial ratings by the province class weight (PSA awards style). Off by default. */
    apply_pcw?: boolean;
    /** Each category's share of a province's overall Field Awards rating (total 100). */
    category_weights?: Record<string, number>;
    /** Mid-year review covers January to this month (1–11); default 6. */
    midyear_end_month?: number;
    /** Rounds still waiting for a score at review time. */
    unfinished_rounds?: "leave_out" | "zero";
    /** Most timeliness points for a submission after the original due date under an extension; null = no cap. */
    extension_cap?: number | null;
  };
  household: {
    weights: { tnr: number; qlnr: number; tdf: number; qldf: number };
    nr_timeliness: TimelinessScale;
    df_timeliness: TimelinessScale;
    nr_topics: string[];
    /** Points by number of topics covered: index 0 = none … last = all. */
    topic_points: number[];
    /** Points by share of households with errors; upper limits inclusive. */
    error_bands: { max_pct: number; points: number }[];
    above_points: number;
    error_entry: "percent" | "count";
    classes: { code: string; name: string; multiplier: number }[];
    province_class: Record<string, string>;
    missing_output: "strict" | "reweight";
  };
  /** Field Awards Establishment, one scoring family at a time. */
  establishment: {
    crops: CropsSettings;
    /** LPS:E and LaPAD share one rubric; output weights per family. */
    multi: MultiSettings;
    /** MISSI / PPS: points for Timeliness (by cut-off), Quantity (received) and Quality (good). */
    monthly: { t_points: number; qn_points: number; ql_points: number };
  };
  /** Who may edit each input besides SuperAdmin, who always may. */
  /** head: the head of a PSO office, for their own province, even where PSO is off. */
  permissions: Record<PermissionKey, { pso: boolean; rsso: boolean; head?: boolean }>;
};

/** Crops rubric (RCSS:C, CrPS:E, PPS:E, CPS:E, MPCSRS:E): Timeliness + Quantity + Quality points. */
export type CropsSettings = {
  timeliness: {
    /** Signed calendar days from the due date (negative = early); first band the submission is within. */
    bands: { max_days: number; points: number }[];
    later_points: number;
    not_submitted_points: number;
  };
  quantity_points: { all: number; half: number; less: number };
  standards: string[];
  /** Points by number of standards met: index 0 = none … last = all. */
  standard_points: number[];
};

/** Multi-output rubric (LPS:E, LaPAD): the crops rubric's parts, plus output weights per family. */
export type MultiSettings = CropsSettings & {
  outputs: Record<EstMultiFamily, { code: string; name: string; weight: number }[]>;
};

export type PermissionKey =
  | "actual_dates"
  | "nr_topics"
  | "error_rate"
  | "extension"
  | "workload"
  | "est_quantity"
  | "est_standards";

export const PERMISSION_ROWS: { key: PermissionKey; label: string }[] = [
  { key: "actual_dates", label: "Actual start/end dates (NR / DF submission)" },
  { key: "nr_topics", label: "Narrative report topics covered" },
  { key: "error_rate", label: "Data file error rate (or households with errors)" },
  { key: "extension", label: "Approved extension date" },
  { key: "workload", label: "Workload, samples responded and counts" },
  { key: "est_quantity", label: "Establishment: documents submitted" },
  { key: "est_standards", label: "Establishment: standards met" },
];

export type RatingSettingsInfo = {
  year: number;
  settings: RatingSettings;
  /** False while the year still uses a copy of an earlier year's settings or the defaults. */
  saved: boolean;
  locked: boolean;
  locked_at: string | null;
  locked_by_name: string | null;
};

/** Whether a role may edit an input under a year's permissions grid. isHead: a head of a PSO office. */
export function mayEdit(role: PortalRole | null, settings: RatingSettings | null, key: PermissionKey, isHead = false): boolean {
  if (role === "SuperAdmin") return true;
  const perm = settings?.permissions[key];
  if (!perm) return false;
  if (role === "RSSO") return perm.rsso;
  if (role === "PSO") return perm.pso || (isHead && !!perm.head);
  return false;
}

// ── Field Awards scores (calculated by the API) ──────────────────────────────
export type FaStatus = "rated" | "pending" | "not_submitted";

export type FaTimeliness = {
  status: FaStatus;
  points: number | null;
  due: string | null;
  extension: string | null;
  actual: string | null;
  day_count: "calendar" | "working";
  days_late?: number;
  /** Establishment: signed days from the due date (negative = early). */
  days?: number;
  /** Most points this component can give (Household: 5). */
  max?: number;
  /** Weekend days and holidays skipped when counting working days. */
  days_skipped?: number;
  band: string;
};

export type FaQuality = {
  status: FaStatus;
  points: number | null;
  kind: "topics" | "errors" | "crops" | "monthly";
  band: string;
  /** Most points this component can give (Household: 5). */
  max?: number;
  /** Crops rubric: the two parts of quality. */
  quantity?: { status: FaStatus; points: number | null; max: number; band: string; choice?: "all" | "half" | "less"; default?: boolean };
  /** MISSI / PPS: the good-questionnaires part of quality. */
  quality?: { status: FaStatus; points: number | null; max: number; band: string };
  standards?: {
    status: FaStatus;
    points: number | null;
    max: number;
    band: string;
    names: string[];
    total: number;
    met?: number[];
    default?: boolean;
  };
  topics?: string[];
  topics_total?: number;
  covered?: number[];
  /** NR: no topics unticked yet, so all count as covered. */
  default?: boolean;
  entry?: "percent" | "count";
  error_pct?: number;
  error_count?: number | null;
  workload?: number | null;
};

/** One deliverable in one province: points, or why there are none. */
export type FaActivityScore =
  | {
      timeliness: FaTimeliness;
      quality: FaQuality;
      /** Establishment scoring family; absent for Household. */
      family?: "crops" | "multi" | "monthly";
      /** MISSI / PPS: the month's figures. */
      counts?: { workload: number | null; received_cutoff: number | null; received: number | null; good: number | null };
      workload_on?: boolean;
      /** MISSI / PPS: the month has no workload, so it is left out. */
      no_workload?: boolean;
      /** Multi-output family: which family and output this deliverable is. */
      group?: EstMultiFamily;
      output?: string;
      output_name?: string;
      total?: number | null;
      max_total?: number;
      /** Establishment: the deliverable's score in % (it is its own round). */
      score?: number | null;
    }
  | { status: "no_rules"; category: string }
  | { status: "untagged"; category?: string };

/** One Establishment deliverable in one province or domain, as a round of its PAP. */
export type FaEstRound = {
  pap_id: string;
  activity_id: string;
  period: string;
  family: "crops" | "multi" | "monthly";
  /** MISSI / PPS month: its points (null until scored), workload and received. */
  workload?: number | null;
  received?: number | null;
  /** Multi-output round: its outputs (weights re-scaled over the outputs it has). */
  group?: EstMultiFamily;
  activity_ids?: string[];
  parts?: { activity_id: string; output: string; name: string; weight: number; score: number | null; unfinished: boolean }[];
  /** MISSI / PPS month: Timeliness, Quantity and Quality points (null until scored). */
  month_points?: { t: number; qn: number; ql: number } | null;
  weights_used?: number;
  /** Outputs with a weight that have no deliverable this period (left out, weights re-scaled). */
  missing?: string[];
  score: number | null;
  unfinished: boolean;
  status: "rated" | "pending" | "unfinished";
};

/** A PAP's Establishment score in a province (Davao del Sur: averaged with Davao City). */
export type FaEstPap = {
  pap_id: string;
  pap_name: string;
  weight?: number | null;
  included?: boolean;
  score: number | null;
  rounds_rated: number;
  rounds_total: number;
  /** Per province/domain when more than one counted. */
  domains?: Record<string, { score: number | null; rounds_rated: number; rounds_total: number }> | null;
};

export type FaRoundPart = {
  output: "NR" | "DF";
  component: "timeliness" | "quality";
  weight: number;
  points: number | null;
  /** The round has no deliverable for this output (strict rule: scores 0). */
  missing?: boolean;
  /** Not scored yet, counted as 0 by the "unfinished rounds" setting. */
  unfinished?: boolean;
};

export type FaRound = {
  pap_id: string;
  period: string;
  parts: FaRoundPart[];
  status: "rated" | "pending";
  /** Round score in %, null until every part has points. */
  score: number | null;
};

export type FaPapScore = {
  pap_id: string;
  pap_name: string;
  weight: number | null;
  score: number | null;
  rounds_rated: number;
  rounds_total: number;
  /** Davao del Sur: its own and Davao City's scores, averaged into `score`. */
  domains?: Record<string, { score: number | null; rounds_rated: number; rounds_total: number }> | null;
};

export type PapFaScores = {
  pap_id: string;
  /** activity id → province → score */
  activities: Record<string, Record<string, FaActivityScore>>;
  /** province → rounds of this PAP */
  rounds: Record<string, FaRound[]>;
  /** province → this PAP's score */
  paps: Record<string, FaPapScore | null>;
  /** province or domain → Establishment rounds of this PAP */
  est_rounds?: Record<string, FaEstRound[]>;
  /** province or domain → this PAP's Establishment score */
  est_paps?: Record<string, FaEstPap | null>;
  settings: {
    decimals: number;
    weights: { tnr: number; qlnr: number; tdf: number; qldf: number };
    missing_output: string;
    unfinished_rounds?: "leave_out" | "zero";
  };
};

/** A number shown with the year's decimal places (trailing zeros dropped). */
export function fmtNum(n: number | null | undefined, decimals = 2): string {
  if (n == null) return "—";
  return String(Number(n.toFixed(decimals)));
}

/** A province's Field Awards ratings for a review period. */
export type FaProvinceRating = {
  paps: FaPapScore[];
  /** Household rating before PCW and the cap (%). */
  base: number | null;
  pcw: number | null;
  class: string | null;
  /** Household rating (%). */
  rating: number | null;
  capped: boolean;
  categories: Record<string, number | null>;
  /** Overall Field Awards rating: category ratings weighted by category weights (%). */
  overall: number | null;
  /** Establishment: included PAPs' scores and the category rating (%). */
  establishment?: { paps: FaEstPap[]; rating: number | null; capped: boolean; weights_counted: number };
};

export type FaFocalRating = {
  focal_id: string;
  focal_name: string | null;
  office: string;
  paps: { pap_id: string; pap_name: string; score: number | null }[];
  /** Plain average of the PAP scores (%). */
  average: number | null;
};

export type FaRatingsReport = {
  year: number;
  period: "year" | "midyear";
  provinces: Record<string, FaProvinceRating>;
  focal_persons: FaFocalRating[];
  settings: {
    decimals: number;
    apply_pcw: boolean;
    cap_100: boolean;
    midyear_end_month: number;
    category_weights: Record<string, number>;
    unfinished_rounds: "leave_out" | "zero";
  };
};

// ── Positions ────────────────────────────────────────────────────────────────
/** PSO office positions, from the head of office down. */
export const PSO_POSITIONS = [
  "Chief Statistical Specialist",
  "Officer-in-Charge",
  "Supervising Statistical Specialist",
  "Senior Statistical Specialist",
  "Statistical Specialist II",
  "Statistical Specialist I",
  "Information Systems Analyst II",
  "Information Systems Analyst I",
  "Statistical Analyst",
  "Information Officer I",
  "Assistant Statistician",
  "Statistical Clerk",
  "Administrative Officer I",
  "Administrative Aide VI",
] as const;

/** Positions that head a PSO office. */
export const HEAD_POSITIONS = ["Chief Statistical Specialist", "Officer-in-Charge"] as const;

/** A PSO staff member who heads their provincial office. */
export function isOfficeHead(staff: Pick<StaffMember, "office" | "role">): boolean {
  if (!staff.office || !(PSO_OFFICES as readonly string[]).includes(staff.office)) return false;
  const role = staff.role.trim().toLowerCase();
  return HEAD_POSITIONS.some((h) => h.toLowerCase() === role);
}

/** A PAP of the year in Rating Settings → Establishment: whether it counts toward the category, and its weight. */
export type EstPapWeight = {
  pap_id: string;
  pap_name: string;
  service: string | null;
  /** Provinces and domains the PAP covers. */
  offices: string[];
  included: boolean;
  weight: number | null;
  /** From the 2026 PSA Awards PO weights, matched on the PAP's name; null if none matched. */
  suggested_code: string | null;
  suggested_weight: number | null;
  /** Deliverables tagged Field Awards → Establishment. */
  establishment_deliverables: number;
};

export type EstWeightsInfo = { year: number; paps: EstPapWeight[]; locked: boolean };
