import Avatar from "@/components/avatar";
import { statusStyles } from "@/components/personnel-card";
import { accountLabel, type ProfileAccount } from "@/lib/profile";

/** "PSO · Head of office", "RSSO", or "No portal role". */
export function roleLine(a: Pick<ProfileAccount, "portal_role" | "is_office_head">) {
  return [a.portal_role ?? "No portal role", a.is_office_head ? "Head of office" : null].filter(Boolean).join(" · ");
}

// Name, position, office, email, role and status. Shared by My Profile and the Personnel Directory.
export default function ProfileHeader({ account: a, actions }: { account: ProfileAccount; actions?: React.ReactNode }) {
  const status = statusStyles[a.status] ?? statusStyles["in-office"];
  const inactive = a.personnel_status === "inactive";
  const accountDot =
    a.account_status === "active" ? "bg-accent" : a.account_status === "deactivated" ? "bg-red-500" : "bg-ink-400/50";
  return (
    <section className="flex flex-wrap items-center gap-4 sm:gap-5 pb-5 border-b border-border">
      <Avatar name={a.name} photoUrl={a.photo_url} className="w-14 h-14 text-base sm:w-16 sm:h-16 sm:text-lg" />
      <div className="min-w-0 flex-1">
        <h2 className="font-display font-semibold text-lg sm:text-xl leading-tight">{a.name}</h2>
        {a.role && <p className="text-sm text-ink-700 mt-0.5">{a.role}</p>}
        <p className="text-xs text-ink-400 mt-0.5 break-all">
          {[a.office, a.email].filter(Boolean).join(" · ")}
        </p>
        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
          <span className="font-mono uppercase tracking-wide text-accent-600">{roleLine(a)}</span>
          <span className="inline-flex items-center gap-1.5 text-ink-700">
            <span className={`w-1.5 h-1.5 rounded-full ${accountDot}`} aria-hidden="true" />
            {accountLabel(a.account_status)}
          </span>
          {inactive ? (
            <span className="rounded border border-border px-1.5 py-0.5 font-mono uppercase tracking-wide text-ink-400">
              Inactive personnel
            </span>
          ) : (
            <span className={`inline-flex items-center gap-1.5 ${status.text}`}>
              <span className={`w-1.5 h-1.5 rounded-full ${status.dot}`} aria-hidden="true" />
              {status.label} today
            </span>
          )}
        </div>
      </div>
      {actions && <div className="w-full">{actions}</div>}
    </section>
  );
}
