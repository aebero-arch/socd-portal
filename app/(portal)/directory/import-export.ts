import * as XLSX from "xlsx";
import { accountLabel, type PersonSummary } from "@/lib/profile";
import { OFFICES } from "@/lib/types";

// The Personnel Directory's list import (CSV or Excel) and export (CSV).
// Importing adds personnel records only: it never creates portal accounts, and a
// "Portal role" column in the file is ignored. Accounts are provisioned in User Accounts.

/**
 * The personnel sheet of a CSV or Excel file, as rows of text cells.
 * Cells come back as the text Excel shows, so a contact number formatted as
 * 09171234567 keeps its leading zero. CSV cells are never converted to numbers
 * or dates, and quoted commas, quotes and line breaks are handled by SheetJS.
 */
export async function parseImportedData(file: File): Promise<string[][]> {
  const isCsv = file.name.toLowerCase().endsWith(".csv");
  let workbook: XLSX.WorkBook;
  try {
    workbook = isCsv
      ? XLSX.read((await file.text()).replace(/^﻿/, ""), { type: "string", raw: true })
      : XLSX.read(new Uint8Array(await file.arrayBuffer()), { type: "array" });
  } catch {
    throw new Error(isCsv ? "Failed to read the CSV file." : "Failed to read the Excel file.");
  }
  // The import template has an Instructions sheet after the Personnel sheet: prefer the Personnel one.
  const sheetName = workbook.SheetNames.find((s) => s.toLowerCase().includes("personnel")) ?? workbook.SheetNames[0];
  const sheet = sheetName ? workbook.Sheets[sheetName] : undefined;
  if (!sheet) throw new Error("The file has no sheet to read.");
  // Blank rows are kept so that row numbers in messages match the spreadsheet; readImportRows skips them.
  const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, raw: false, defval: "", blankrows: true });
  return rows.map((row) => row.map((cell) => String(cell ?? "").trim()));
}

export type ImportRow = {
  /** Row number in the file, for error messages. */
  line: number;
  name: string;
  role: string;
  /** A portal office, or null when the file's office isn't one. */
  office: string | null;
  /** The office as written in the file. */
  office_text: string;
  email: string;
  local_ext: string;
};

/** Reads the rows to import, or an error message when the columns can't be found. */
export function readImportRows(rows: string[][]): ImportRow[] | string {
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
      office_text: cell(officeIdx),
      email: cell(emailIdx),
      local_ext: cell(phoneIdx),
    });
  });
  if (out.length === 0) return "No valid personnel rows found to import.";
  return out;
}

/** An import row after checking: `problem` says why it will be skipped, or is null. */
export type CheckedRow = ImportRow & { problem: string | null };

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Checks each row before anything is saved: required fields, a known office, a
 * usable email, and no email already in the directory or earlier in the file.
 */
