"use client";

import { useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, CheckCircle2, ChevronLeft, Download, FileSpreadsheet, LayoutList, Loader2, Search, Upload, UserPlus, UserSquare2 } from "lucide-react";
import Avatar from "@/components/avatar";
import AssignedProjects from "@/components/profile/assigned-projects";
import ProfileHeader from "@/components/profile/profile-header";
import ProfileInformation from "@/components/profile/profile-information";
import type { PersonSummary, Profile } from "@/lib/profile";
import { OFFICES, type PortalRole } from "@/lib/types";
import { loadPersonProfile } from "./profile-actions";
import { checkImportRows, downloadImportTemplate, exportPeople, parseImportedData, readImportRows, type CheckedRow } from "./import-export";
import ImportDialog from "./import-dialog";
import StaffModal from "./staff-modal";
import ManageBar, { AccountTag } from "./manage-bar";
import ListView from "./list-view";

const PAGE_SIZE = 25;
const NO_ROLE = "none";
const ROLES = ["SuperAdmin", "RSSO", "PSO"] as const;

type Tab = "projects" | "info";

/** Who is looking, for the management tools. The API enforces the same rules. */
export type DirectoryViewer = {
  id: string | null;
  role: PortalRole | null;
  office: string | null;
  /** Head of a PSO office: adds and edits their own office's PSO staff. */
  isHead: boolean;
};

/** The list import: idle → reading → preview(rows) → done(added, errors) | failed(message). */
type ImportState =
  | { step: "idle" }
  | { step: "reading" }
  | { step: "preview"; fileName: string; rows: CheckedRow[] }
  | { step: "done"; added: number; errors: string[] }
  | { step: "failed"; message: string };

const ACCOUNT_FILTERS = [
  ["active", "Account active"],
  ["none", "Not provisioned"],
  ["deactivated", "Account deactivated"],
] as const;

export type DirectoryView = "list" | "profiles";

/** Tab label for an office: the regional office itself is shown as RSSO XI. */
const officeTabLabel = (o: string) => (o === "RSSO" ? "RSSO XI" : o);

const toolButton =
  "inline-flex items-center justify-center gap-2 rounded-md border border-border bg-surface px-3 py-1.5 text-xs font-mono uppercase tracking-wide text-ink-400 hover:border-accent hover:text-accent transition-colors cursor-pointer";
type Loaded = { profile: Profile | null; status: number };

const cacheKey = (id: string, y?: number) => `${id}:${y ?? "default"}`;

const inputClass =
  "w-full rounded-md border border-border bg-surface px-2.5 py-1.5 text-sm text-ink focus:outline-none focus:ring-2 focus:ring-accent/20";

