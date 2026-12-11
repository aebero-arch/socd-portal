"use client";

import { Fragment } from "react";
import { DELIVERABLE_LABEL, deliverableState, todayInManila } from "@/lib/deliverable";
import { PSO_OFFICES, dueFor } from "@/lib/types";
import type { FocalAssignment, PapActivity, PapSubmission } from "@/lib/types";
import { MinusCircle } from "lucide-react";
import { CategoryRow, PeriodRow, StatusPill, tdCls, thCls } from "./monitoring-ui";

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

const PROVINCE_SHORT: Record<string, string> = {
  "Davao del Norte": "DDN",
  "Davao del Sur":   "DDS",
  "Davao Oriental":  "DO",
  "Davao de Oro":    "DDO",
  "Davao Occidental":"DOcc",
  "Davao City":      "DC",
};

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

interface Props {
  activities: PapActivity[];
  submissions: PapSubmission[];
  focal: FocalAssignment[];
  /** Provinces and domains the PAP covers (default: the five provinces). */
  offices?: string[];
  onSelectProvince: (office: string) => void;
}

function fmtDate(iso: string | null) {
  if (!iso) return null;
  const [y, m, d] = iso.split("-");
  return `${m}/${d}/${y}`;
}

function StatusCell({
  deadline,
  sub,
  office,
  today,
  onSelect,
}: {
  deadline: string;
  sub: PapSubmission | undefined;
  office: string;
  today: string;
  onSelect: () => void;
}) {
  const state = deliverableState(deadline, sub?.actual_submission, today);
  const submitted = state === "on_time" || state === "late";
  return (
    <button
      type="button"
      onClick={onSelect}
      title={`${office} — ${DELIVERABLE_LABEL[state]}. Open ${office}'s tab.`}
      className="rounded-full transition-opacity hover:opacity-80 cursor-pointer"
    >
      <StatusPill state={state}>{submitted ? fmtDate(sub!.actual_submission) : undefined}</StatusPill>
    </button>
  );
}

export default function AllProvincesTab({ activities, submissions, focal, offices = PSO_OFFICES, onSelectProvince }: Props) {
  const today = todayInManila();
  const subMap = new Map<string, PapSubmission>();
  for (const s of submissions) {
    subMap.set(`${s.pap_monitoring_id}__${s.office}`, s);
  }

  if (activities.length === 0) {
    return (
      <div className="rounded-lg border border-dashed border-border bg-surface py-14 text-center">
        <MinusCircle size={28} className="mx-auto mb-2 text-ink-400/30" />
        <p className="text-sm text-ink-400">No deliverables yet. Add them in PAP Configuration.</p>
      </div>
    );
  }

  const hierarchicalGroups = groupActivitiesHierarchical(activities);
  const colCount = 2 + offices.length;

  return (
    <div className="flex flex-col gap-2">
      <div className="overflow-x-auto rounded-lg border border-border bg-surface">
        <table className="min-w-full text-sm">
          <thead className="border-b border-border">
            <tr>
              <th className={`${thCls} min-w-[240px]`}>Deliverable</th>
              <th className={thCls}>Due</th>
              {offices.map((office) => {
                // Each province and domain (Davao City) has its own focal persons.
                const a = focal.find((f) => f.office === office);
                return (
                  <th key={office} className={`${thCls} text-center`}>
                    <button
                      type="button"
                      onClick={() => onSelectProvince(office)}
                      className="font-semibold text-ink-700 hover:text-accent cursor-pointer"
                      title={`Open ${office}`}
                    >
                      {PROVINCE_SHORT[office] ?? office}
                    </button>
                    <span
                      className={`mx-auto mt-0.5 block max-w-[120px] truncate font-normal ${a?.focal_name ? "text-ink-400" : "text-amber-700"}`}
                      title={a?.focal_name ? `Focal: ${a.focal_name}${a.alternate_name ? ` · Alternate: ${a.alternate_name}` : ""}` : "No focal person yet"}
                    >
                      {a?.focal_name ?? "No focal yet"}
                    </span>
                  </th>
                );
              })}
            </tr>
          </thead>
          {hierarchicalGroups.map((cat) => (
            <tbody key={cat.key}>
              <CategoryRow
                catKey={cat.key}
                title={cat.title}
                count={cat.subGroups.reduce((n, g) => n + g.activities.length, 0)}
                colSpan={colCount}
              />
              {cat.subGroups.map((subGroup) => (
                <Fragment key={subGroup.key}>
                  {cat.key !== "one-time" && (
                    <PeriodRow title={subGroup.title} count={subGroup.activities.length} colSpan={colCount} />
                  )}
                  {subGroup.activities.map((act) => (
                    <tr key={act.id} className="border-t border-border/50 transition-colors hover:bg-ink-50/40">
                      <td className={`${tdCls} max-w-[320px]`}>
                        <span className="line-clamp-2 leading-snug text-ink">{act.output_deliverable}</span>
                      </td>
                      <td className={`${tdCls} whitespace-nowrap`}>
                        <span className="font-mono text-xs text-ink-700">{fmtDate(act.deadline)}</span>
                      </td>
                      {offices.map((office) => {
                        const sub = subMap.get(`${act.id}__${office}`);
                        // The province's own due end date, if RSSO set one.
                        const due = dueFor(act, sub);
                        return (
                          <td key={office} className={`${tdCls} text-center`}>
                            <StatusCell
                              deadline={due.end ?? act.deadline}
                              today={today}
                              sub={sub}
                              office={office}
                              onSelect={() => onSelectProvince(office)}
                            />
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </Fragment>
              ))}
            </tbody>
          ))}
        </table>
      </div>
      <p className="text-[11px] text-ink-400">
        Submitted deliverables show their actual end date. Click a status or a province to open its tab.
      </p>
    </div>
  );
}
