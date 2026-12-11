"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Lock, LockOpen, Loader2 } from "lucide-react";
import { setYearLock } from "@/lib/rating-settings-actions";

/**
 * RSSO's and SuperAdmin's lock for one year, on the PAP Monitoring page. Locked:
 * the year's activities, dates, scores and rating settings can't change.
 */
export default function LockSwitch({ year, locked }: { year: number; locked: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function toggle() {
    const next = !locked;
    const question = next
      ? `Lock ${year}? Nobody can change its activities, dates, scores or rating settings until it is unlocked.`
      : `Unlock ${year}? Its activities, dates, scores and rating settings can be changed again.`;
    if (!confirm(question)) return;
    setBusy(true);
    setError(null);
    const res = await setYearLock(year, next);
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
        aria-checked={locked}
        onClick={toggle}
        disabled={busy}
        className={`inline-flex h-8 items-center gap-1.5 rounded-md border px-3 text-xs font-medium transition-colors cursor-pointer disabled:opacity-60 ${
          locked
            ? "border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100"
            : "border-border bg-surface text-ink-700 hover:bg-ink-50 hover:text-ink"
        }`}
        title={locked ? `${year} is locked. Click to unlock it.` : `Lock ${year} once its ratings are final.`}
      >
        {busy ? <Loader2 size={13} className="animate-spin" /> : locked ? <Lock size={13} /> : <LockOpen size={13} />}
        {locked ? "Locked" : "Lock year"}
      </button>
      {error && <p className="text-[11px] text-red-600">{error}</p>}
    </div>
  );
}