export default function DirectoryClient({
  people,
  viewer,
  initialId,
  initialYear,
  initialProfile,
  initialStatus,
  openDetail,
  initialView,
  initialOffice,
}: {
  people: PersonSummary[];
  viewer: DirectoryViewer;
  initialId: string | null;
  initialYear?: number;
  initialProfile: Profile | null;
  initialStatus: number;
  /** A person was named in the address: on phones, open their profile instead of the list. */
  openDetail: boolean;
  initialView: DirectoryView;
  /** The office tab from the address (?office=), if any. */
  initialOffice: string;
}) {
  const meId = viewer.id;
  const router = useRouter();
  const isSuperAdmin = viewer.role === "SuperAdmin";
  const isAdmin = isSuperAdmin || viewer.role === "RSSO";
  const headOffice = !isSuperAdmin && viewer.isHead ? viewer.office : null;

  // ── List: search, filters and paging, all in the browser over the one list ──
  // One set of search, tabs and filters for both views: switching views keeps them.
  const [view, setView] = useState<DirectoryView>(initialView);
  const [search, setSearch] = useState("");
  const [office, setOffice] = useState(initialOffice);
  const [role, setRole] = useState("");
  const [personnel, setPersonnel] = useState("");
  const [account, setAccount] = useState("");
  const [page, setPage] = useState(0);
  const [adding, setAdding] = useState(false);
  const [importState, setImport] = useState<ImportState>({ step: "idle" });

  // Office tabs come from the offices on the personnel records themselves (regional
  // offices first, then provinces, in the portal's usual order).
  const officeOptions = useMemo(() => {
    const present = new Set(people.map((p) => p.office).filter(Boolean) as string[]);
    const known = ["RSSO", ...(OFFICES as readonly string[])].filter((o) => present.has(o));
    return [...known, ...[...present].filter((o) => !known.includes(o)).sort()];
  }, [people]);
  const roleOptions = useMemo(() => {
    const present = new Set(people.map((p) => p.portal_role ?? NO_ROLE));
    return [...ROLES.filter((r) => present.has(r)), ...(present.has(NO_ROLE) ? [NO_ROLE] : [])];
  }, [people]);

  // Everything but the office tab, so each tab can show how many match.
  const matching = useMemo(() => {
    const q = search.trim().toLowerCase();
    return people.filter(
      (p) =>
        (!role || (p.portal_role ?? NO_ROLE) === role) &&
        (!personnel || p.personnel_status === personnel) &&
        (!account || (p.account_status ?? "none") === account) &&
        (!q || [p.name, p.email, p.role].some((v) => (v ?? "").toLowerCase().includes(q))),
    );
  }, [people, search, role, personnel, account]);
  const filtered = useMemo(() => (office ? matching.filter((p) => p.office === office) : matching), [matching, office]);
  const countFor = (o: string) => matching.filter((p) => p.office === o).length;
  const pages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const pageNo = Math.min(page, pages - 1);
  const shown = filtered.slice(pageNo * PAGE_SIZE, pageNo * PAGE_SIZE + PAGE_SIZE);

  // ── Selected person and year ──
  const [selectedId, setSelectedId] = useState<string | null>(initialId);
  /** The year the viewer picked; kept when switching person. Undefined = each person's default. */
  const [year, setYear] = useState<number | undefined>(initialYear);
  const [loaded, setLoaded] = useState<Loaded>({ profile: initialProfile, status: initialStatus });
  const [tab, setTab] = useState<Tab>("projects");
  const [mobileView, setMobileView] = useState<"list" | "detail">(openDetail ? "detail" : "list");
  const [pending, startTransition] = useTransition();
  /** What is loading, so the panel can tell a new person from a new year. */
  const [loadingId, setLoadingId] = useState<string | null>(null);

  // Profiles already fetched this visit, by person and year, so going back is instant.
  // Only read and written in event handlers.
  const [cache] = useState(
    () => new Map<string, Profile>(initialProfile && initialId ? [[cacheKey(initialId, initialYear), initialProfile]] : []),
  );
  const latest = useRef(0);

  /** Keeps the address in step (view, office tab, person, year), so a reload or a shared link opens the same place. */
  function writeUrl(next: { view?: DirectoryView; office?: string; person?: string | null; year?: number }) {
    const v = next.view ?? view;
    const o = next.office ?? office;
    const id = next.person === undefined ? selectedId : next.person;
    const y = "year" in next ? next.year : year;
    const params = new URLSearchParams();
    if (v === "profiles") params.set("view", "profiles");
    if (o) params.set("office", o);
    if (v === "profiles" && id) params.set("person", id);
    if (v === "profiles" && id && y) params.set("year", String(y));
    const qs = params.toString();
    window.history.replaceState(null, "", qs ? `/directory?${qs}` : "/directory");
  }

  function show(id: string, y: number | undefined) {
    writeUrl({ view: "profiles", person: id, year: y });
    const hit = cache.get(cacheKey(id, y));
    if (hit) {
      latest.current++;
      setLoadingId(null);
      setLoaded({ profile: hit, status: 200 });
      return;
    }
    const ticket = ++latest.current;
    setLoadingId(id);
    startTransition(async () => {
      const res = await loadPersonProfile(id, y);
      if (ticket !== latest.current) return; // a newer click won
      setLoadingId(null);
      if (res.ok) {
        cache.set(cacheKey(id, y), res.profile);
        setLoaded({ profile: res.profile, status: 200 });
      } else {
        setLoaded({ profile: null, status: res.status });
      }
    });
  }

  function select(id: string) {
    setSelectedId(id);
    setMobileView("detail");
    show(id, year);
  }

  /** From the List view: open this person in the Profile view. */
  function openProfile(id: string) {
    setView("profiles");
    setTab("projects");
    select(id);
  }

  function changeView(v: DirectoryView) {
    setView(v);
    if (v === "profiles") {
      // Keep the open person if they still match; otherwise open the first match.
      const keep = selectedId && filtered.some((p) => p.id === selectedId) ? selectedId : (filtered[0]?.id ?? null);
      if (keep && (keep !== selectedId || !loaded.profile)) {
        setSelectedId(keep);
        show(keep, year);
      } else {
        writeUrl({ view: v });
      }
    } else {
      writeUrl({ view: v });
    }
  }

  function changeOffice(o: string) {
    setOffice(o);
    setPage(0);
    writeUrl({ office: o });
  }

  function changeYear(y: number) {
    setYear(y);
    if (selectedId) show(selectedId, y);
  }

  /** After a record or account changed: reload the list and the open profile. */
  function changed(removedId?: string) {
    cache.clear();
    router.refresh();
    if (removedId && removedId === selectedId) {
      setSelectedId(null);
      setLoaded({ profile: null, status: 0 });
      setMobileView("list");
      writeUrl({ person: null });
    } else if (selectedId) {
      show(selectedId, year);
    }
  }

  // Reads the file and opens the preview; nothing is saved until it is confirmed there.
  async function handleImport(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setImport({ step: "reading" });
    try {
      const rows = readImportRows(await parseImportedData(file));
      if (typeof rows === "string") setImport({ step: "failed", message: rows });
      else setImport({ step: "preview", fileName: file.name, rows: checkImportRows(rows, people.map((p) => p.email)) });
    } catch (err) {
      setImport({ step: "failed", message: err instanceof Error ? err.message : "An error occurred while reading the file." });
    } finally {
      e.target.value = "";
    }
  }

  const profile = loaded.profile;
  const selectedPerson = people.find((p) => p.id === profile?.account.id) ?? null;
  const switchingPerson = pending && loadingId !== null && profile?.account.id !== loadingId;
  const self = !!profile && profile.account.id === meId;

  return (
    <div>
      {adding && (
        <StaffModal
          headOffice={headOffice}
          onClose={() => setAdding(false)}
          onSuccess={() => {
            setAdding(false);
            changed();
          }}
        />
      )}

      {/* ── Office tabs: All, then each office on the records ── */}
      {officeOptions.length > 1 && (
        <nav aria-label="Offices" className="-mx-1 mb-4 overflow-x-auto">
          <div className="flex min-w-max gap-1 border-b border-border px-1">
            {["", ...officeOptions].map((o) => {
              const active = office === o;
              const n = o ? countFor(o) : matching.length;
              return (
                <button
                  key={o || "all"}
                  type="button"
                  onClick={() => changeOffice(o)}
                  aria-current={active ? "true" : undefined}
                  className={`-mb-px inline-flex items-center gap-1.5 whitespace-nowrap border-b-2 px-2.5 py-2 text-xs font-mono uppercase tracking-wide transition-colors cursor-pointer ${
                    active
                      ? "border-accent text-ink"
                      : o && o === viewer.office
                        ? "border-transparent text-accent hover:text-accent-600"
                        : "border-transparent text-ink-400 hover:text-ink"
                  }`}
                >
                  {o ? officeTabLabel(o) : "All personnel"}
                  <span className={`rounded-full px-1.5 text-[10px] ${active ? "bg-accent-50 text-accent-600" : "bg-ink-50 text-ink-400"}`}>
                    {n}
                  </span>
                </button>
              );
            })}
          </div>
        </nav>
      )}

      {/* ── Search, filters, view and tools: shared by both views ── */}
      <div className="mb-5 flex flex-wrap items-center gap-2">
        <label className="relative w-full sm:w-64">
          <span className="sr-only">Search personnel</span>
          <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-400" aria-hidden="true" />
          <input
            type="search"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(0);
            }}
            placeholder="Name, email or position"
            className={`${inputClass} pl-8`}
          />
        </label>
        <FilterSelect
          label="System role"
          value={role}
          onChange={(v) => {
            setRole(v);
            setPage(0);
          }}
          all="All roles"
          options={roleOptions.map((r) => [r, r === NO_ROLE ? "No portal role" : r] as [string, string])}
        />
        <FilterSelect
          label="Personnel status"
          value={personnel}
          onChange={(v) => {
            setPersonnel(v);
            setPage(0);
          }}
          all="Active and inactive"
          options={[
            ["active", "Active personnel"],
            ["inactive", "Inactive personnel"],
          ]}
        />
        <FilterSelect
          label="Account status"
          value={account}
          onChange={(v) => {
            setAccount(v);
            setPage(0);
          }}
          all="All accounts"
          options={ACCOUNT_FILTERS.map(([v, l]) => [v, l] as [string, string])}
        />

        <div className="flex flex-wrap items-center gap-2 sm:ml-auto">
          <div role="group" aria-label="View" className="inline-flex rounded-md border border-border bg-surface p-0.5">
            {(
              [
                ["list", "List", LayoutList],
                ["profiles", "Profiles", UserSquare2],
              ] as const
            ).map(([v, l, Icon]) => (
              <button
                key={v}
                type="button"
                onClick={() => changeView(v)}
                aria-pressed={view === v}
                className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1 text-xs transition-colors cursor-pointer ${
                  view === v ? "bg-ink text-white" : "text-ink-400 hover:text-ink"
                }`}
              >
                <Icon size={13} aria-hidden="true" /> {l}
              </button>
            ))}
          </div>
        <div className="inline-flex" role="group" aria-label="Export the people shown">
          <button
            type="button"
            onClick={() => exportPeople(filtered, "xlsx")}
            className={`${toolButton} rounded-r-none`}
            title="Download the people shown as an Excel file"
          >
            <Download size={14} aria-hidden="true" /> Export
          </button>
          <button
            type="button"
            onClick={() => exportPeople(filtered, "csv")}
            className={`${toolButton} -ml-px rounded-l-none`}
            title="Download the people shown as a CSV file"
          >
            CSV
          </button>
        </div>
        {isSuperAdmin && (
          <button
            type="button"
            onClick={downloadImportTemplate}
            className={toolButton}
            title="Excel file with the columns the import reads, instructions and the accepted office names"
          >
            <FileSpreadsheet size={14} aria-hidden="true" /> Template
          </button>
        )}
        {isSuperAdmin && (
          <label className={`${toolButton} ${importState.step === "reading" ? "opacity-50 pointer-events-none" : ""}`}>
            <Upload size={14} aria-hidden="true" /> Import list
            <input
              type="file"
              accept=".csv, .xlsx, .xls"
              onChange={handleImport}
              disabled={importState.step === "reading"}
              className="sr-only"
            />
          </label>
        )}
        {(isSuperAdmin || headOffice) && (
          <button
            type="button"
            onClick={() => setAdding(true)}
            className="inline-flex items-center justify-center gap-2 rounded-md bg-ink px-3 py-1.5 text-xs font-mono uppercase tracking-wide text-white hover:bg-ink-700 transition-colors cursor-pointer"
          >
            <UserPlus size={14} aria-hidden="true" /> {headOffice ? `Add staff to ${headOffice}` : "Add staff"}
          </button>
        )}
        </div>
      </div>

      {importState.step === "reading" && (
        <div className="mb-5 flex items-center gap-3 rounded-md border border-accent/20 bg-accent-50/40 p-3 text-sm" role="status">
          <Loader2 size={16} className="animate-spin text-accent" aria-hidden="true" />
          Reading the file…
        </div>
      )}
      {importState.step === "preview" && (
        <ImportDialog
          fileName={importState.fileName}
          rows={importState.rows}
          onClose={() => setImport({ step: "idle" })}
          onDone={(added, errors) => {
            setImport({ step: "done", added, errors });
            router.refresh();
          }}
        />
      )}
      {(importState.step === "done" || importState.step === "failed") && (
        <div
          className={`mb-5 flex items-start gap-3 rounded-md border p-3 text-sm ${
            importState.step === "done" && importState.errors.length === 0 ? "border-emerald-200 bg-emerald-50/40" : "border-red-200 bg-red-50/40"
          }`}
          role="status"
        >
          {importState.step === "done" ? (
            <CheckCircle2 size={16} className="mt-0.5 shrink-0 text-emerald-600" aria-hidden="true" />
          ) : (
            <AlertCircle size={16} className="mt-0.5 shrink-0 text-red-600" aria-hidden="true" />
          )}
          <div className="flex-1">
            {importState.step === "done" ? (
              <>
                <p className="font-medium text-ink">
                  {importState.added} added{importState.errors.length > 0 && `, ${importState.errors.length} not imported`}
                </p>
                <p className="text-xs text-ink-400 mt-0.5">
                  No portal accounts were created. Provision them in User Accounts.
                </p>
                {importState.errors.length > 0 && (
                  <div className="mt-2 max-h-32 space-y-1 overflow-y-auto text-xs text-red-700">
                    {importState.errors.map((err, i) => (
                      <p key={i}>{err}</p>
                    ))}
                  </div>
                )}
              </>
            ) : (
              <p className="text-red-700">{importState.message}</p>
            )}
          </div>
          <button
            type="button"
            onClick={() => setImport({ step: "idle" })}
            className="rounded border border-border px-2 py-1 text-xs font-mono text-ink-400 hover:text-ink cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {view === "list" ? (
        <ListView
          people={filtered}
          total={people.length}
          viewer={viewer}
          headOffice={headOffice}
          isAdmin={isAdmin}
          onOpen={openProfile}
          onChanged={changed}
        />
      ) : (
    <div className="grid grid-cols-1 lg:grid-cols-[minmax(260px,320px)_1fr] gap-6 lg:gap-0">
      {/* ── Personnel list ── */}
      <aside
        className={`${mobileView === "detail" ? "hidden lg:block" : ""} lg:border-r border-border lg:pr-5 lg:sticky lg:top-20 lg:self-start lg:max-h-[calc(100vh-6.5rem)] lg:overflow-y-auto`}
        aria-label="Personnel"
      >
        <div className="pb-2 border-b border-border">
          <p className="text-xs text-ink-400">
            {filtered.length} of {people.length} {people.length === 1 ? "person" : "people"}
          </p>
        </div>

        {filtered.length === 0 ? (
          <p className="py-6 text-sm text-ink-400">No one matches. Try another name or clear the filters.</p>
        ) : (
          <ul className="divide-y divide-border">
            {shown.map((p) => {
              const active = p.id === selectedId;
              return (
                <li key={p.id}>
                  <button
                    type="button"
                    onClick={() => select(p.id)}
                    aria-current={active ? "true" : undefined}
                    className={`w-full flex items-center gap-3 px-2 py-2.5 text-left rounded-md cursor-pointer transition-colors ${
                      active ? "bg-accent-50" : "hover:bg-ink/[0.03]"
                    }`}
                  >
                    <Avatar name={p.name} photoUrl={p.photo_url} className="w-9 h-9 text-xs" />
                    <span className="min-w-0">
                      <span className={`block truncate text-sm font-medium ${active ? "text-accent-600" : "text-ink"}`}>
                        {p.name}
                        {p.id === meId && <span className="ml-1.5 text-xs font-normal text-ink-400">(you)</span>}
                      </span>
                      <span className="block truncate text-xs text-ink-400">
                        {[p.role, p.office].filter(Boolean).join(" · ")}
                      </span>
                      <AccountTag person={p} />
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}

        {pages > 1 && (
          <div className="flex items-center justify-between gap-2 pt-3 border-t border-border text-xs text-ink-400">
            <button
              type="button"
              onClick={() => setPage(pageNo - 1)}
              disabled={pageNo === 0}
              className="rounded-md border border-border px-2.5 py-1 hover:bg-ink/5 disabled:opacity-40 cursor-pointer"
            >
              Previous
            </button>
            <span>
              {pageNo * PAGE_SIZE + 1}–{Math.min(filtered.length, (pageNo + 1) * PAGE_SIZE)} of {filtered.length}
            </span>
            <button
              type="button"
              onClick={() => setPage(pageNo + 1)}
              disabled={pageNo >= pages - 1}
              className="rounded-md border border-border px-2.5 py-1 hover:bg-ink/5 disabled:opacity-40 cursor-pointer"
            >
              Next
            </button>
          </div>
        )}
      </aside>

      {/* ── Profile ── */}
      <section className={`${mobileView === "list" ? "hidden lg:block" : ""} min-w-0 lg:pl-8`} aria-live="polite">
        <button
          type="button"
          onClick={() => setMobileView("list")}
          className="lg:hidden mb-4 inline-flex items-center gap-1 text-xs text-accent hover:underline cursor-pointer"
        >
          <ChevronLeft size={14} aria-hidden="true" /> All personnel
        </button>

        {switchingPerson ? (
          <PanelSkeleton />
        ) : !profile ? (
          <PanelMessage status={loaded.status} hasPeople={people.length > 0} onRetry={selectedId ? () => show(selectedId, year) : undefined} />
        ) : (
          <div className="max-w-5xl">
            <ProfileHeader
              account={profile.account}
              actions={
                selectedPerson && (
                  <ManageBar
                    person={selectedPerson}
                    viewer={viewer}
                    headOffice={headOffice}
                    isAdmin={isAdmin}
                    onChanged={changed}
                  />
                )
              }
            />

            <div role="tablist" aria-label="Profile sections" className="flex gap-5 border-b border-border mt-4 mb-5 text-sm">
              {(
                [
                  ["projects", "Assigned projects"],
                  ["info", "Profile information"],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={tab === id}
                  onClick={() => setTab(id)}
                  className={`-mb-px border-b-2 pb-2 cursor-pointer transition-colors ${
                    tab === id ? "border-accent text-ink font-medium" : "border-transparent text-ink-400 hover:text-ink"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {tab === "projects" ? (
              <AssignedProjects
                profile={profile}
                self={self}
                pending={pending}
                yearControl={
                  <label className="inline-flex items-center gap-2 text-xs font-mono text-ink-400">
                    Year
                    <select
                      value={profile.year}
                      onChange={(e) => changeYear(Number(e.target.value))}
                      className="rounded-md border border-border bg-surface px-2.5 py-1.5 text-sm text-ink focus:outline-none focus:ring-2 focus:ring-accent/20"
                    >
                      {profile.years.map((y) => (
                        <option key={y} value={y}>
                          {y}
                        </option>
                      ))}
                    </select>
                  </label>
                }
              />
            ) : (
              <ProfileInformation account={profile.account} self={self} />
            )}
          </div>
        )}
      </section>
    </div>
      )}
    </div>
  );
}

