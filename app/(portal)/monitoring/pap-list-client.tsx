"use client";

import { useState } from "react";
import Link from "next/link";
import { ChevronRight, FileBarChart, Search } from "lucide-react";
import { PAP_SERVICES, REGIONAL_FOCAL, papCoverage, provinceOf } from "@/lib/types";
import type { FocalAssignment, Pap } from "@/lib/types";

interface Props {
  paps: Pap[];
  year: number;
  focal: FocalAssignment[];
  /** A PSO account's province: its rows show only that province's focal persons. */
  userOffice: string | null;
}

const SHORT: Record<string, string> = {
  "Davao del Norte": "DDN",
  "Davao del Sur": "DDS",
  "Davao Oriental": "DO",
  "Davao de Oro": "DDO",
  "Davao Occidental": "DOcc",
  "Davao City": "DC",
};

const NO_SERVICE = "No service yet";

/** Service names are long and upper-case in the data; shown in title case. */
function serviceTitle(s: string) {
  return s.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
}

function fmtDate(iso: string) {
  return new Date(iso).toLocaleDateString("en-PH", { year: "numeric", month: "short", day: "numeric" });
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

/** RSSO view: the regional focal person, then one small marker per province covered. */
function FocalOverview({ pap, focal }: { pap: Pap; focal: FocalAssignment[] }) {
  const regional = focal.find((f) => f.office === REGIONAL_FOCAL);
  const offices = papCoverage(pap);
  const set = offices.filter((o) => focal.some((f) => f.office === o && f.focal_name)).length;
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs">
      <span className="min-w-0 truncate">
        <span className="text-ink-400">Regional </span>
        {regional?.focal_name ? (
          <span className="text-ink-700">{regional.focal_name}</span>
        ) : (
          <span className="text-amber-700">not set</span>
        )}
      </span>
      <span className="flex items-center gap-1" aria-label={`Provincial focal persons set: ${set} of ${offices.length}`}>
        {offices.map((o) => {
          const a = focal.find((f) => f.office === o);
          return (
            <span
              key={o}
              title={a?.focal_name ? `${o}: ${a.focal_name}${a.alternate_name ? ` · alternate ${a.alternate_name}` : ""}` : `${o}: no focal person yet`}
              className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${
                a?.focal_name ? "bg-accent-50 text-accent-600" : "border border-dashed border-amber-300 text-amber-700"
              }`}
            >
              {SHORT[o] ?? o}
            </span>
          );
        })}
      </span>
    </div>
  );
}

/** PSO view: the focal person and alternate for the account's province (and its domains). */
function MyFocal({ pap, focal, userOffice }: { pap: Pap; focal: FocalAssignment[]; userOffice: string }) {
  const mine = papCoverage(pap).filter((o) => provinceOf(o) === userOffice);
  if (mine.length === 0) return <span className="text-xs text-ink-400">Not run in {userOffice}</span>;
  return (
    <div className="space-y-0.5 text-xs">
      {mine.map((o) => {
        const a = focal.find((f) => f.office === o);
        return (
          <p key={o} className="min-w-0 truncate">
            {mine.length > 1 && <span className="text-ink-400">{SHORT[o] ?? o} </span>}
            {a?.focal_name ? (
              <>
                <span className="text-ink-700">{a.focal_name}</span>
                {a.alternate_name && <span className="text-ink-400"> · alt. {a.alternate_name}</span>}
              </>
            ) : (
              <span className="text-amber-700">No focal person yet</span>
            )}
          </p>
        );
      })}
    </div>
  );
}

export default function PapListClient({ paps, year, focal, userOffice }: Props) {
  const [query, setQuery] = useState("");

  if (paps.length === 0) {
    return (
      <div className="rounded-lg border border-dashed border-border bg-surface py-20 text-center">
        <FileBarChart size={32} className="mx-auto mb-3 text-ink-400/30" />
        <p className="text-sm font-medium text-ink">No PAPs for {year} yet</p>
        <p className="mt-1 text-xs text-ink-400">PAPs added in PAP Configuration appear here.</p>
      </div>
    );
  }

  const needle = query.trim().toLowerCase();
  const shown = needle ? paps.filter((p) => p.name.toLowerCase().includes(needle)) : paps;
  const groups = groupByService(shown);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <label className="relative block w-full sm:w-80">
          <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-400" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search PAPs"
            aria-label="Search PAPs by name"
            className="h-9 w-full rounded-md border border-border bg-surface pl-9 pr-3 text-sm text-ink placeholder:text-ink-400/70 focus:outline-none focus:ring-2 focus:ring-accent/20"
          />
        </label>
        <p className="text-xs text-ink-400">
          {shown.length} of {paps.length} PAP{paps.length === 1 ? "" : "s"}
        </p>
      </div>

      {groups.length === 0 && (
        <div className="rounded-lg border border-dashed border-border bg-surface py-12 text-center text-sm text-ink-400">
          No PAPs match &ldquo;{query.trim()}&rdquo;.{" "}
          <button type="button" onClick={() => setQuery("")} className="text-accent hover:underline cursor-pointer">
            Clear search
          </button>
        </div>
      )}

      {groups.map((group) => (
        <section key={group.service}>
          <div className="mb-2 flex items-baseline gap-2 px-1">
            <h2 className={`text-xs font-semibold ${group.service === NO_SERVICE ? "text-amber-700" : "text-ink-700"}`}>
              {group.service === NO_SERVICE ? NO_SERVICE : serviceTitle(group.service)}
            </h2>
            <span className="text-xs text-ink-400">{group.paps.length}</span>
          </div>

          <ul className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-surface">
            {group.paps.map((pap) => {
              const papFocal = focal.filter((f) => f.pap_id === pap.id);
              return (
                <li key={pap.id}>
                  <Link
                    href={`/monitoring/${pap.id}`}
                    title={`Added ${fmtDate(pap.created_at)}`}
                    className="group grid grid-cols-1 gap-2 px-4 py-3.5 transition-colors hover:bg-ink-50/60 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)_auto] sm:items-center sm:gap-6"
                  >
                    <span className="text-sm font-medium leading-snug text-ink group-hover:text-accent-600">{pap.name}</span>
                    <span className="min-w-0">
                      {userOffice ? (
                        <MyFocal pap={pap} focal={papFocal} userOffice={userOffice} />
                      ) : (
                        <FocalOverview pap={pap} focal={papFocal} />
                      )}
                    </span>
                    <ChevronRight
                      size={16}
                      className="hidden text-ink-400/50 transition-transform group-hover:translate-x-0.5 group-hover:text-accent sm:block"
                      aria-hidden
                    />
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}
