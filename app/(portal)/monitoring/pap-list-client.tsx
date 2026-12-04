"use client";

import Link from "next/link";
import { ArrowRight, FileBarChart, Clock, UserRound } from "lucide-react";
import { PAP_SERVICES, PSO_OFFICES, REGIONAL_FOCAL } from "@/lib/types";
import type { FocalAssignment, Pap } from "@/lib/types";

interface Props {
  paps: Pap[];
  year: number;
  focal: FocalAssignment[];
  /** A PSO account's province: its cards show only that province's focal persons. */
  userOffice: string | null;
}

const PROVINCE_SHORT: Record<string, string> = {
  "Davao del Norte": "DDN",
  "Davao del Sur": "DDS",
  "Davao Oriental": "DO",
  "Davao de Oro": "DDO",
  "Davao Occidental": "DOcc",
};

/** The regional focal person and alternate of a PAP, on its card. */
function RegionalLine({ focal }: { focal: FocalAssignment[] }) {
  const a = focal.find((f) => f.office === REGIONAL_FOCAL);
  return (
    <p className="flex items-baseline gap-1.5 text-[11px] leading-snug min-w-0">
      <span className="font-mono text-[10px] text-ink-400 w-9 shrink-0" title="Regional (RSSO)">
        REG
      </span>
      {a?.focal_name ? (
        <span className="text-ink truncate">
          <span className="font-medium">{a.focal_name}</span>
          {a.alternate_name && <span className="text-ink-400"> · alt. {a.alternate_name}</span>}
        </span>
      ) : (
        <span className="text-amber-700">No regional focal person yet</span>
      )}
    </p>
  );
}

/** Focal person names on a PAP card: one line per province (or only the PSO's own). */
function FocalLines({ focal, offices }: { focal: FocalAssignment[]; offices: readonly string[] }) {
  return (
    <div className="space-y-0.5">
      <RegionalLine focal={focal} />
      {offices.map((office) => {
        const a = focal.find((f) => f.office === office);
        return (
          <p key={office} className="flex items-baseline gap-1.5 text-[11px] leading-snug min-w-0">
            <span className="font-mono text-[10px] text-ink-400 w-9 shrink-0" title={office}>
              {PROVINCE_SHORT[office] ?? office}
            </span>
            {a?.focal_name ? (
              <span className="text-ink truncate" title={a.alternate_name ? `Alternate: ${a.alternate_name}` : undefined}>
                {a.focal_name}
                {offices.length === 1 && a.alternate_name && (
                  <span className="text-ink-400"> · alt. {a.alternate_name}</span>
                )}
              </span>
            ) : (
              <span className="text-amber-700">No focal person yet</span>
            )}
          </p>
        );
      })}
    </div>
  );
}

const NO_SERVICE = "No service yet";

function fmtDate(iso: string) {
  const d = new Date(iso);
  return d.toLocaleDateString("en-PH", { year: "numeric", month: "short", day: "numeric" });
}

// Services in their official order, then any PAPs without a service at the end.
function groupByService(paps: Pap[]): { service: string; paps: Pap[] }[] {
  const order: string[] = [...PAP_SERVICES];
  const groups = new Map<string, Pap[]>();
  paps.forEach((pap) => {
    const key = pap.service && order.includes(pap.service) ? pap.service : NO_SERVICE;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(pap);
  });
  return [...order, NO_SERVICE]
    .filter((service) => groups.has(service))
    .map((service) => ({
      service,
      paps: groups.get(service)!.sort((a, b) => a.name.localeCompare(b.name)),
    }));
}

export default function PapListClient({ paps, year, focal, userOffice }: Props) {
  const offices: readonly string[] = userOffice ? [userOffice] : PSO_OFFICES;
  if (paps.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-24 text-center">
        <FileBarChart size={40} className="text-ink-400/30 mb-4" />
        <p className="font-mono text-[11px] uppercase tracking-widest text-ink-400/50">
          No PAPs for {year}
        </p>
      </div>
    );
  }

  const groups = groupByService(paps);

  return (
    <div className="space-y-8">
      {groups.map((group) => (
        <section key={group.service}>
          <div className="flex items-baseline gap-3 mb-3 pb-2 border-b border-border">
            <h2
              className={`font-mono text-[11px] uppercase tracking-widest font-semibold ${
                group.service === NO_SERVICE ? "text-amber-700" : "text-ink"
              }`}
            >
              {group.service}
            </h2>
            <span className="font-mono text-[10px] text-ink-400">
              {group.paps.length} PAP{group.paps.length !== 1 ? "s" : ""}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {group.paps.map((pap) => (
              <Link
                key={pap.id}
                href={`/monitoring/${pap.id}`}
                className="group relative bg-surface border border-border rounded-xl p-5 hover:border-accent/40 hover:shadow-[0_4px_20px_-4px_rgba(19,33,59,0.12)] transition-all duration-200 flex flex-col gap-3"
              >
                {/* Icon + arrow */}
                <div className="flex items-start justify-between">
                  <div className="w-10 h-10 rounded-lg bg-accent/8 text-accent flex items-center justify-center shrink-0">
                    <FileBarChart size={18} />
                  </div>
                  <ArrowRight
                    size={16}
                    className="text-ink-400/40 group-hover:text-accent group-hover:translate-x-0.5 transition-all duration-200 mt-1"
                  />
                </div>

                {/* PAP name */}
                <div className="flex-1">
                  <h3 className="font-display font-semibold text-sm text-ink leading-snug line-clamp-3">
                    {pap.name}
                  </h3>
                </div>

                {/* Focal persons */}
                <div className="border-t border-border/60 pt-2">
                  <p className="flex items-center gap-1 font-mono text-[10px] uppercase tracking-wider text-ink-400 mb-1">
                    <UserRound size={11} /> Focal person{offices.length > 1 ? "s" : ""}
                  </p>
                  <FocalLines focal={focal.filter((f) => f.pap_id === pap.id)} offices={offices} />
                </div>

                {/* Footer */}
                <div className="flex items-center gap-1.5 text-[10px] font-mono text-ink-400/60">
                  <Clock size={11} />
                  <span>Added {fmtDate(pap.created_at)}</span>
                </div>

                {/* Hover accent bar */}
                <span className="absolute inset-x-0 bottom-0 h-0.5 bg-accent rounded-b-xl scale-x-0 group-hover:scale-x-100 transition-transform duration-200 origin-left" />
              </Link>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
