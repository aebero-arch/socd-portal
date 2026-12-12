// Shown while My profile loads: the header, the account details and the project list.
export default function ProfileLoading() {
  return (
    <div className="max-w-5xl animate-pulse" role="status" aria-live="polite" aria-label="Loading">
      <div className="h-7 w-40 rounded bg-ink/10 mb-6" />
      <div className="flex items-center gap-5 pb-6 border-b border-border">
        <div className="w-16 h-16 rounded-full bg-ink/10" />
        <div className="space-y-2">
          <div className="h-5 w-56 max-w-full rounded bg-ink/10" />
          <div className="h-4 w-40 rounded bg-ink/[0.07]" />
        </div>
      </div>
      <div className="py-6 border-b border-border grid grid-cols-1 sm:grid-cols-2 gap-x-10 gap-y-3">
        {Array.from({ length: 8 }).map((_, i) => (
          <div key={i} className="h-5 rounded bg-ink/[0.07]" />
        ))}
      </div>
      <div className="pt-6 space-y-3">
        <div className="h-5 w-48 rounded bg-ink/10" />
        <div className="h-16 rounded bg-ink/[0.07]" />
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="h-12 rounded-lg border border-border bg-surface" />
        ))}
      </div>
      <span className="sr-only">Loading…</span>
    </div>
  );
}
