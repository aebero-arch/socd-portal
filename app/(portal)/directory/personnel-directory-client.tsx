"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Copy, Check, Phone, Mail, UserPlus, Download, Pencil, Trash2, Loader2, Upload, AlertCircle, CheckCircle2 } from "lucide-react";
import type { StaffMember, Office, PortalRole } from "@/lib/types";
import { OFFICES, isOfficeHead } from "@/lib/types";
import StaffModal from "./staff-modal";
import type { EditDialog } from "@/components/dialog";
import { updateStaffStatus, deleteStaff, addStaff } from "./actions";
import ConfirmDeleteDialog from "@/components/confirm-delete";
import * as XLSX from "xlsx";

function parseImportedData(file: File): Promise<any[][]> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    const isCsv = file.name.endsWith(".csv");
    
    if (isCsv) {
      reader.onload = (e) => {
        const text = e.target?.result as string;
        const rows = text.split("\n").map(line => {
          const result = [];
          let current = "";
          let inQuotes = false;
          for (let i = 0; i < line.length; i++) {
            const char = line[i];
            if (char === '"') {
              inQuotes = !inQuotes;
            } else if (char === ',' && !inQuotes) {
              result.push(current.trim());
              current = "";
            } else {
              current += char;
            }
          }
          result.push(current.trim());
          return result;
        }).filter(r => r.length > 0 && r.some(cell => cell !== ""));
        resolve(rows);
      };
      reader.onerror = () => reject(new Error("Failed to read CSV file."));
      reader.readAsText(file);
    } else {
      reader.onload = (e) => {
        try {
          const data = new Uint8Array(e.target?.result as ArrayBuffer);
          const workbook = XLSX.read(data, { type: "array" });
          const sheetName = workbook.SheetNames[0];
          const worksheet = workbook.Sheets[sheetName];
          const rows = XLSX.utils.sheet_to_json(worksheet, { header: 1 }) as any[][];
          resolve(rows);
        } catch (err) {
          reject(new Error("Failed to parse Excel file."));
        }
      };
      reader.onerror = () => reject(new Error("Failed to read Excel file."));
      reader.readAsArrayBuffer(file);
    }
  });
}


function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    await navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <button
      onClick={handleCopy}
      title={`Copy ${text}`}
      className="ml-2 text-ink-400 hover:text-accent transition-colors shrink-0 cursor-pointer"
    >
      {copied ? (
        <Check size={13} className="text-accent" />
      ) : (
        <Copy size={13} />
      )}
    </button>
  );
}

interface ContactRowProps {
  staff: StaffMember;
  onEdit: (staff: StaffMember) => void;
  isSuperAdmin: boolean;
  /** SuperAdmin, or the head of this person's office. */
  canManage: boolean;
  /** Whether the table has an Actions column. */
  showActions: boolean;
}

