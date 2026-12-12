"use client";

import { useState } from "react";
import Link from "next/link";
import { Pencil } from "lucide-react";
import Avatar from "@/components/avatar";
import { statusStyles } from "@/components/personnel-card";
import type { PersonSummary } from "@/lib/profile";
import { isOfficeHead, type Office } from "@/lib/types";
import type { DirectoryViewer } from "./directory-client";
import { permissionsFor } from "./manage-bar";
import StaffModal from "./staff-modal";

const PAGE_SIZE = 50;

const th = "py-2.5 px-3 text-left font-mono text-[10px] font-normal uppercase tracking-widest text-ink-400";

function AccountCell({ p }: { p: PersonSummary }) {
  const tone =
    p.account_status === "active"
      ? "text-accent-600"
      : p.account_status === "deactivated"
        ? "text-red-600"
        : "text-ink-400";
  const dot = p.account_status === "active" ? "bg-accent" : p.account_status === "deactivated" ? "bg-red-500" : "bg-ink-400/40";
  return (
    <span className={`inline-flex items-center gap-1.5 whitespace-nowrap text-xs ${tone}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${dot}`} aria-hidden="true" />
      {p.account_status === "active" ? "Active" : p.account_status === "deactivated" ? "Deactivated" : "Not provisioned"}
    </span>
  );
}

/**
 * List view: the personnel matching the shared tabs, search and filters, in a dense table.
 * Selecting a name opens the person in the Profile view. Row actions follow the same
 * rules as the profile's management bar (permissionsFor); the API enforces them too.
 */