export function checkImportRows(rows: ImportRow[], existingEmails: Iterable<string | null | undefined>): CheckedRow[] {
  const known = new Set<string>();
  for (const e of existingEmails) if (e) known.add(e.trim().toLowerCase());
  const seen = new Map<string, number>();
  return rows.map((row) => {
    const missing = [
      !row.name && "Name",
      !row.role && "Position",
      !row.office_text && "Office",
      !row.email && "Email",
    ].filter(Boolean);
    const email = row.email.toLowerCase();
    let problem: string | null = null;
    if (missing.length > 0) problem = `Missing ${missing.join(", ")}`;
    else if (!row.office) problem = `"${row.office_text}" is not a portal office`;
    else if (!EMAIL.test(row.email)) problem = "Email address doesn't look right";
    else if (known.has(email)) problem = "Already in the directory";
    else if (seen.has(email)) problem = `Same email as row ${seen.get(email)}`;
    if (email && !seen.has(email)) seen.set(email, row.line);
    return { ...row, problem };
  });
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

/** The import file's columns, in the order the template and the export use. */
const IMPORT_HEADERS = ["Name", "Position", "Office/Province", "Email Address", "Contact Number"];

/**
 * Downloads a blank import file: a Personnel sheet with the columns the import
 * reads, an Instructions sheet, and an Offices sheet with the accepted office names.
 */
export function downloadImportTemplate() {
  const offices = ["RSSO", ...OFFICES];
  const ws = XLSX.utils.aoa_to_sheet([IMPORT_HEADERS]);
  ws["!cols"] = [{ wch: 32 }, { wch: 28 }, { wch: 20 }, { wch: 32 }, { wch: 20 }];

  const wsInst = XLSX.utils.aoa_to_sheet([
    ["Column", "Required?", "Accepted values", "Notes"],
    ["Name", "Yes", "Text", "Full name, as it should appear in the directory (e.g. Juan Dela Cruz)"],
    ["Position", "Yes", "Text", "Position or designation (e.g. Statistical Analyst)"],
    ["Office/Province", "Yes", "One name from the Offices sheet", "Must match exactly; capitals don't matter"],
    ["Email Address", "Yes", "An email address", "Must not already be in the directory, or appear twice in this file"],
    ["Contact Number", "No", "e.g. 09171234567 or +63 917 123 4567", "Without a +country code, +63 is assumed"],
    [],
    ["Importing adds personnel records only. It never creates portal accounts: provision those in User Accounts."],
    ["Before anything is saved, the portal shows every row and the reason any row will be skipped."],
  ]);
  wsInst["!cols"] = [{ wch: 18 }, { wch: 11 }, { wch: 38 }, { wch: 70 }];

  const wsOffices = XLSX.utils.aoa_to_sheet([["Office/Province"], ...offices.map((o) => [o])]);
  wsOffices["!cols"] = [{ wch: 24 }];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Personnel");
  XLSX.utils.book_append_sheet(wb, wsInst, "Instructions");
  XLSX.utils.book_append_sheet(wb, wsOffices, "Offices");
  XLSX.writeFile(wb, "Personnel_Import_Template.xlsx");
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

/** The given personnel as export rows: the import's five columns first, so a file can go back in. */
function exportRows(people: PersonSummary[]): string[][] {
  const headers = [...IMPORT_HEADERS, "Status", "Portal Role", "Account", "Personnel Status"];
  return [
    headers,
    ...people.map((p) => [
      p.name ?? "",
      p.role ?? "",
      p.office || p.unit || "",
      p.email ?? "",
      p.local_ext || "",
      p.status || "",
      p.portal_role || "",
      accountLabel(p.account_status),
      p.personnel_status === "inactive" ? "Inactive" : "Active",
    ]),
  ];
}

const exportName = (ext: string) => `personnel_directory_${new Date().toISOString().split("T")[0]}.${ext}`;

/**
 * Downloads the given personnel as an Excel file (the default) or a CSV file.
 * Every cell is written as text, so Excel keeps leading zeros and runs no formulas.
 */
export function exportPeople(people: PersonSummary[], format: "xlsx" | "csv" = "xlsx") {
  const rows = exportRows(people);
  if (format === "xlsx") {
    const ws = XLSX.utils.aoa_to_sheet(rows);
    ws["!cols"] = [{ wch: 32 }, { wch: 28 }, { wch: 20 }, { wch: 32 }, { wch: 20 }, { wch: 12 }, { wch: 12 }, { wch: 18 }, { wch: 16 }];
    ws["!autofilter"] = { ref: XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: rows.length - 1, c: rows[0].length - 1 } }) };
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Personnel");
    XLSX.writeFile(wb, exportName("xlsx"));
    return;
  }
  // The byte-order mark tells Excel the file is UTF-8, so names like Peñaranda show correctly.
  const csv = "\uFEFF" + rows.map((row, i) => row.map((v) => (i === 0 ? `"${v}"` : csvCell(v))).join(",")).join("\r\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8;" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = exportName("csv");
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
