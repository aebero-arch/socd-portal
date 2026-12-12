import Link from "next/link";
import Avatar from "@/components/avatar";
import DesignationBadge from "@/components/designation-badge";
import PageHeader from "@/components/page-header";
import { statusStyles } from "@/components/personnel-card";
import RetryButton from "@/components/retry-button";
import YearSelect from "@/components/year-select";
import { getProfile, serviceTitle, type Assignment, type Profile, type ProfileAccount } from "@/lib/profile";
import { REGIONAL_FOCAL, fmtDate } from "@/lib/types";

// My profile: the signed-in account's own record and the PAPs it is focal person or
// alternate for. Every signed-in account can open it; it only ever shows the session's own
// account (the API takes no person id) and grants nothing beyond what the account already has.
export default async function ProfilePage({
  searchParams,
}: {
  searchParams: Promise<{ year?: string }>;
}) {
  const { year: yearParam } = await searchParams;
  const asked = Number(yearParam);
  const res = await getProfile(Number.isInteger(asked) && asked >= 2000 && asked <= 2100 ? asked : undefined);

  if (!res.data) {
    return (
      <div className="max-w-5xl">
        <PageHeader title="My profile" />
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <p className="text-red-700">Your profile could not be loaded.</p>
          <RetryButton />
        </div>
      </div>
    );
  }

  const profile = res.data;
  return (
    <div className="max-w-5xl">
      <PageHeader title="My profile" />
      <ProfileHeader account={profile.account} />
      <AccountInformation account={profile.account} />
      <AssignedProjects profile={profile} />
    </div>
  );
}

function roleLine(a: ProfileAccount) {
  return [a.portal_role ?? "No portal role", a.is_office_head ? "Head of office" : null].filter(Boolean).join(" · ");
}

function ProfileHeader({ account: a }: { account: ProfileAccount }) {
  const status = statusStyles[a.status] ?? statusStyles["in-office"];
  return (
    <section className="flex items-center gap-4 sm:gap-5 pb-6 border-b border-border">
      <Avatar name={a.name} photoUrl={a.photo_url} className="w-14 h-14 text-base sm:w-16 sm:h-16 sm:text-lg" />
      <div className="min-w-0">
        <h2 className="font-display font-semibold text-lg sm:text-xl leading-tight">{a.name}</h2>
        {a.role && <p className="text-sm text-ink-700 mt-0.5">{a.role}</p>}
        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-400">
          {a.office && <span>{a.office}</span>}
          <span className="font-mono uppercase tracking-wide text-accent-600">{roleLine(a)}</span>
          <span className="inline-flex items-center gap-1.5 text-ink-700">
            <span className="w-1.5 h-1.5 rounded-full bg-accent" aria-hidden="true" />
            Active
          </span>
          <span className={`inline-flex items-center gap-1.5 ${status.text}`}>
            <span className={`w-1.5 h-1.5 rounded-full ${status.dot}`} aria-hidden="true" />
            {status.label} today
          </span>
        </div>
      </div>
    </section>
  );
}

