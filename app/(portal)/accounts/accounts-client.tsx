"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { KeyRound, Search, UserPlus } from "lucide-react";
import { Dialog, DialogActions, FormError } from "@/components/dialog";
import { useSaveStatus } from "@/lib/form-status";
import { accountLabel, type AccountStatus, type PersonnelStatus } from "@/lib/profile";
import { PSO_OFFICES, fmtDate, type PortalRole } from "@/lib/types";
import {
  provisionAccount,
  removeAccountPassword,
  setAccountActive,
  setAccountPassword,
  updateAccount,
} from "./actions";

export type AccountRow = {
  id: string;
  name: string;
  email: string;
  role: string | null;
  office: string | null;
  portal_role: PortalRole | null;
  account_status: AccountStatus | null;
  personnel_status: PersonnelStatus;
  has_password: boolean;
  is_office_head: boolean;
  account_created_at: string | null;
  created_at: string | null;
};

export type AccountsData = {
  summary: { accounts: number; active: number; deactivated: number; not_provisioned: number };
  people: AccountRow[];
};

// Offices each role can be assigned to; the API checks the same lists.
const REGIONAL_OFFICES = ["RSSO", "ORD", "CRASD", "SOCD"];
const ROLE_OFFICES: Record<PortalRole, string[]> = {
  RSSO: REGIONAL_OFFICES,
  PSO: [...PSO_OFFICES],
  SuperAdmin: [...REGIONAL_OFFICES, ...PSO_OFFICES],
};
const officeLabel = (o: string) => (o === "RSSO" ? "RSSO XI (regional office)" : o);
const fitsRole = (role: PortalRole, office: string | null) => !!office && ROLE_OFFICES[role].includes(office);

/** "Google" or "Google and password": any active account signs in with Google under its email. */
const signInLabel = (r: AccountRow) => (r.has_password ? "Google and password" : "Google");

const input =
  "w-full rounded-md border border-border bg-surface px-2.5 py-1.5 text-sm text-ink focus:outline-none focus:ring-2 focus:ring-accent/20";
const label = "block font-mono text-[10px] uppercase tracking-wider text-ink-400 mb-1";

function StatusBadge({ row }: { row: AccountRow }) {
  const s = row.account_status;
  const tone =
    s === "active"
      ? "border-accent/30 bg-accent-50 text-accent-600"
      : s === "deactivated"
        ? "border-red-200 bg-red-50 text-red-700"
        : "border-border text-ink-400";
  return (
    <span className={`inline-block whitespace-nowrap rounded border px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wide ${tone}`}>
      {s === "active" ? "Active" : s === "deactivated" ? "Deactivated" : "Not provisioned"}
    </span>
  );
}

type Open = null | { kind: "provision"; id: string | null } | { kind: "manage"; id: string };

