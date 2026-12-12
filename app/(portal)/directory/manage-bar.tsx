"use client";

import { useState } from "react";
import Link from "next/link";
import { KeyRound, Pencil, Trash2, UserCheck, UserX } from "lucide-react";
import ConfirmDeleteDialog from "@/components/confirm-delete";
import { Dialog, DialogActions, FormError } from "@/components/dialog";
import { useSaveStatus } from "@/lib/form-status";
import type { PersonSummary } from "@/lib/profile";
import type { StaffMember } from "@/lib/types";
import { deleteStaff, setPersonnelStatus, updateStaffStatus } from "./actions";
import type { DirectoryViewer } from "./directory-client";
import StaffModal from "./staff-modal";

/** A small tag in the personnel list for anything other than an active account. */
export function AccountTag({ person: p }: { person: PersonSummary }) {
  const label =
    p.personnel_status === "inactive"
      ? "Inactive"
      : p.account_status === "deactivated"
        ? "Account deactivated"
        : !p.account_status
          ? "Not provisioned"
          : null;
  if (!label) return null;
  const tone = p.account_status === "deactivated" && p.personnel_status !== "inactive" ? "text-red-600" : "text-ink-400";
  return <span className={`mt-0.5 block font-mono text-[10px] uppercase tracking-wide ${tone}`}>{label}</span>;
}

/** What the viewer may do with one person (see ManageBar). Shared by the List and Profile views. */
export function permissionsFor(
  p: PersonSummary,
  viewer: DirectoryViewer,
  headOffice: string | null,
  isAdmin: boolean,
) {
  const isSuperAdmin = viewer.role === "SuperAdmin";
  const canEdit = isSuperAdmin || (!!headOffice && p.office === headOffice && (p.portal_role ?? "PSO") === "PSO");
  const canAccount = isAdmin && (isSuperAdmin || p.portal_role !== "SuperAdmin");
  // A head of office provisions accounts for their own office's staff (managing them stays with RSSO).
  const canProvision =
    !isAdmin && !!headOffice && p.office === headOffice && !p.account_status && p.personnel_status === "active";
  const accountAction = !p.account_status
    ? "Provision account"
    : p.account_status === "deactivated"
      ? "Reactivate account"
      : "Manage account";
  return {
    canEdit,
    /** Shows the account link (Provision / Manage / Reactivate). */
    canAccountLink: canAccount || canProvision,
    accountAction,
    accountHref: `/accounts?person=${encodeURIComponent(p.id)}`,
  };
}

const button =
  "inline-flex items-center gap-1.5 rounded-md border border-border bg-surface px-2.5 py-1.5 text-xs text-ink-700 hover:border-accent hover:text-accent transition-colors cursor-pointer disabled:opacity-50";

type Open = null | "edit" | "inactive" | "delete";

/**
 * What the viewer may do with the open person:
 * - Edit the record, change today's status, mark inactive/active: SuperAdmin, or the head
 *   of the person's PSO office (PSO staff only).
 * - Provision / manage / reactivate the account: SuperAdmin and RSSO (in User Accounts).
 *   A head of office can provision accounts for their own office's staff.
 *   Only a SuperAdmin manages a SuperAdmin account.
 * - Delete a record entered by mistake: SuperAdmin (the API refuses anyone with PAP history).
 */
