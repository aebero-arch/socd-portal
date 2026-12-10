"use client";

import { DOMAIN_OFFICES, DOMAIN_PARENT } from "@/lib/types";

/**
 * Provinces (and domains such as Davao City) a PAP covers. A domain sits under its
 * province and can only be ticked with it. Provinces left out get no tab in PAP
 * Monitoring and are left out of the ratings.
 */
export default function CoveragePicker({
  value,
  onChange,
}: {
  value: string[];
  onChange: (next: string[]) => void;
}) {
  function toggle(office: string) {
    const on = value.includes(office);
    let next = on ? value.filter((o) => o !== office) : [...value, office];
    // Unticking a province also unticks its domains; ticking a domain ticks its province.
    if (on) next = next.filter((o) => DOMAIN_PARENT[o] !== office);
    if (!on && DOMAIN_PARENT[office] && !next.includes(DOMAIN_PARENT[office])) next.push(DOMAIN_PARENT[office]);
    onChange(DOMAIN_OFFICES.filter((o) => next.includes(o)));
  }

  return (
    <div>
      <label className="block text-[10px] font-mono uppercase tracking-wider text-ink-400 mb-1">
        Provinces covered
      </label>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1.5 rounded-md border border-border bg-background px-3 py-2">
        {DOMAIN_OFFICES.map((office) => {
          const parent = DOMAIN_PARENT[office];
          return (
            <label
              key={office}
              className={`flex items-center gap-2 text-sm text-ink cursor-pointer ${parent ? "sm:col-start-2" : ""}`}
            >
              <input
                type="checkbox"
                checked={value.includes(office)}
                onChange={() => toggle(office)}
                className="cursor-pointer"
              />
              {office}
              {parent && <span className="text-[11px] text-ink-400">domain under {parent}</span>}
            </label>
          );
        })}
      </div>
      <p className="mt-1 text-[11px] text-ink-400">
        Provinces left out get no tab in PAP Monitoring and are left out of their ratings (not counted as 0).
      </p>
    </div>
  );
}