export default function AccountsClient({
  data,
  viewerId,
  viewerIsSuperAdmin,
  headOffice,
  openPerson,
}: {
  data: AccountsData;
  viewerId: string | null;
  viewerIsSuperAdmin: boolean;
  /** Set for a head of office: they provision PSO accounts in this office and manage nothing else. */
  headOffice: string | null;
  openPerson: string | null;
}) {
  const router = useRouter();
  const { summary, people } = data;
  const [search, setSearch] = useState("");
  const [office, setOffice] = useState("");
  const [role, setRole] = useState("");
  const [status, setStatus] = useState("");
  const [auth, setAuth] = useState("");
  const [open, setOpen] = useState<Open>(() => {
    const p = openPerson ? people.find((x) => x.id === openPerson) : undefined;
    if (!p) return null;
    if (p.account_status) return headOffice ? null : { kind: "manage", id: p.id };
    return { kind: "provision", id: p.id };
  });

  const officeOptions = useMemo(
    () => [...new Set(people.map((p) => p.office).filter(Boolean) as string[])].sort(),
    [people],
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return people.filter(
      (p) =>
        (!office || p.office === office) &&
        (!role || (p.portal_role ?? "none") === role) &&
        (!status || (p.account_status ?? "none") === status) &&
        (!auth || (p.account_status && (auth === "password") === p.has_password)) &&
        (!q || [p.name, p.email, p.role].some((v) => (v ?? "").toLowerCase().includes(q))),
    );
  }, [people, search, office, role, status, auth]);

  // A SuperAdmin account is managed by a SuperAdmin only.
  // A head of office only provisions.
  const canManage = (p: AccountRow) => !headOffice && (viewerIsSuperAdmin || p.portal_role !== "SuperAdmin");
  const close = () => {
    setOpen(null);
    window.history.replaceState(null, "", "/accounts");
  };
  const done = () => router.refresh();
  const current = open && open.id ? people.find((p) => p.id === open.id) ?? null : null;

  const stats: [string, number][] = [
    ["Registered accounts", summary.accounts],
    ["Active", summary.active],
    ["Deactivated", summary.deactivated],
    ["Without an account", summary.not_provisioned],
  ];

  return (
    <div>
      <dl className="grid grid-cols-2 sm:grid-cols-4 border border-border rounded-lg bg-surface divide-x divide-y sm:divide-y-0 divide-border mb-6">
        {stats.map(([name, n]) => (
          <div key={name} className="px-4 py-3">
            <dt className="text-xs text-ink-400">{name}</dt>
            <dd className="font-display text-xl font-semibold text-ink">{n}</dd>
          </div>
        ))}
      </dl>

      <div className="flex flex-wrap items-end gap-2 mb-4">
        <label className="relative w-full sm:w-64">
          <span className="sr-only">Search accounts</span>
          <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-400" aria-hidden="true" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Name, email or position"
            className={`${input} pl-8`}
          />
        </label>
        <Filter value={office} onChange={setOffice} label="Office" all="All offices" options={officeOptions.map((o) => [o, o])} />
        <Filter
          value={role}
          onChange={setRole}
          label="System role"
          all="All roles"
          options={[["SuperAdmin", "SuperAdmin"], ["RSSO", "RSSO"], ["PSO", "PSO"], ["none", "No role"]]}
        />
        <Filter
          value={status}
          onChange={setStatus}
          label="Account status"
          all="All statuses"
          options={[["active", "Active"], ["deactivated", "Deactivated"], ["none", "Not provisioned"]]}
        />
        <Filter
          value={auth}
          onChange={setAuth}
          label="Sign-in"
          all="All sign-in methods"
          options={[["google", "Google only"], ["password", "Google and password"]]}
        />
        <button
          type="button"
          onClick={() => setOpen({ kind: "provision", id: null })}
          className="ml-auto inline-flex items-center gap-2 rounded-md bg-ink px-3 py-1.5 text-xs font-mono uppercase tracking-wide text-white hover:bg-ink-700 cursor-pointer"
        >
          <UserPlus size={14} aria-hidden="true" /> Provision account
        </button>
      </div>

      <div className="border border-border rounded-lg bg-surface overflow-x-auto">
        {filtered.length === 0 ? (
          <p className="px-4 py-12 text-center text-sm text-ink-400">No one matches. Try another name or clear the filters.</p>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border bg-ink-50/50 text-left font-mono text-[10px] uppercase tracking-widest text-ink-400">
                <th className="py-2.5 pl-4 pr-3 font-normal">Personnel</th>
                <th className="py-2.5 px-3 font-normal hidden md:table-cell">Email</th>
                <th className="py-2.5 px-3 font-normal hidden sm:table-cell">Office</th>
                <th className="py-2.5 px-3 font-normal">Role</th>
                <th className="py-2.5 px-3 font-normal">Status</th>
                <th className="py-2.5 px-3 font-normal hidden lg:table-cell">Sign-in</th>
                <th className="py-2.5 px-3 font-normal hidden xl:table-cell">Created</th>
                <th className="py-2.5 pl-3 pr-4 font-normal">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((p) => (
                <tr key={p.id} className="border-b border-border last:border-0">
                  <td className="py-2.5 pl-4 pr-3">
                    <p className="font-medium text-ink leading-tight">
                      {p.name}
                      {p.id === viewerId && <span className="ml-1.5 text-xs font-normal text-ink-400">(you)</span>}
                    </p>
                    <p className="text-xs text-ink-400 leading-tight mt-0.5">
                      {p.role || "—"}
                      {p.personnel_status === "inactive" && " · Inactive personnel"}
                    </p>
                    <p className="text-xs text-ink-400 md:hidden break-all">{p.email}</p>
                  </td>
                  <td className="py-2.5 px-3 hidden md:table-cell break-all text-ink-700">{p.email}</td>
                  <td className="py-2.5 px-3 hidden sm:table-cell text-ink-700">{p.office || "—"}</td>
                  <td className="py-2.5 px-3 font-mono text-xs text-ink-700">{p.account_status ? p.portal_role ?? "—" : "—"}</td>
                  <td className="py-2.5 px-3">
                    <StatusBadge row={p} />
                  </td>
                  <td className="py-2.5 px-3 hidden lg:table-cell text-ink-700">{p.account_status ? signInLabel(p) : "—"}</td>
                  <td className="py-2.5 px-3 hidden xl:table-cell text-ink-700 whitespace-nowrap">
                    {p.account_status ? fmtDate(p.account_created_at) : "—"}
                  </td>
                  <td className="py-2.5 pl-3 pr-4 text-right whitespace-nowrap">
                    {p.account_status && headOffice ? null : p.account_status && !canManage(p) ? (
                      <span className="text-xs text-ink-400">SuperAdmin only</span>
                    ) : p.account_status ? (
                      <button
                        type="button"
                        onClick={() => setOpen({ kind: "manage", id: p.id })}
                        className="text-xs text-accent hover:underline cursor-pointer"
                      >
                        {p.account_status === "deactivated" ? "Reactivate" : "Manage"}
                      </button>
                    ) : p.personnel_status === "active" ? (
                      <button
                        type="button"
                        onClick={() => setOpen({ kind: "provision", id: p.id })}
                        className="text-xs text-accent hover:underline cursor-pointer"
                      >
                        Provision
                      </button>
                    ) : (
                      <span className="text-xs text-ink-400">Inactive</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      <p className="mt-3 text-xs text-ink-400">
        {headOffice &&
          `As head of ${headOffice}, you can provision PSO accounts for your office's staff. A SuperAdmin or RSSO changes roles, passwords and activation. `}
        {filtered.length} of {people.length} personnel records. Names, positions and emails are edited in the{" "}
        <Link href="/directory" className="text-accent hover:underline">
          Personnel Directory
        </Link>
        .
      </p>

      {open?.kind === "provision" && (
        <ProvisionDialog
          people={people}
          initial={current}
          viewerIsSuperAdmin={viewerIsSuperAdmin}
          headOffice={headOffice}
          onClose={close}
          onDone={() => {
            close();
            done();
          }}
        />
      )}
      {open?.kind === "manage" && current && (
        <ManageDialog
          row={current}
          self={current.id === viewerId}
          viewerIsSuperAdmin={viewerIsSuperAdmin}
          onClose={close}
          onChanged={done}
        />
      )}
    </div>
  );
}

function Filter({
  value,
  onChange,
  label: name,
  all,
  options,
}: {
  value: string;
  onChange: (v: string) => void;
  label: string;
  all: string;
  options: [string, string][];
}) {
  return (
    <label className="w-[calc(50%-0.25rem)] sm:w-auto">
      <span className="sr-only">{name}</span>
      <select value={value} onChange={(e) => onChange(e.target.value)} className={input}>
        <option value="">{all}</option>
        {options.map(([v, l]) => (
          <option key={v} value={v}>
            {l}
          </option>
        ))}
      </select>
    </label>
  );
}

/** The person's directory details, read-only: they are edited in the Personnel Directory. */
function PersonCard({ row }: { row: AccountRow }) {
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 rounded-md border border-border bg-background px-3 py-2.5 text-sm">
      <dt className="text-ink-400">Name</dt>
      <dd className="text-ink">{row.name}</dd>
      <dt className="text-ink-400">Email</dt>
      <dd className="text-ink break-all">{row.email}</dd>
      <dt className="text-ink-400">Position</dt>
      <dd className="text-ink">{row.role || "—"}</dd>
      <dt className="text-ink-400">Office</dt>
      <dd className="text-ink">{row.office || "—"}</dd>
    </dl>
  );
}

function RoleOffice({
  role,
  office,
  onRole,
  onOffice,
  viewerIsSuperAdmin,
  headOffice = null,
}: {
  role: PortalRole | "";
  office: string;
  onRole: (r: PortalRole) => void;
  onOffice: (o: string) => void;
  viewerIsSuperAdmin: boolean;
  /** A head of office: PSO in their own office, nothing else. */
  headOffice?: string | null;
}) {
  if (headOffice) {
    return (
      <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
        <div>
          <dt className={label}>System role</dt>
          <dd className="text-ink">PSO (provincial office)</dd>
        </div>
        <div>
          <dt className={label}>Office assignment</dt>
          <dd className="text-ink">{headOffice}</dd>
        </div>
      </dl>
    );
  }
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
      <label>
        <span className={label}>System role</span>
        <select value={role} onChange={(e) => onRole(e.target.value as PortalRole)} className={input} required>
          <option value="" disabled>
            — Select —
          </option>
          <option value="RSSO">RSSO (regional office)</option>
          <option value="PSO">PSO (provincial office)</option>
          {viewerIsSuperAdmin && <option value="SuperAdmin">SuperAdmin</option>}
        </select>
      </label>
      <label>
        <span className={label}>Office assignment</span>
        <select value={office} onChange={(e) => onOffice(e.target.value)} className={input} required disabled={!role}>
          <option value="" disabled>
            — Select —
          </option>
          {(role ? ROLE_OFFICES[role] : []).map((o) => (
            <option key={o} value={o}>
              {officeLabel(o)}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}

/** Picks the person's own office when it fits the role, else the role's first office. */
function officeFor(role: PortalRole, current: string | null, previous: string) {
  if (fitsRole(role, previous)) return previous;
  if (fitsRole(role, current)) return current!;
  return ROLE_OFFICES[role][0];
}

function ProvisionDialog({
  people,
  initial,
  viewerIsSuperAdmin,
  headOffice,
  onClose,
  onDone,
}: {
  people: AccountRow[];
  initial: AccountRow | null;
  viewerIsSuperAdmin: boolean;
  headOffice: string | null;
  onClose: () => void;
  onDone: () => void;
}) {
  const candidates = useMemo(
    () =>
      people.filter(
        (p) => !p.account_status && p.personnel_status === "active" && (!headOffice || p.office === headOffice),
      ),
    [people, headOffice],
  );
  const [personId, setPersonId] = useState(initial?.id ?? "");
  const [query, setQuery] = useState("");
  const person = candidates.find((p) => p.id === personId) ?? null;
  const [role, setRole] = useState<PortalRole | "">(headOffice ? "PSO" : "");
  const [office, setOffice] = useState(headOffice ?? "");
  const [method, setMethod] = useState<"google" | "password">("google");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [active, setActive] = useState(true);
  const { busy, error, run, fail } = useSaveStatus();

  const matches = candidates.filter((p) =>
    [p.name, p.email, p.office].some((v) => (v ?? "").toLowerCase().includes(query.trim().toLowerCase())),
  );

  function pick(id: string) {
    setPersonId(id);
    const p = candidates.find((x) => x.id === id);
    // Suggest the role that fits the person's office.
    if (p?.office && !headOffice) {
      const suggested: PortalRole = (PSO_OFFICES as readonly string[]).includes(p.office) ? "PSO" : "RSSO";
      setRole(suggested);
      setOffice(officeFor(suggested, p.office, ""));
    }
  }

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!person || !role || !office) return fail("Choose a person, a system role and an office.");
    if (method === "password" && password !== confirm) return fail("The two passwords don't match.");
    const ok = await run(() =>
      provisionAccount(person.id, {
        portal_role: role,
        office,
        auth: method,
        password: method === "password" ? password : undefined,
        account_status: active ? "active" : "deactivated",
      }),
    );
    if (ok) onDone();
  }

  // Opened from a link for someone who can't be provisioned (already has an account, inactive).
  const unavailable = initial && !candidates.some((p) => p.id === initial.id);

  return (
    <Dialog
      title="Provision account"
      onClose={onClose}
      busy={busy}
      onSubmit={submit}
      footer={<DialogActions onCancel={onClose} busy={busy} label="Provision account" disabled={!person || !!unavailable} />}
    >
      {unavailable ? (
        <p className="text-sm text-ink-700">
          {initial.name} {initial.account_status ? "already has a portal account." : "is marked inactive. Mark them active in the Personnel Directory first."}
        </p>
      ) : !person ? (
        <div>
          <label className="block">
            <span className={label}>Personnel record</span>
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search personnel without an account"
              className={input}
              autoFocus
            />
          </label>
          {candidates.length === 0 ? (
            <p className="mt-3 text-sm text-ink-400">
              Everyone in the directory already has an account. Add the person in the{" "}
              <Link href="/directory" className="text-accent hover:underline">
                Personnel Directory
              </Link>{" "}
              first.
            </p>
          ) : (
            <ul className="mt-2 max-h-64 overflow-y-auto divide-y divide-border rounded-md border border-border">
              {matches.length === 0 && <li className="px-3 py-3 text-sm text-ink-400">No one matches.</li>}
              {matches.map((p) => (
                <li key={p.id}>
                  <button
                    type="button"
                    onClick={() => pick(p.id)}
                    className="w-full px-3 py-2 text-left hover:bg-accent-50/50 cursor-pointer"
                  >
                    <span className="block text-sm text-ink">{p.name}</span>
                    <span className="block text-xs text-ink-400">
                      {[p.role, p.office, p.email].filter(Boolean).join(" · ")}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : (
        <>
          <div>
            <div className="flex items-center justify-between mb-1">
              <span className={label}>Personnel record</span>
              {!initial && (
                <button type="button" onClick={() => setPersonId("")} className="text-xs text-accent hover:underline cursor-pointer">
                  Change
                </button>
              )}
            </div>
            <PersonCard row={person} />
          </div>

          <RoleOffice
            role={role}
            office={office}
            onRole={(r) => {
              setRole(r);
              setOffice(officeFor(r, person.office, office));
            }}
            onOffice={setOffice}
            viewerIsSuperAdmin={viewerIsSuperAdmin}
            headOffice={headOffice}
          />

          <fieldset>
            <legend className={label}>Sign-in</legend>
            <div className="space-y-1.5 text-sm text-ink-700">
              <label className="flex items-start gap-2 cursor-pointer">
                <input type="radio" name="method" checked={method === "google"} onChange={() => setMethod("google")} className="mt-1" />
                <span>
                  Google sign-in with <span className="break-all">{person.email}</span>
                </span>
              </label>
              <label className="flex items-start gap-2 cursor-pointer">
                <input type="radio" name="method" checked={method === "password"} onChange={() => setMethod("password")} className="mt-1" />
                <span>Google sign-in and a portal password</span>
              </label>
            </div>
            {method === "password" && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-2">
                <label>
                  <span className="sr-only">Password</span>
                  <input
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    autoComplete="new-password"
                    minLength={10}
                    maxLength={128}
                    required
                    placeholder="Password (10+ characters)"
                    className={input}
                  />
                </label>
                <label>
                  <span className="sr-only">Repeat password</span>
                  <input
                    type="password"
                    value={confirm}
                    onChange={(e) => setConfirm(e.target.value)}
                    autoComplete="new-password"
                    required
                    placeholder="Repeat password"
                    className={input}
                  />
                </label>
              </div>
            )}
          </fieldset>

          <fieldset>
            <legend className={label}>Account status</legend>
            <div className="flex gap-4 text-sm text-ink-700">
              <label className="flex items-center gap-2 cursor-pointer">
                <input type="radio" name="status" checked={active} onChange={() => setActive(true)} /> Active
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input type="radio" name="status" checked={!active} onChange={() => setActive(false)} /> Deactivated
              </label>
            </div>
          </fieldset>
        </>
      )}
      <FormError message={error} />
    </Dialog>
  );
}

function ManageDialog({
  row,
  self,
  viewerIsSuperAdmin,
  onClose,
  onChanged,
}: {
  row: AccountRow;
  self: boolean;
  viewerIsSuperAdmin: boolean;
  onClose: () => void;
  onChanged: () => void;
}) {
  const [role, setRole] = useState<PortalRole | "">(row.portal_role ?? "");
  const [office, setOffice] = useState(row.office ?? "");
  const [password, setPassword] = useState("");
  const [note, setNote] = useState<string | null>(null);
  const [confirmDeactivate, setConfirmDeactivate] = useState(false);
  const { busy, error, run, fail, reset } = useSaveStatus();
  const deactivated = row.account_status === "deactivated";
  const roleChanged = role !== (row.portal_role ?? "") || office !== (row.office ?? "");

  async function act(action: () => Promise<{ success: boolean; error?: string }>, message: string) {
    setNote(null);
    const ok = await run(action);
    if (ok) {
      setNote(message);
      onChanged();
    }
    return !!ok;
  }

  return (
    <Dialog
      title={`${deactivated ? "Reactivate" : "Manage"} account`}
      onClose={onClose}
      busy={busy}
      size="md"
      footer={
        <button
          type="button"
          onClick={onClose}
          disabled={busy}
          className="px-4 py-1.5 text-xs font-mono text-ink border border-border rounded-md hover:bg-ink/5 disabled:opacity-50 cursor-pointer"
        >
          Close
        </button>
      }
    >
      <div className="flex items-center justify-between gap-3">
        <span className="text-sm text-ink-700">
          {accountLabel(row.account_status)}
          {row.personnel_status === "inactive" && " · Inactive personnel"}
        </span>
        <Link href={`/directory?person=${encodeURIComponent(row.id)}`} className="text-xs text-accent hover:underline">
          Open in Personnel Directory
        </Link>
      </div>
      <PersonCard row={row} />

      <section className="space-y-2">
        <h4 className={label}>Role and office</h4>
        <RoleOffice
          role={role}
          office={office}
          onRole={(r) => {
            setRole(r);
            setOffice(officeFor(r, row.office, office));
            reset();
          }}
          onOffice={(o) => {
            setOffice(o);
            reset();
          }}
          viewerIsSuperAdmin={viewerIsSuperAdmin || row.portal_role === "SuperAdmin"}
        />
        <div className="flex items-center justify-between gap-3">
          <p className="text-xs text-ink-400">A role change signs them out everywhere.</p>
          <button
            type="button"
            disabled={!roleChanged || !role || !office || busy}
            onClick={() => act(() => updateAccount(row.id, role, office), "Role and office saved.")}
            className="rounded-md border border-border px-3 py-1.5 text-xs text-ink hover:border-accent hover:text-accent disabled:opacity-40 cursor-pointer"
          >
            Save role and office
          </button>
        </div>
      </section>

      <section className="space-y-2 border-t border-border pt-4">
        <h4 className={label}>Sign-in · {signInLabel(row)}</h4>
        <p className="text-xs text-ink-400">
          Google sign-in always uses <span className="break-all">{row.email}</span>.{" "}
          {row.has_password ? "Setting a new password signs them out everywhere." : "Add a password if they also need to sign in without Google."}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex-1 min-w-48">
            <span className="sr-only">{row.has_password ? "New password" : "Password"}</span>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="new-password"
              maxLength={128}
              placeholder={row.has_password ? "New password (10+ characters)" : "Password (10+ characters)"}
              className={input}
            />
          </label>
          <button
            type="button"
            disabled={!password || busy}
            onClick={async () => {
              if (password.length < 10) return fail("The password needs at least 10 characters.");
              if (await act(() => setAccountPassword(row.email, password), "Password set.")) setPassword("");
            }}
            className="rounded-md border border-border px-3 py-1.5 text-xs text-ink hover:border-accent hover:text-accent disabled:opacity-40 cursor-pointer"
          >
            {row.has_password ? "Reset password" : "Set password"}
          </button>
          {row.has_password && (
            <button
              type="button"
              disabled={busy}
              onClick={() => act(() => removeAccountPassword(row.id), "Password removed: Google sign-in only.")}
              className="rounded-md px-2 py-1.5 text-xs text-ink-400 hover:text-red-600 disabled:opacity-40 cursor-pointer"
            >
              Remove password
            </button>
          )}
        </div>
      </section>

      <section className="space-y-2 border-t border-border pt-4">
        <h4 className={label}>Account status</h4>
        {deactivated ? (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-ink-400">
              {row.personnel_status === "inactive"
                ? "Mark them active in the Personnel Directory before reactivating."
                : "They can't sign in until the account is reactivated."}
            </p>
            <button
              type="button"
              disabled={busy || row.personnel_status === "inactive"}
              onClick={() => act(() => setAccountActive(row.id, true), "Account reactivated.")}
              className="inline-flex items-center gap-1.5 rounded-md bg-accent px-3 py-1.5 text-xs text-white hover:bg-accent-600 disabled:opacity-40 cursor-pointer"
            >
              <KeyRound size={13} aria-hidden="true" /> Reactivate account
            </button>
          </div>
        ) : self ? (
          <p className="text-xs text-ink-400">You can&apos;t deactivate your own account.</p>
        ) : confirmDeactivate ? (
          <div className="rounded-md border border-red-200 bg-red-50/50 p-3 text-sm">
            <p className="text-ink-700">
              {`${row.name} will be signed out and can't sign in. Their personnel record, PAP assignments, submissions and ratings stay.`}
            </p>
            <div className="mt-2 flex gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={async () => {
                  if (await act(() => setAccountActive(row.id, false), "Account deactivated.")) setConfirmDeactivate(false);
                }}
                className="rounded-md bg-red-600 px-3 py-1.5 text-xs text-white hover:bg-red-700 disabled:opacity-50 cursor-pointer"
              >
                Deactivate account
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => setConfirmDeactivate(false)}
                className="rounded-md border border-border px-3 py-1.5 text-xs text-ink-400 hover:text-ink cursor-pointer"
              >
                Cancel
              </button>
            </div>
          </div>
        ) : (
          <div className="flex items-center justify-between gap-3">
            <p className="text-xs text-ink-400">Stops them signing in without deleting anything.</p>
            <button
              type="button"
              onClick={() => setConfirmDeactivate(true)}
              className="rounded-md border border-border px-3 py-1.5 text-xs text-ink hover:border-red-300 hover:text-red-600 cursor-pointer"
            >
              Deactivate…
            </button>
          </div>
        )}
      </section>

      {note && !error && (
        <p role="status" className="text-xs text-accent-600">
          {note}
        </p>
      )}
      <FormError message={error} />
    </Dialog>
  );
}
