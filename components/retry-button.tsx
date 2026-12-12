"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";

// Reloads the page's server data after a failed load.
export default function RetryButton() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  return (
    <button
      type="button"
      onClick={() => startTransition(() => router.refresh())}
      disabled={pending}
      className="rounded-md border border-border bg-surface px-3 py-1.5 text-xs font-medium text-ink hover:bg-ink/5 disabled:opacity-50 cursor-pointer"
    >
      {pending ? "Trying again…" : "Try again"}
    </button>
  );
}