export default function ListView({
  people,
  total,
  viewer,
  headOffice,
  isAdmin,
  onOpen,
  onChanged,
}: {
  people: PersonSummary[];
  total: number;
  viewer: DirectoryViewer;
  headOffice: string | null;
  isAdmin: boolean;
  onOpen: (id: string) => void;
  onChanged: () => void;
}) {
  const [page, setPage] = useState(0);
  const [editing, setEditing] = useState<PersonSummary | null>(null);
  const pages = Math.max(1, Math.ceil(people.length / PAGE_SIZE));
  const pageNo = Math.min(page, pages - 1);
  const shown = people.slice(pageNo * PAGE_SIZE, (pageNo + 1) * PAGE_SIZE);

  return (
    <div>
      {editing && (
        <StaffModal
          staff={editing}
          headOffice={headOffice}
          onClose={() => setEditing(null)}
          onSuccess={() => {
            setEditing(null);
            onChanged();
          }}
        />
      )}

      <div className="overflow-x-auto rounded-lg border border-border bg-surface">
        {people.length === 0 ? (
          <p className="px-4 py-12 text-center text-sm text-ink-400">No one matches. Try another name or clear the filters.</p>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border bg-ink-50/50">
                <th className={`${th} pl-4`}>Name</th>
                <th className={`${th} hidden md:table-cell`}>Office</th>
                <th className={`${th} hidden lg:table-cell`}>Email</th>
                <th className={`${th} hidden sm:table-cell`}>Account</th>
                <th className={`${th} hidden sm:table-cell`}>Today</th>
                <th className={`${th} pr-4 text-right`}>
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {shown.map((p) => {
                const perms = permissionsFor(p, viewer, headOffice, isAdmin);
                const inactive = p.personnel_status === "inactive";
                const today = statusStyles[p.status] ?? statusStyles["in-office"];
                return (
                  <tr key={p.id} className="border-b border-border last:border-0 hover:bg-accent-50/30">
                    <td className="py-2.5 pl-4 pr-3">
                      <button
                        type="button"
                        onClick={() => onOpen(p.id)}
                        className="group flex items-center gap-3 text-left cursor-pointer"
                        title="Open profile"
                      >
                        <Avatar name={p.name} photoUrl={p.photo_url} className="h-8 w-8 shrink-0 text-[11px]" />
                        <span className="min-w-0">
                          <span className="block font-medium leading-tight text-ink group-hover:text-accent-600">
                            {p.name}
                            {p.id === viewer.id && <span className="ml-1.5 text-xs font-normal text-ink-400">(you)</span>}
                            {isOfficeHead({ office: p.office as Office | null, role: p.role ?? "" }) && (
                              <span className="ml-2 hidden align-middle rounded border sm:inline border-accent/30 bg-accent-50 px-1.5 py-0.5 font-mono text-[9px] font-semibold text-accent-600">
                                Head of office
                              </span>
                            )}
                          </span>
                          <span className="mt-0.5 block text-xs leading-tight text-ink-400">
                            {p.role || "—"}
                            <span className="md:hidden">{p.office ? ` · ${p.office}` : ""}</span>
                          </span>
                          <span className="mt-1 block sm:hidden">
                            <AccountCell p={p} />
                            {inactive && <span className="ml-2 font-mono text-[10px] uppercase text-ink-400">Inactive</span>}
                          </span>
                        </span>
                      </button>
                    </td>
                    <td className="hidden px-3 py-2.5 text-ink-700 md:table-cell">{p.office || "—"}</td>
                    <td className="hidden px-3 py-2.5 lg:table-cell">
                      <a href={`mailto:${p.email}`} className="break-all text-accent hover:underline">
                        {p.email}
                      </a>
                    </td>
                    <td className="hidden px-3 py-2.5 sm:table-cell">
                      <AccountCell p={p} />
                      {inactive && (
                        <span className="mt-0.5 block font-mono text-[10px] uppercase tracking-wide text-ink-400">Inactive</span>
                      )}
                    </td>
                    <td className="hidden px-3 py-2.5 sm:table-cell">
                      {inactive ? (
                        <span className="text-xs text-ink-400">—</span>
                      ) : (
                        <span className={`inline-flex items-center gap-1.5 whitespace-nowrap text-xs ${today.text}`}>
                          <span className={`h-1.5 w-1.5 rounded-full ${today.dot}`} aria-hidden="true" />
                          {today.label}
                        </span>
                      )}
                    </td>
                    <td className="whitespace-nowrap py-2.5 pl-3 pr-4 text-right">
                      <div className="inline-flex items-center gap-3 text-xs">
                        {perms.canEdit && (
                          <button
                            type="button"
                            onClick={() => setEditing(p)}
                            className="inline-flex items-center gap-1 text-ink-400 hover:text-accent cursor-pointer"
                            title={`Edit ${p.name}`}
                          >
                            <Pencil size={13} aria-hidden="true" />
                            <span className="sr-only sm:not-sr-only">Edit</span>
                          </button>
                        )}
                        {perms.canAccountLink && (
                          <Link href={perms.accountHref} className="hidden text-accent hover:underline sm:inline">
                            {perms.accountAction.replace(" account", "")}
                          </Link>
                        )}
                        <button
                          type="button"
                          onClick={() => onOpen(p.id)}
                          className="hidden text-ink-700 hover:text-accent cursor-pointer sm:inline"
                        >
                          Profile
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-ink-400">
        <span>
          {people.length} of {total} {total === 1 ? "person" : "people"}
        </span>
        {pages > 1 && (
          <span className="inline-flex items-center gap-2">
            <button
              type="button"
              onClick={() => setPage(pageNo - 1)}
              disabled={pageNo === 0}
              className="rounded-md border border-border px-2.5 py-1 hover:bg-ink/5 disabled:opacity-40 cursor-pointer"
            >
              Previous
            </button>
            {pageNo * PAGE_SIZE + 1}–{Math.min(people.length, (pageNo + 1) * PAGE_SIZE)}
            <button
              type="button"
              onClick={() => setPage(pageNo + 1)}
              disabled={pageNo >= pages - 1}
              className="rounded-md border border-border px-2.5 py-1 hover:bg-ink/5 disabled:opacity-40 cursor-pointer"
            >
              Next
            </button>
          </span>
        )}
      </div>
    </div>
  );
}
