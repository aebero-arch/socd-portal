import Link from "next/link";
import { statusStyles } from "@/components/personnel-card";
import { accountLabel, type ProfileAccount } from "@/lib/profile";
import { roleLine } from "./profile-header";

type Row = { label: string; value: React.ReactNode };

function Section({ title, rows }: { title: string; rows: Row[] }) {
  return (
    <div>
      <h3 className="font-mono text-[11px] uppercase tracking-wide text-ink-400 mb-1">{title}</h3>
      <dl>
        {rows.map((r) => (
          <div key={r.label} className="flex gap-4 py-2 border-b border-border/60 text-sm">
            <dt className="w-32 shrink-0 text-ink-400">{r.label}</dt>
            <dd className="min-w-0 text-ink">{r.value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

// A person's directory and account details, in four groups. Only fields the Personnel
// Directory already holds. Shared by My Profile and the Personnel Directory; sign-in details
// appear only on the viewer's own profile (the API leaves them out for anyone else).
export default function ProfileInformation({ account: a, self }: { account: ProfileAccount; self: boolean }) {
  const status = statusStyles[a.status] ?? statusStyles["in-office"];
  const signIn: Row[] =
    self && a.has_password !== undefined
      ? [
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
        ]
      : [];
  return (
    <div>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-x-10 gap-y-5">
        <Section
          title="Personal information"
          rows={[
            { label: "Full name", value: a.name },
            { label: "Email address", value: <span className="break-all">{a.email}</span> },
          ]}
        />
        <Section
          title="Employment and position"
          rows={[
            { label: "Position", value: a.role || "—" },
            { label: "Unit", value: a.unit || "—" },
            ...(a.portal_role === "PSO" ? [{ label: "Head of office", value: a.is_office_head ? "Yes" : "No" }] : []),
          ]}
        />
        <Section
          title="Office assignment"
          rows={[
            { label: "Office", value: a.office || "—" },
            ...(a.local_ext ? [{ label: "Local / extension", value: a.local_ext }] : []),
          ]}
        />
        <Section
          title="System account"
          rows={[
            { label: "Portal role", value: roleLine(a) },
            { label: "Account status", value: accountLabel(a.account_status) },
            { label: "Personnel status", value: a.personnel_status === "inactive" ? "Inactive" : "Active" },
            { label: "Status today", value: status.label },
            ...signIn,
          ]}
        />
      </div>
      <p className="mt-4 text-xs text-ink-400">
        These details come from the Personnel Directory.
        {self ? " Ask an RSSO or SuperAdmin if something needs correcting." : ""}
      </p>
    </div>
  );
}
