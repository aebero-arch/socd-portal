"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Eye, EyeOff, Loader2 } from "lucide-react";
import { setRatingRelease } from "@/lib/monitoring-actions";

/**
 * RSSO's switch for one year, on the PAP Monitoring page: show or hide that year's
 * ratings from PSO accounts. Hidden means PSO accounts don't see the rating columns
 * on PAP Monitoring for that year's PAPs.
 */
export default function ReleaseSwitch({ year, released }: { year: number; released: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function toggle() {
    const next = !released;
    const question = next
      ? `Show the ${year} ratings to PSO accounts? Each province will see the rating columns for its own PAPs on PAP Monitoring.`
      : `Hide the ${year} ratings from PSO accounts?`;
    if (!confirm(question)) return;
    setBusy(true);
    setError(null);
    const res = await setRatingRelease(year, next);
    setBusy(false);
    if (!res.success) {
      setError(res.error || "Could not save. Please try again.");
      return;
    }
    router.refresh();
  }

  return (
    <div className="flex flex-col items-end gap-1">
      <button
        type="button"
        role="switch"
        aria-checked={released}
        onClick={toggle}
        disabled={busy}
        className={`inline-flex h-8 items-center gap-1.5 rounded-md border px-3 text-xs font-medium transition-colors cursor-pointer disabled:opacity-60 ${
          released
            ? "border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100"
            : "border-border bg-surface text-ink-700 hover:bg-ink-50 hover:text-ink"
        }`}
        title={released ? "PSO accounts can see these ratings. Click to hide them." : "PSO accounts can't see these ratings yet. Click to show them."}
      >
        {busy ? <Loader2 size={13} className="animate-spin" /> : released ? <Eye size={13} /> : <EyeOff size={13} />}
        {released ? "Ratings visible to PSO" : "Ratings hidden from PSO"}
      </button>
      {error && <p className="text-[11px] text-red-600">{error}</p>}
    </div>
  );
}