function FilterSelect({
  label,
  value,
  onChange,
  all,
  options,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  all: string;
  options: [string, string][];
}) {
  return (
    <label className="w-[calc(50%-0.25rem)] sm:w-auto">
      <span className="sr-only">{label}</span>
      <select value={value} onChange={(e) => onChange(e.target.value)} className={inputClass}>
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

function PanelMessage({ status, hasPeople, onRetry }: { status: number; hasPeople: boolean; onRetry?: () => void }) {
  if (!hasPeople) return <p className="text-sm text-ink-400">There are no personnel you can view.</p>;
  if (status === 0) return <p className="text-sm text-ink-400">Choose someone from the list to see their profile.</p>;
  if (status === 404 || status === 403)
    return <p className="text-sm text-ink-700">You can&apos;t view this person&apos;s profile.</p>;
  return (
    <div className="flex flex-wrap items-center gap-3 text-sm">
      <p className="text-red-700">This profile could not be loaded.</p>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="rounded-md border border-border bg-surface px-3 py-1.5 text-xs font-medium text-ink hover:bg-ink/5 cursor-pointer"
        >
          Try again
        </button>
      )}
    </div>
  );
}

function PanelSkeleton() {
  return (
    <div className="animate-pulse" role="status" aria-label="Loading profile">
      <div className="flex items-center gap-5 pb-5 border-b border-border">
        <div className="w-16 h-16 rounded-full bg-ink/10" />
        <div className="space-y-2">
          <div className="h-5 w-56 max-w-full rounded bg-ink/10" />
          <div className="h-4 w-40 rounded bg-ink/[0.07]" />
        </div>
      </div>
      <div className="mt-6 space-y-3">
        <div className="h-12 rounded bg-ink/[0.07]" />
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="h-11 rounded-lg border border-border bg-surface" />
        ))}
      </div>
      <span className="sr-only">Loading…</span>
    </div>
  );
}
