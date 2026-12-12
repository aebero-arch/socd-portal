"use client";

import { useState } from "react";
import { addStaff, editStaff } from "./actions";
import { Dialog, DialogActions, FormError } from "@/components/dialog";
import { useSaveStatus } from "@/lib/form-status";
import PositionPicker from "@/components/position-picker";
import { RSSO_OFFICES, PSO_OFFICES } from "@/lib/types";

/** The record fields the dialog edits. */
export type StaffRecord = {
  id: string;
  name: string;
  email: string;
  role: string | null;
  office: string | null;
  local_ext: string | null;
};

// A personnel record: name, email, position, office and contact number. The portal role,
// password and activation belong to the account and are set in User Accounts.
interface Props {
  staff?: StaffRecord; // If provided, we are in Edit Mode
  /** Set when a head of office is adding or editing: the office is theirs and the role PSO. */
  headOffice?: string | null;
  onClose: () => void;
  onSuccess: () => void;
}

export default function StaffModal({ staff, headOffice, onClose, onSuccess }: Props) {
  const isEdit = !!staff;
  const { busy, error, run } = useSaveStatus();

  // Parse phone number into Area Code and Mobile Number if editing
  let initialAreaCode = "+63";
  let initialContactNo = "";
  if (isEdit && staff?.local_ext) {
    const parts = staff.local_ext.split(" ");
    if (parts.length > 1) {
      initialAreaCode = parts[0];
      initialContactNo = parts[1];
    } else {
      if (staff.local_ext.startsWith("+")) {
        initialAreaCode = staff.local_ext.substring(0, 3);
        initialContactNo = staff.local_ext.substring(3);
      } else {
        initialContactNo = staff.local_ext;
      }
    }
  }

  const [selectedOffice, setSelectedOffice] = useState<string>(headOffice || staff?.office || "");
  // The regional office itself ("RSSO") isn't a division, but some records use it.
  const regionalOffices: string[] = [...RSSO_OFFICES, "RSSO"];

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const formData = new FormData(e.currentTarget);
    const saved = await run(() => (staff ? editStaff(staff.id, null, formData) : addStaff(null, formData)));
    if (saved) onSuccess();
  }

  return (
    <Dialog
      title={isEdit ? "Edit staff" : "Add staff"}
      onClose={onClose}
      busy={busy}
      onSubmit={handleSubmit}
      footer={<DialogActions onCancel={onClose} busy={busy} label={isEdit ? "Save changes" : "Add staff"} />}
    >
      {/* Name + Email */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="space-y-1">
          <label className="block font-mono text-[10px] uppercase tracking-wider text-ink-400">
            Full Name <span className="text-warm">*</span>
          </label>
          <input
            type="text"
            name="name"
            required
            autoFocus
            defaultValue={staff?.name || ""}
            className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm placeholder:text-ink-400/50 focus:outline-none focus:ring-2 focus:ring-accent/20 transition-all text-ink font-body"
          />
        </div>
        <div className="space-y-1">
          <label className="block font-mono text-[10px] uppercase tracking-wider text-ink-400">
            Email Address <span className="text-warm">*</span>
          </label>
          <input
            type="email"
            name="email"
            required
            defaultValue={staff?.email || ""}
            placeholder="j.delacruz@psa.gov.ph"
            className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm placeholder:text-ink-400/50 focus:outline-none focus:ring-2 focus:ring-accent/20 transition-all text-ink font-body"
          />
        </div>
      </div>

      {/* Position / Role */}
      <div className="space-y-1">
        <label className="block font-mono text-[10px] uppercase tracking-wider text-ink-400">
          Position / Designation <span className="text-warm">*</span>
        </label>
        <PositionPicker name="role" required defaultValue={staff?.role || ""} />
      </div>

      {/* Office / Province. A head of office can only add to their own office. */}
      {headOffice ? (
        <div className="rounded-md border border-border bg-background px-3 py-2 text-sm text-ink-700">
          <input type="hidden" name="office" value={headOffice} />
          {headOffice}
        </div>
      ) : (
        <div className="space-y-1">
          <label className="block font-mono text-[10px] uppercase tracking-wider text-ink-400">
            Office / Province <span className="text-warm">*</span>
          </label>
          <select
            name="office"
            required
            value={selectedOffice}
            onChange={(e) => setSelectedOffice(e.target.value)}
            className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-ink focus:outline-none focus:ring-2 focus:ring-accent/20 transition-all cursor-pointer font-body"
          >
            <option value="">— Select —</option>
            <optgroup label="Regional office (RSSO)">
              {regionalOffices.map((o) => (
                <option key={o} value={o}>{o}</option>
              ))}
            </optgroup>
            <optgroup label="PSO Offices (Provinces)">
              {PSO_OFFICES.map((o) => (
                <option key={o} value={o}>{o}</option>
              ))}
            </optgroup>
          </select>
        </div>

      )}
      {/* Contact Number with Area Code */}
      <div className="space-y-1">
        <label className="block font-mono text-[10px] uppercase tracking-wider text-ink-400">
          Contact Number <span className="text-ink-400/50">(optional)</span>
        </label>
        <div className="flex gap-2">
          <select
            name="area_code"
            defaultValue={initialAreaCode}
            className="rounded-md border border-border bg-background px-3 py-2 text-sm text-ink focus:outline-none focus:ring-2 focus:ring-accent/20 transition-all cursor-pointer shrink-0 font-body"
          >
            <option value="+63">PH (+63)</option>
            <option value="+1">US (+1)</option>
            <option value="+65">SG (+65)</option>
          </select>
          <input
            type="tel"
            name="contact_no"
            defaultValue={initialContactNo}
            placeholder="9171234567"
            className="flex-1 rounded-md border border-border bg-background px-3 py-2 text-sm placeholder:text-ink-400/50 focus:outline-none focus:ring-2 focus:ring-accent/20 transition-all text-ink font-body font-mono"
          />
        </div>
      </div>

      {!isEdit && (
        <p className="text-xs text-ink-400">
          This adds the person to the directory only. A SuperAdmin or RSSO provisions their portal account in User Accounts.
        </p>
      )}

      <FormError message={error} />
    </Dialog>
  );
}