function ContactRow({ staff, onEdit, isSuperAdmin, canManage, showActions }: ContactRowProps) {
  const [status, setStatus] = useState(staff.status);
  const [isUpdating, setIsUpdating] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const router = useRouter();

  const handleStatusChange = async (e: React.ChangeEvent<HTMLSelectElement>) => {
    const newStatus = e.target.value as StaffMember["status"];
    setStatus(newStatus);
    setIsUpdating(true);
    const result = await updateStaffStatus(staff.id, newStatus);
    setIsUpdating(false);
    if (!result.success) {
      alert(result.error || "Failed to update status");
      setStatus(staff.status); // revert
    }
  };

  // Deleting opens a guarded dialog: read what is lost, tick the statements, type "DELETE <name>".
  const handleDelete = () => setConfirmingDelete(true);

  return (
    <tr className="group border-b border-border last:border-0 hover:bg-accent-50/30 transition-colors">
      <td className="py-3 pl-4 pr-6">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-full bg-ink text-white flex items-center justify-center text-[11px] font-mono shrink-0">
            {staff.name
              .split(" ")
              .map((n) => n[0])
              .join("")
              .toUpperCase()
              .slice(0, 2)}
          </div>
          <div>
            <p className="text-sm font-medium text-ink leading-tight">
              {staff.name}
              {isOfficeHead(staff) && (
                <span className="ml-2 align-middle text-[9px] px-1.5 py-0.5 rounded border border-accent/30 bg-accent-50 text-accent-600 font-mono font-semibold">
                  Head of office
                </span>
              )}
            </p>
            <p className="text-xs text-ink-400 leading-tight mt-0.5">{staff.role}</p>
          </div>
        </div>
      </td>
      <td className="py-3 px-4 hidden md:table-cell">
        <span className="font-mono text-[10px] uppercase tracking-wide text-ink-400 border border-border px-2 py-0.5 rounded">
          {staff.office || staff.unit}
        </span>
      </td>
      <td className="py-3 px-4">
        <div className="flex items-center">
          <a
            href={`mailto:${staff.email}`}
            className="text-sm text-accent hover:text-accent-600 hover:underline font-body truncate max-w-[200px]"
          >
            {staff.email}
          </a>
          <CopyButton text={staff.email} />
        </div>
      </td>
      <td className="py-3 px-4 hidden lg:table-cell">
        {staff.local_ext ? (
          <div className="flex items-center gap-1.5">
            <Phone size={12} className="text-ink-400 shrink-0" />
            <span className="font-mono text-sm text-ink-400">{staff.local_ext}</span>
          </div>
        ) : (
          <span className="text-ink-400/40 text-xs font-mono">—</span>
        )}
      </td>
      <td className="py-3 px-4">
        <select
          value={status}
          onChange={handleStatusChange}
          disabled={!canManage || isUpdating}
          className={`rounded px-2.5 py-1 text-xs font-mono border focus:outline-none transition-all cursor-pointer ${
            status === "in-office" ? "bg-accent-50 border-accent/20 text-accent-600" :
            status === "wfh" ? "bg-warm-50 border-warm/20 text-warm" :
            status === "fieldwork" ? "bg-blue-50 border-blue-200 text-blue-600" :
            "bg-ink-50 border-ink-100 text-ink-400"
          }`}
        >
          <option value="in-office">In Office</option>
          <option value="wfh">WFH</option>
          <option value="fieldwork">Fieldwork</option>
          <option value="on-leave">On Leave</option>
        </select>
      </td>
      {showActions && (
        <td className="py-3 px-4 pr-6">
          <div className="flex items-center gap-2">
            {canManage && (
              <button
                onClick={() => onEdit(staff)}
                title="Edit Staff Member"
                className="p-1 text-ink-400 hover:text-accent hover:bg-accent-50/50 rounded transition-colors cursor-pointer"
              >
                <Pencil size={14} />
              </button>
            )}
            {isSuperAdmin && (
              <button
                onClick={handleDelete}
                title="Delete Staff Member"
                className="p-1 text-ink-400 hover:text-red-500 hover:bg-red-50/50 rounded transition-colors cursor-pointer"
              >
                <Trash2 size={14} />
              </button>
            )}
            {confirmingDelete && (
              <ConfirmDeleteDialog
                title="Delete staff account"
                name={staff.name}
                consequences={[
                  `${staff.name}'s account (${staff.email}${staff.office ? `, ${staff.office}` : ""}).`,
                  "They can no longer sign in, and they leave the directory.",
                ]}
                checks={[
                  `I've checked this is the right person: ${staff.name}, ${staff.email}.`,
                  "I understand that if they only moved office or changed position, editing their record is enough.",
                ]}
                onConfirm={() => deleteStaff(staff.id)}
                onClose={() => setConfirmingDelete(false)}
                onDeleted={() => router.refresh()}
              />
            )}
          </div>
        </td>
      )}
    </tr>
  );
}

const OFFICE_LABELS: Record<Office, { code: string; label: string }> = {
  "ORD": { code: "00", label: "ORD" },
  "CRASD": { code: "01", label: "CRASD" },
  "SOCD": { code: "02", label: "SOCD" },
  "Davao del Norte": { code: "03", label: "Davao del Norte" },
  "Davao del Sur": { code: "04", label: "Davao del Sur" },
  "Davao Oriental": { code: "05", label: "Davao Oriental" },
  "Davao de Oro": { code: "06", label: "Davao de Oro" },
  "Davao Occidental": { code: "07", label: "Davao Occidental" },
};

