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
        className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-md border text-xs font-mono transition-colors cursor-pointer disabled:opacity-60 ${
          released
            ? "bg-emerald-50 border-emerald-300 text-emerald-800 hover:bg-emerald-100"
            : "bg-surface border-border text-ink-400 hover:text-ink hover:border-ink/30"
        }`}
        title={released ? "PSO accounts can see these ratings. Click to hide them." : "PSO accounts can't see these ratings yet. Click to show them."}
      >
        {busy ? <Loader2 size={14} className="animate-spin" /> : released ? <Eye size={14} /> : <EyeOff size={14} />}
        {released ? `${year} ratings visible to PSO` : `${year} ratings hidden from PSO`}
      </button>
      {error && <p className="text-[11px] text-red-600">{error}</p>}
    </div>
  );
}
