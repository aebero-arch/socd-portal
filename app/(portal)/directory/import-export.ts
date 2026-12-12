import * as XLSX from "xlsx";
import { accountLabel, type PersonSummary } from "@/lib/profile";
import { OFFICES } from "@/lib/types";

// The Personnel Directory's list import (CSV or Excel) and export (CSV).
// Importing adds personnel records only: it never creates portal accounts, and a
// "Portal role" column in the file is ignored. Accounts are provisioned in User Accounts.

/** The first sheet of a CSV or Excel file, as rows of cells. */
export function parseImportedData(file: File): Promise<unknown[][]> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    if (file.name.toLowerCase().endsWith(".csv")) {
      reader.onload = (e) => {
        const text = e.target?.result as string;
        const rows = text
          .split(/\r?\n/)
          .map((line) => {
            const result: string[] = [];
            let current = "";
            let inQuotes = false;
            for (const char of line) {
              if (char === '"') inQuotes = !inQuotes;
              else if (char === "," && !inQuotes) {
                result.push(current.trim());
                current = "";
              } else current += char;
            }
            result.push(current.trim());
            return result;
          })
          .filter((r) => r.some((cell) => cell !== ""));
        resolve(rows);
      };
      reader.onerror = () => reject(new Error("Failed to read CSV file."));
      reader.readAsText(file);
    } else {
      reader.onload = (e) => {
        try {
          const workbook = XLSX.read(new Uint8Array(e.target?.result as ArrayBuffer), { type: "array" });
          const sheet = workbook.Sheets[workbook.SheetNames[0]];
          resolve(XLSX.utils.sheet_to_json(sheet, { header: 1 }) as unknown[][]);
        } catch {
          reject(new Error("Failed to parse Excel file."));
        }
      };
      reader.onerror = () => reject(new Error("Failed to read Excel file."));
      reader.readAsArrayBuffer(file);
    }
  });
}

export type ImportRow = {
  /** Row number in the file, for error messages. */
  line: number;
  name: string;
  role: string;
  office: string | null;
  email: string;
  local_ext: string;
};

/** Reads the rows to import, or an error message when the columns can't be found. */
export function readImportRows(rows: unknown[][]): ImportRow[] | string {
  if (rows.length < 2) return "The selected file is empty or missing headers.";
  const headers = rows[0].map((h) => String(h ?? "").toLowerCase().trim());
  const find = (...keys: string[]) => headers.findIndex((h) => keys.some((k) => h.includes(k)));
  // "Portal role" would match "role": look for the position column first by its clearer names.
  const nameIdx = find("name");
  let roleIdx = find("position", "designation");
  if (roleIdx === -1) roleIdx = headers.findIndex((h) => h.includes("role") && !h.includes("portal"));
  const officeIdx = find("office", "province", "unit");
  const emailIdx = find("email", "mail");
  const phoneIdx = find("contact", "phone", "number", "local", "ext");
  if (nameIdx === -1 || roleIdx === -1 || officeIdx === -1 || emailIdx === -1) {
    return "Invalid file format. Please ensure your file has columns for: Name, Position/Role, Office/Province, and Email Address.";
  }
  const offices: string[] = [...OFFICES, "RSSO"];
  const out: ImportRow[] = [];
  rows.slice(1).forEach((row, i) => {
    const cell = (idx: number) => (idx === -1 ? "" : String(row[idx] ?? "").trim());
    if (!cell(nameIdx) && !cell(emailIdx)) return;
    const rawOffice = cell(officeIdx).toLowerCase();
    out.push({
      line: i + 2,
      name: cell(nameIdx),
      role: cell(roleIdx),
      office: offices.find((o) => o.toLowerCase() === rawOffice) ?? null,
      email: cell(emailIdx),
      local_ext: cell(phoneIdx),
    });
  });
  if (out.length === 0) return "No valid personnel rows found to import.";
  return out;
}

/** One imported row as the staff dialog's form fields. */
export function importRowForm(item: ImportRow): FormData {
  const formData = new FormData();
  formData.append("name", item.name);
  formData.append("email", item.email);
  formData.append("role", item.role);
  formData.append("office", item.office ?? "");
  let contactNo = item.local_ext;
  let areaCode = "+63";
  if (contactNo.startsWith("+")) {
    const spaceIdx = contactNo.indexOf(" ");
    areaCode = spaceIdx !== -1 ? contactNo.substring(0, spaceIdx) : contactNo.substring(0, 3);
    contactNo = spaceIdx !== -1 ? contactNo.substring(spaceIdx + 1) : contactNo.substring(3);
  }
  formData.append("area_code", areaCode);
  formData.append("contact_no", contactNo);
  return formData;
}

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

/** Downloads the given personnel as a CSV file. */
export function exportPeople(people: PersonSummary[]) {
  const headers = ["Name", "Position", "Office/Province", "Email Address", "Contact Number", "Status", "Portal Role", "Account", "Personnel Status"];
  const rows = people.map((p) => [
    p.name,
    p.role,
    p.office || p.unit,
    p.email,
    p.local_ext || "",
    p.status,
    p.portal_role || "",
    accountLabel(p.account_status),
    p.personnel_status === "inactive" ? "Inactive" : "Active",
  ]);
  const csv = [headers.join(","), ...rows.map((row) => row.map(csvCell).join(","))].join("\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8;" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `personnel_directory_${new Date().toISOString().split("T")[0]}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
