import Link from "next/link";
import DesignationBadge from "@/components/designation-badge";
import { serviceTitle, type Assignment, type Profile } from "@/lib/profile";
import { REGIONAL_FOCAL, fmtDate } from "@/lib/types";

// A year's assigned PAPs with their totals. The totals and the list always come from the
// same response, so they always describe the same year. Shared by My Profile and Personnel
// Profiles; the year control is passed in (a link on My Profile, a button on Personnel Profiles).
export default function AssignedProjects({
  profile,
  yearControl,
  self,
  pending = false,
}: {
  profile: Profile;
  yearControl: React.ReactNode;
  /** The viewer's own profile: "You aren't…" instead of "<Name> isn't…". */
  self: boolean;
  /** Another year is loading: the current figures are dimmed until it arrives. */
  pending?: boolean;
}) {
  const { summary, assignments, year, account } = profile;
  const stats = [
    { label: "Assigned PAPs", value: summary.total },
    { label: "As primary", value: summary.primary },
    { label: "As alternate", value: summary.alternate },
    { label: "Services", value: summary.services },
  ];
  return (
    <section aria-busy={pending}>
      <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
        <h2 className="font-display font-semibold text-base">Assigned projects in {year}</h2>
        {yearControl}
      </div>

      <div className={pending ? "opacity-50 transition-opacity" : "transition-opacity"}>
        <dl className="grid grid-cols-2 sm:grid-cols-4 gap-y-4 py-3 border-y border-border mb-4">
          {stats.map((s) => (
            <div key={s.label} className="flex flex-col-reverse sm:px-4 sm:border-l border-border sm:first:border-l-0 sm:first:pl-0">
              <dt className="text-xs text-ink-400 mt-0.5">{s.label}</dt>
              <dd className="font-mono text-xl font-medium text-ink">{s.value}</dd>
            </div>
          ))}
        </dl>

        {assignments.length === 0 ? (
          <div className="py-4 text-sm">
            <p className="text-ink-700">
              {self ? "You aren't" : `${account.name} isn't`} a focal person or alternate for any {year} PAP.
            </p>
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
            <AssignmentsTable assignments={assignments} self={self} />
            <AssignmentsList assignments={assignments} self={self} />
          </>
        )}
        <p className="mt-3 text-xs text-ink-400">
          {`Taken from each ${year} PAP's focal persons. If a focal person was replaced during the year, only the latest is kept here; earlier changes are in the PAP's History.`}
        </p>
      </div>
    </section>
  );
}

function officeLabel(office: string) {
  return office === REGIONAL_FOCAL ? "Regional (all provinces)" : office;
}

/** Each office of the PAP, and who the person shares it with. */
function OfficeLines({ a, self }: { a: Assignment; self: boolean }) {
  const mixed = new Set(a.offices.map((o) => o.designation)).size > 1;
  return (
    <ul className="space-y-1">
      {a.offices.map((o) => (
        <li key={o.office}>
          <span className="text-ink">{officeLabel(o.office)}</span>
          {mixed && <span className="text-ink-400">{` · ${self ? "you are " : ""}${o.designation}`}</span>}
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

function AssignmentsTable({ assignments, self }: { assignments: Assignment[]; self: boolean }) {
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
                <OfficeLines a={a} self={self} />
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
function AssignmentsList({ assignments, self }: { assignments: Assignment[]; self: boolean }) {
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
            <OfficeLines a={a} self={self} />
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
