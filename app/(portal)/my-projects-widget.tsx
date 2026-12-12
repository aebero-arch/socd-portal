import Link from "next/link";
import DesignationBadge from "@/components/designation-badge";
import type { Profile } from "@/lib/profile";

const SHOWN = 4;

// Dashboard: a short list of the PAPs the account is focal person or alternate for,
// linking to the full list on My profile.
export default function MyProjectsWidget({ profile }: { profile: Profile | null }) {
  return (
    <section className="mt-9">
      <div className="mb-3 flex items-baseline justify-between gap-3">
        <h2 className="font-display font-semibold text-base">
          My assigned projects
          {profile && (
            <span className="ml-2 font-mono text-xs font-normal text-ink-400">
              {profile.summary.total} in {profile.year}
            </span>
          )}
        </h2>
        <Link href="/profile" className="font-mono text-[11px] text-accent hover:underline">
          View all
        </Link>
      </div>

      {!profile ? (
        <p className="text-sm text-ink-400">
          Your assigned projects could not be loaded.{" "}
          <Link href="/profile" className="text-accent hover:underline">
            Open My profile
          </Link>
        </p>
      ) : profile.assignments.length === 0 ? (
        <p className="text-sm text-ink-400">You aren&apos;t a focal person or alternate for any {profile.year} PAP.</p>
      ) : (
        <ul className="divide-y divide-border border-y border-border">
          {profile.assignments.slice(0, SHOWN).map((a) => (
            <li key={a.pap_id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
              <Link href={`/monitoring/${a.pap_id}`} className="min-w-0 truncate text-ink hover:text-accent hover:underline">
                {a.pap_name}
              </Link>
              <span className="flex shrink-0 items-center gap-3">
                {a.overdue > 0 && <span className="hidden sm:inline text-xs text-red-700">{a.overdue} overdue</span>}
                <DesignationBadge value={a.designation} />
              </span>
            </li>
          ))}
          {profile.assignments.length > SHOWN && (
            <li className="py-2.5 text-xs">
              <Link href="/profile" className="text-accent hover:underline">
                {profile.assignments.length - SHOWN} more on My profile
              </Link>
            </li>
          )}
        </ul>
      )}
    </section>
  );
}