export default function ManageBar({
  person: p,
  viewer,
  headOffice,
  isAdmin,
  onChanged,
}: {
  person: PersonSummary;
  viewer: DirectoryViewer;
  headOffice: string | null;
  isAdmin: boolean;
  onChanged: (removedId?: string) => void;
}) {
  const [open, setOpen] = useState<Open>(null);
  const [statusBusy, setStatusBusy] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);
  const isSuperAdmin = viewer.role === "SuperAdmin";
  const self = p.id === viewer.id;
  const { canEdit, canAccountLink, accountAction, accountHref } = permissionsFor(p, viewer, headOffice, isAdmin);
  const inactive = p.personnel_status === "inactive";

  if (!canEdit && !canAccountLink) return null;

  async function changeStatus(value: StaffMember["status"]) {
    setStatusBusy(true);
    setStatusError(null);
    const res = await updateStaffStatus(p.id, value);
    setStatusBusy(false);
    if (res.success) onChanged();
    else setStatusError(res.error || "The status could not be changed.");
  }

  return (
    <div className="flex flex-col items-start gap-1.5">
      <div className="flex flex-wrap items-center gap-2">
        {canEdit && !inactive && (
          <label className="sr-only" htmlFor="work-status">
            Status today
          </label>
        )}
        {canEdit && !inactive && (
          <select
            id="work-status"
            value={p.status}
            disabled={statusBusy}
            onChange={(e) => changeStatus(e.target.value as StaffMember["status"])}
            className="rounded-md border border-border bg-surface px-2 py-1.5 text-xs text-ink focus:outline-none focus:ring-2 focus:ring-accent/20 cursor-pointer disabled:opacity-50"
            title="Status today"
          >
            <option value="in-office">In office</option>
            <option value="wfh">WFH</option>
            <option value="fieldwork">Fieldwork</option>
            <option value="on-leave">On leave</option>
          </select>
        )}
        {canEdit && (
          <button type="button" onClick={() => setOpen("edit")} className={button}>
            <Pencil size={13} aria-hidden="true" /> Edit
          </button>
        )}
        {canAccountLink && (
          <Link href={accountHref} className={button}>
            <KeyRound size={13} aria-hidden="true" /> {accountAction}
          </Link>
        )}
        {canEdit && !self && (
          <button type="button" onClick={() => setOpen("inactive")} className={button}>
            {inactive ? <UserCheck size={13} aria-hidden="true" /> : <UserX size={13} aria-hidden="true" />}
            {inactive ? "Mark active" : "Mark inactive"}
          </button>
        )}
        {isSuperAdmin && !self && (
          <button
            type="button"
            onClick={() => setOpen("delete")}
            className={`${button} hover:!border-red-300 hover:!text-red-600`}
            title="Delete a record entered by mistake"
          >
            <Trash2 size={13} aria-hidden="true" /> Delete
          </button>
        )}
      </div>
      {statusError && <p className="text-xs text-red-700">{statusError}</p>}

      {open === "edit" && (
        <StaffModal
          staff={p}
          headOffice={headOffice}
          onClose={() => setOpen(null)}
          onSuccess={() => {
            setOpen(null);
            onChanged();
          }}
        />
      )}
      {open === "inactive" && (
        <PersonnelStatusDialog
          person={p}
          onClose={() => setOpen(null)}
          onDone={() => {
            setOpen(null);
            onChanged();
          }}
        />
      )}
      {open === "delete" && (
        <ConfirmDeleteDialog
          title="Delete personnel record"
          name={p.name}
          consequences={[
            `${p.name}'s personnel record (${p.email}${p.office ? `, ${p.office}` : ""}) and portal account.`,
            "Only for records entered by mistake. Anyone who has been a PAP focal person or alternate can't be deleted: mark them inactive instead.",
          ]}
          checks={[
            `I've checked this is the right person: ${p.name}, ${p.email}.`,
            "I understand that if they left, moved office or changed position, marking them inactive or editing their record is enough.",
          ]}
          onConfirm={() => deleteStaff(p.id)}
          onClose={() => setOpen(null)}
          onDeleted={() => onChanged(p.id)}
        />
      )}
    </div>
  );
}

function PersonnelStatusDialog({
  person: p,
  onClose,
  onDone,
}: {
  person: PersonSummary;
  onClose: () => void;
  onDone: () => void;
}) {
  const { busy, error, run } = useSaveStatus();
  const toInactive = p.personnel_status !== "inactive";

  async function confirm() {
    const done = await run(() => setPersonnelStatus(p.id, toInactive ? "inactive" : "active"));
    if (done) onDone();
  }

  return (
    <Dialog
      title={toInactive ? `Mark ${p.name} inactive` : `Mark ${p.name} active`}
      onClose={onClose}
      busy={busy}
      size="sm"
      footer={
        <DialogActions
          onCancel={onClose}
          busy={busy}
          onConfirm={confirm}
          label={toInactive ? "Mark inactive" : "Mark active"}
        />
      }
    >
      {toInactive ? (
        <ul className="list-disc space-y-1.5 pl-5 text-sm text-ink-700">
          <li>For someone who has left the organization.</li>
          {p.account_status === "active" && <li>Their portal account is deactivated and any open sessions end.</li>}
          <li>Their record, PAP assignments, submissions and ratings stay as they are.</li>
          <li>If they only moved office, edit their record instead.</li>
        </ul>
      ) : (
        <p className="text-sm text-ink-700">
          They return to the active directory. Their portal account stays{" "}
          {p.account_status ? "deactivated" : "unprovisioned"} until a SuperAdmin or RSSO{" "}
          {p.account_status ? "reactivates" : "provisions"} it in User Accounts.
        </p>
      )}
      <FormError message={error} />
    </Dialog>
  );
}