/**
 * One CSV cell. A value starting with = + - @ (or a tab/return) is prefixed with
 * an apostrophe so Excel shows it as text instead of running it as a formula.
 */
function csvCell(value: string | null | undefined): string {
  let v = String(value ?? "");
  // Phone numbers like "+63 917 123 4567" can't hold a harmful formula; leave them as they are.
  if (/^[=+\-@\t\r]/.test(v) && !/^[+-]?[\d\s().-]+$/.test(v)) v = `'${v}`;
  return `"${v.replace(/"/g, '""')}"`;
}

/** The list import: idle → running(current, total) → done(added, errors) | failed(message). */
type ImportState =
  | { step: "idle" }
  | { step: "running"; current: number; total: number }
  | { step: "done"; added: number; errors: string[] }
  | { step: "failed"; message: string };

export default function PersonnelDirectoryClient({
  staff,
  userRole,
  userOffice,
  isHead = false,
}: {
  staff: StaffMember[];
  userRole: PortalRole | null;
  userOffice?: string | null;
  /** Head of a PSO office: adds and edits their own office's staff. */
  isHead?: boolean;
}) {
  const isSuperOrRsso = userRole === "SuperAdmin" || userRole === "RSSO";

  // Everyone can browse the whole region; only SuperAdmin/RSSO can change records.
  const [activeOffice, setActiveOffice] = useState<Office | "ALL">("ALL");
  const [search, setSearch] = useState("");
  const [dialog, setDialog] = useState<EditDialog<StaffMember>>(null);
  const router = useRouter();
  const [importState, setImport] = useState<ImportState>({ step: "idle" });

  const isSuperAdmin = userRole === "SuperAdmin";
  const headOffice = !isSuperAdmin && isHead ? userOffice ?? null : null;
  const canManage = (s: StaffMember) => isSuperAdmin || (!!headOffice && s.office === headOffice && (s.portal_role ?? "PSO") === "PSO");
  const showActions = isSuperAdmin || !!headOffice;

  const visibleOffices = OFFICES;

  const filtered = staff.filter((s) => {
    const matchesOffice =
      activeOffice === "ALL" || s.office === activeOffice;
    const matchesSearch =
      search === "" ||
      s.name.toLowerCase().includes(search.toLowerCase()) ||
      s.email.toLowerCase().includes(search.toLowerCase()) ||
      s.role.toLowerCase().includes(search.toLowerCase()) ||
      (s.office || "").toLowerCase().includes(search.toLowerCase()) ||
      s.unit.toLowerCase().includes(search.toLowerCase());
    return matchesOffice && matchesSearch;
  });

  const countByOffice = (office: Office | "ALL") =>
    office === "ALL"
      ? staff.length
      : staff.filter((s) => s.office === office).length;

  // Export to Excel / CSV
  const handleExport = () => {
    const headers = ["Name", "Position", "Office/Province", "Email Address", "Contact Number", "Status", "Portal Role"];
    const rows = filtered.map((s) => [
      s.name,
      s.role,
      s.office || s.unit,
      s.email,
      s.local_ext || "",
      s.status,
      s.portal_role || ""
    ]);

    const csvContent = [
      headers.join(","),
      ...rows.map((row) => row.map(csvCell).join(",")),
    ].join("\n");

    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.setAttribute("href", url);
    link.setAttribute("download", `personnel_directory_${new Date().toISOString().split("T")[0]}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleImportFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    
    setImport({ step: "running", current: 0, total: 0 });
    
    try {
      const rows = await parseImportedData(file);
      if (rows.length < 2) {
        setImport({ step: "failed", message: "The selected file is empty or missing headers." });
        return;
      }
      
      const headers = rows[0].map((h: any) => String(h || "").toLowerCase().trim());
      const nameIdx = headers.findIndex((h: string) => h.includes("name"));
      const roleIdx = headers.findIndex((h: string) => h.includes("role") || h.includes("position") || h.includes("designation"));
      const officeIdx = headers.findIndex((h: string) => h.includes("office") || h.includes("province") || h.includes("unit"));
      const emailIdx = headers.findIndex((h: string) => h.includes("email") || h.includes("mail"));
      const phoneIdx = headers.findIndex((h: string) => h.includes("contact") || h.includes("phone") || h.includes("number") || h.includes("local") || h.includes("ext"));
      const portalRoleIdx = headers.findIndex((h: string) => h.includes("portal") || h.includes("access"));
      
      if (nameIdx === -1 || roleIdx === -1 || officeIdx === -1 || emailIdx === -1) {
        setImport({ step: "failed", message: "Invalid file format. Please ensure your file has columns for: Name, Position/Role, Office/Province, and Email Address." });
        return;
      }
      
      const toImport = [];
      for (let i = 1; i < rows.length; i++) {
        const row = rows[i];
        if (!row[nameIdx] && !row[emailIdx]) continue;
        
        const rawOffice = String(row[officeIdx] || "").trim();
        const office = OFFICES.find(o => o.toLowerCase() === rawOffice.toLowerCase()) || null;
        
        const rawPortalRole = portalRoleIdx !== -1 ? String(row[portalRoleIdx] || "").trim() : "";
        let portal_role: PortalRole | null = null;
        if (rawPortalRole.toUpperCase() === "SUPERADMIN") portal_role = "SuperAdmin";
        else if (rawPortalRole.toUpperCase() === "RSSO") portal_role = "RSSO";
        else if (rawPortalRole.toUpperCase() === "PSO") portal_role = "PSO";
        
        toImport.push({
          name: String(row[nameIdx] || "").trim(),
          role: String(row[roleIdx] || "").trim(),
          office,
          email: String(row[emailIdx] || "").trim(),
          local_ext: String(row[phoneIdx] || "").trim(),
          portal_role
        });
      }
      
      if (toImport.length === 0) {
        setImport({ step: "failed", message: "No valid personnel rows found to import." });
        return;
      }
      
      const total = toImport.length;
      setImport({ step: "running", current: 0, total });
      
      let successCount = 0;
      const errors: string[] = [];
      
      for (let i = 0; i < toImport.length; i++) {
        const item = toImport[i];
        
        if (!item.name || !item.role || !item.office || !item.email) {
          errors.push(`Row ${i + 2} (${item.name || item.email || "Unknown"}): Missing required fields or invalid Office name.`);
          setImport({ step: "running", current: i + 1, total });
          continue;
        }
        
        const formData = new FormData();
        formData.append("name", item.name);
        formData.append("email", item.email);
        formData.append("role", item.role);
        formData.append("office", item.office);
        formData.append("portal_role", item.portal_role || "");
        
        let contactNo = item.local_ext;
        let areaCode = "+63";
        if (contactNo.startsWith("+")) {
          const spaceIdx = contactNo.indexOf(" ");
          if (spaceIdx !== -1) {
            areaCode = contactNo.substring(0, spaceIdx);
            contactNo = contactNo.substring(spaceIdx + 1);
          } else {
            areaCode = contactNo.substring(0, 3);
            contactNo = contactNo.substring(3);
          }
        }
        formData.append("area_code", areaCode);
        formData.append("contact_no", contactNo);
        formData.append("create_account", "on");
        
        const result = await addStaff(null, formData);
        if (result.success) {
          successCount++;
        } else {
          errors.push(`Row ${i + 2} (${item.name}): ${result.error}`);
        }
        
        setImport({ step: "running", current: i + 1, total });
      }
      
      setImport({ step: "done", added: successCount, errors });
      router.refresh();
    } catch (err: any) {
      setImport({ step: "failed", message: err.message || "An error occurred while parsing the file." });
    } finally {
      e.target.value = "";
    }
  };

  const handleEditClick = (member: StaffMember) => setDialog({ kind: "edit", item: member });
  const handleAddClick = () => setDialog({ kind: "new" });

  return (
    <div>
      {dialog && (
        <StaffModal
          staff={dialog.kind === "edit" ? dialog.item : undefined}
          headOffice={headOffice}
          onClose={() => setDialog(null)}
          onSuccess={() => {
            setDialog(null);
            router.refresh();
          }}
        />
      )}

      {importState.step === "running" && (
        <div className="mb-6 p-4 border border-accent/20 bg-accent-50/10 rounded-md flex items-center gap-3">
          <Loader2 size={16} className="animate-spin text-accent" />
          <div className="flex-1">
            <p className="text-sm font-semibold text-ink">
              Importing {importState.current} of {importState.total || "…"}
            </p>
            <div className="w-full bg-border h-1.5 rounded-full mt-2 overflow-hidden">
              <div
                className="bg-accent h-full transition-all duration-300"
                style={{ width: `${importState.total ? (importState.current / importState.total) * 100 : 0}%` }}
              />
            </div>
          </div>
        </div>
      )}

      {(importState.step === "done" || importState.step === "failed") && (
        <div
          className={`mb-6 p-4 border rounded-md flex items-start gap-3 ${
            importState.step === "done" && importState.errors.length === 0 ? "border-emerald-200 bg-emerald-50/10" : "border-red-200 bg-red-50/30"
          }`}
        >
          {importState.step === "done" ? (
            <CheckCircle2 size={16} className="text-emerald-600 shrink-0 mt-0.5" />
          ) : (
            <AlertCircle size={16} className="text-red-600 shrink-0 mt-0.5" />
          )}
          <div className="flex-1">
            {importState.step === "done" ? (
              <>
                <p className="text-sm font-semibold text-ink">
                  {importState.added} added{importState.errors.length > 0 && `, ${importState.errors.length} not imported`}
                </p>
                {importState.errors.length > 0 && (
                  <div className="mt-2 text-xs text-red-600 space-y-1 font-body max-h-32 overflow-y-auto">
                    {importState.errors.map((err, idx) => (
                      <p key={idx}>{err}</p>
                    ))}
                  </div>
                )}
              </>
            ) : (
              <p className="text-sm text-red-700">{importState.message}</p>
            )}
          </div>
          <button
            onClick={() => setImport({ step: "idle" })}
            className="text-ink-400 hover:text-ink text-xs font-mono border border-border px-2 py-1 rounded bg-background transition-colors cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Toolbar (Search + Export + Add/Import) */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 mb-6">
        {/* Search */}
        <div className="relative w-full sm:max-w-sm">
          <Mail
            size={15}
            className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-400"
          />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search directory by name, role, or email…"
            className="w-full rounded-md border border-border bg-background pl-9 pr-3 py-2 text-sm placeholder:text-ink-400/60 focus:outline-none focus:ring-2 focus:ring-accent/20 transition-all text-ink"
          />
        </div>

        {/* Buttons */}
        <div className="flex flex-wrap items-center gap-2.5 w-full sm:w-auto">
          <button
            onClick={handleExport}
            className="flex items-center justify-center gap-2 px-4 py-2 border border-border bg-surface text-ink-400 hover:text-accent hover:border-accent text-xs font-mono uppercase tracking-wide rounded-md transition-all cursor-pointer shadow-sm w-full sm:w-auto"
          >
            <Download size={14} />
            Export Directory
          </button>

          {isSuperAdmin && (
            <>
              <input
                type="file"
                id="import-file"
                accept=".csv, .xlsx, .xls"
                onChange={handleImportFileChange}
                disabled={importState.step === "running"}
                className="hidden"
              />
              <label
                htmlFor="import-file"
                className="flex items-center justify-center gap-2 px-4 py-2 border border-border bg-surface text-ink-400 hover:text-accent hover:border-accent text-xs font-mono uppercase tracking-wide rounded-md transition-all cursor-pointer shadow-sm w-full sm:w-auto shrink-0"
              >
                <Upload size={14} />
                Import List
              </label>

              <button
                onClick={handleAddClick}
                className="flex items-center justify-center gap-2 px-4 py-2 bg-ink hover:bg-ink-700 text-white text-xs font-mono uppercase tracking-wide rounded-md transition-colors shadow-sm cursor-pointer w-full sm:w-auto shrink-0"
              >
                <UserPlus size={14} />
                Add Staff
              </button>
            </>
          )}
          {!isSuperAdmin && headOffice && (
            <button
              onClick={handleAddClick}
              className="flex items-center justify-center gap-2 px-4 py-2 bg-ink hover:bg-ink-700 text-white text-xs font-mono uppercase tracking-wide rounded-md transition-colors shadow-sm cursor-pointer w-full sm:w-auto shrink-0"
            >
              <UserPlus size={14} />
              Add Staff to {headOffice}
            </button>
          )}
        </div>
      </div>

      {/* Office Tabs — every role can switch between offices */}
      <div className="flex flex-wrap gap-2 mb-6">
        <button
            onClick={() => setActiveOffice("ALL")}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-mono uppercase tracking-wide transition-all cursor-pointer ${
              activeOffice === "ALL"
                ? "bg-ink text-white"
                : "border border-border text-ink-400 hover:border-accent hover:text-ink"
            }`}
          >
            All
            <span
              className={`text-[10px] rounded-full px-1.5 py-0.5 font-mono ${
                activeOffice === "ALL"
                  ? "bg-white/20 text-white"
                  : "bg-ink-50 text-ink-400"
              }`}
            >
              {countByOffice("ALL")}
            </span>
          </button>

        {visibleOffices.map((office) => {
          const count = countByOffice(office);
          const info = OFFICE_LABELS[office];
          return (
            <button
              key={office}
              onClick={() => setActiveOffice(office)}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-mono uppercase tracking-wide transition-all ${
                activeOffice === office
                  ? "bg-ink text-white"
                  : office === userOffice
                  ? "bg-accent/10 border border-accent/30 text-accent cursor-pointer"
                  : "border border-border text-ink-400 hover:border-accent hover:text-ink cursor-pointer"
              }`}
            >
              <span className="text-[9px] opacity-60">{info.code}</span>
              {info.label}
              <span
                className={`text-[10px] rounded-full px-1.5 py-0.5 font-mono ${
                  activeOffice === office
                    ? "bg-white/20 text-white"
                    : "bg-ink-50 text-ink-400"
                }`}
              >
                {count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Table */}
      <div className="border border-border rounded-lg overflow-hidden bg-surface tick-corners shadow-sm">
        {filtered.length === 0 ? (
          <div className="py-16 text-center text-ink-400">
            <Mail size={28} className="mx-auto mb-3 opacity-30" />
            <p className="text-sm font-mono uppercase tracking-wide">No staff found</p>
            <p className="text-xs mt-1 text-ink-400/60">Try adjusting your search or filter</p>
          </div>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border bg-ink-50/50">
                <th className="text-left py-2.5 pl-4 pr-6 font-mono text-[10px] uppercase tracking-widest text-ink-400">
                  Staff Member
                </th>
                <th className="text-left py-2.5 px-4 font-mono text-[10px] uppercase tracking-widest text-ink-400 hidden md:table-cell">
                  Office / Province
                </th>
                <th className="text-left py-2.5 px-4 font-mono text-[10px] uppercase tracking-widest text-ink-400">
                  Email Address
                </th>
                <th className="text-left py-2.5 px-4 font-mono text-[10px] uppercase tracking-widest text-ink-400 hidden lg:table-cell">
                  Contact Number
                </th>
                <th className="text-left py-2.5 px-4 font-mono text-[10px] uppercase tracking-widest text-ink-400">
                  Status
                </th>
                {showActions && (
                  <th className="text-left py-2.5 px-4 pr-6 font-mono text-[10px] uppercase tracking-widest text-ink-400 w-24">
                    Actions
                  </th>
                )}
              </tr>
            </thead>
            <tbody>
              {filtered.map((s) => (
                <ContactRow
                  key={s.id}
                  staff={s}
                  onEdit={handleEditClick}
                  isSuperAdmin={isSuperAdmin}
                  canManage={canManage(s)}
                  showActions={showActions}
                />
              ))}
            </tbody>
          </table>
        )}
      </div>

      <p className="mt-3 text-right font-mono text-[10px] text-ink-400/60 uppercase tracking-widest">
        {filtered.length} of {staff.length} staff members
      </p>
    </div>
  );
}