function AccountInformation({ account: a }: { account: ProfileAccount }) {
  const rows: { label: string; value: React.ReactNode }[] = [
    { label: "Full name", value: a.name },
    { label: "Email address", value: <span className="break-all">{a.email}</span> },
    { label: "Position", value: a.role || "—" },
    { label: "Unit", value: a.unit || "—" },
    { label: "Office", value: a.office || "—" },
    { label: "Portal role", value: roleLine(a) },
    { label: "Account status", value: "Active" },
    ...(a.local_ext ? [{ label: "Local / extension", value: a.local_ext }] : []),
    {
      label: "Sign-in",
      value: a.has_password ? (
        <>
          Email and password ·{" "}
          <Link href="/account" className="text-accent hover:underline">
            Change password
          </Link>
        </>
      ) : (
        "Google only"
      ),
    },
  ];
  return (
    <section className="py-6 border-b border-border">
      <h2 className="font-display font-semibold text-base mb-3">Account information</h2>
      <dl className="grid grid-cols-1 sm:grid-cols-2 sm:gap-x-10">
        {rows.map((r) => (
          <div key={r.label} className="flex gap-4 py-2.5 border-b border-border/60 text-sm">
            <dt className="w-32 shrink-0 text-ink-400">{r.label}</dt>
            <dd className="min-w-0 text-ink">{r.value}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-3 text-xs text-ink-400">
        These details come from the Personnel Directory. Ask an RSSO or SuperAdmin if something needs correcting.
      </p>
    </section>
  );
}

function AssignedProjects({ profile }: { profile: Profile }) {
  const { summary, assignments, year, years } = profile;
  const stats = [
    { label: "Assigned projects", value: summary.total },
    { label: "As primary", value: summary.primary },
    { label: "As alternate", value: summary.alternate },
    { label: "Services", value: summary.services },
  ];
  return (
    <section className="pt-6">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <h2 className="font-display font-semibold text-base">My assigned projects</h2>
        <YearSelect years={years} value={year} basePath="/profile" />
      </div>

      <dl className="grid grid-cols-2 sm:grid-cols-4 gap-y-4 py-4 border-y border-border mb-5">
        {stats.map((s) => (
          <div key={s.label} className="flex flex-col-reverse sm:px-4 sm:border-l border-border sm:first:border-l-0 sm:first:pl-0">
            <dt className="text-xs text-ink-400 mt-0.5">{s.label}</dt>
            <dd className="font-mono text-2xl font-medium text-ink">{s.value}</dd>
          </div>
        ))}
      </dl>

      {assignments.length === 0 ? (
        <div className="py-6 text-sm">
          <p className="text-ink-700">You aren&apos;t a focal person or alternate for any {year} PAP.</p>
          <p className="text-ink-400 mt-1">
            Focal persons are set per province on each PAP in{" "}
            <Link href={`/monitoring?year=${year}`} className="text-accent hover:underline">
              PAP Monitoring
            </Link>
            .
          </p>
        </div>
      ) : (
        <>
          <AssignmentsTable assignments={assignments} />
          <AssignmentsList assignments={assignments} />
        </>
      )}
    </section>
  );
}

function officeLabel(office: string) {
  return office === REGIONAL_FOCAL ? "Regional (all provinces)" : office;
}

/** Who the account shares each office with, e.g. "Davao del Norte · Alternate: J. Cruz". */
function OfficeLines({ a }: { a: Assignment }) {
  const mixed = new Set(a.offices.map((o) => o.designation)).size > 1;
  return (
    <ul className="space-y-1">
      {a.offices.map((o) => (
        <li key={o.office}>
          <span className="text-ink">{officeLabel(o.office)}</span>
          {mixed && <span className="text-ink-400"> · you are {o.designation}</span>}
          <span className="block text-xs text-ink-400">
            {o.designation === "primary" ? "Alternate" : "Focal person"}: {o.partner_name ?? "not set"}
          </span>
        </li>
      ))}
    </ul>
  );
}

function Progress({ a }: { a: Assignment }) {
  if (a.total === 0) return <span className="text-ink-400">No deliverables yet</span>;
  return (
    <span>
      <span className="font-mono">
        {a.submitted} / {a.total}
      </span>{" "}
      <span className="text-ink-400">submitted</span>
      {a.overdue > 0 && <span className="block text-xs text-red-700">{a.overdue} overdue</span>}
    </span>
  );
}

function AssignmentsTable({ assignments }: { assignments: Assignment[] }) {
  return (
    <div className="hidden md:block overflow-x-auto border border-border rounded-lg bg-surface">
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left text-xs text-ink-400 border-b border-border">
            <th className="px-3 py-2 font-medium">PAP</th>
            <th className="px-3 py-2 font-medium">Designation</th>
            <th className="px-3 py-2 font-medium">Office</th>
            <th className="px-3 py-2 font-medium">Deliverables</th>
            <th className="px-3 py-2 font-medium whitespace-nowrap">Next due</th>
          </tr>
        </thead>
        <tbody>
          {assignments.map((a) => (
            <tr key={a.pap_id} className="border-b border-border last:border-0 align-top">
              <td className="px-3 py-2.5">
                <Link href={`/monitoring/${a.pap_id}`} className="font-medium text-ink hover:text-accent hover:underline">
                  {a.pap_name}
                </Link>
                <span className="block text-xs text-ink-400 mt-0.5">
                  {serviceTitle(a.service)} · {a.year}
                </span>
              </td>
              <td className="px-3 py-2.5">
                <DesignationBadge value={a.designation} />
              </td>
              <td className="px-3 py-2.5">
                <OfficeLines a={a} />
              </td>
              <td className="px-3 py-2.5 whitespace-nowrap">
                <Progress a={a} />
              </td>
              <td className="px-3 py-2.5 whitespace-nowrap text-ink-700">{a.next_due ? fmtDate(a.next_due) : "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// Phones: the same rows stacked, without a sideways-scrolling table.
function AssignmentsList({ assignments }: { assignments: Assignment[] }) {
  return (
    <ul className="md:hidden divide-y divide-border border-y border-border">
      {assignments.map((a) => (
        <li key={a.pap_id} className="py-3 text-sm">
          <div className="flex items-start justify-between gap-3">
            <Link href={`/monitoring/${a.pap_id}`} className="font-medium text-ink hover:text-accent hover:underline">
              {a.pap_name}
            </Link>
            <DesignationBadge value={a.designation} />
          </div>
          <p className="text-xs text-ink-400 mt-0.5">
            {serviceTitle(a.service)} · {a.year}
          </p>
          <div className="mt-2">
            <OfficeLines a={a} />
          </div>
          <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs">
            <Progress a={a} />
            {a.next_due && <span className="text-ink-700">Next due {fmtDate(a.next_due)}</span>}
          </div>
        </li>
      ))}
    </ul>
  );
}
