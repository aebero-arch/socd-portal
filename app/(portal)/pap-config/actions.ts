"use server";

import { backendUrl, getAuthorizationHeaders, getServerToken } from "@/lib/api/server";
import { revalidatePath } from "next/cache";
import type { Pap, PapActivity, PapYears, ActivityType, FocalAssignment, StaffOption, FaCategory, FaOutput, SurveyDomain } from "@/lib/types";

async function getAuthHeaders() {
  const token = await getServerToken();
  if (!token) throw new Error("Unauthorized: No active session.");
  return {
    "Content-Type": "application/json",
    ...getAuthorizationHeaders(token),
  };
}

export interface ActivityTemplateItem {
  activity_type: ActivityType;
  quarter?: string | null;
  month?: string | null;
  output_deliverable: string;
  /** Due start date; may equal the deadline. */
  start_date: string;
  /** Due end date. */
  deadline: string;
  response_rate_fillable: boolean;
  rate_ipcr?: boolean;
  rate_field_awards?: boolean;
  fa_category?: FaCategory | null;
  /** "NR" / "DF" for Household; "" or null clears it. */
  fa_output?: FaOutput | "" | null;
  monitoring_only?: boolean;
}

/** Import rows can also set their round's weight and survey domain. */
export interface ImportActivityItem extends ActivityTemplateItem {
  round_weight?: number | null;
  survey_domain?: SurveyDomain | null;
}

/** One row of the whole-year import: an activity plus the name of its PAP. */
export interface YearActivityRow extends ImportActivityItem {
  pap_name: string;
}

export interface CreatePapPayload {
  name: string;
  service: string;
  year: number;
  /** Provinces and domains covered; leave out for the five provinces. */
  offices?: string[];
  outputs: ImportActivityItem[];
}

export interface AddActivityPayload {
  pap_id: string;
  activity_type: ActivityType;
  quarter?: string | null;
  month?: string | null;
  output_deliverable: string;
  start_date: string;
  deadline: string;
  response_rate_fillable: boolean;
  rate_ipcr?: boolean;
  rate_field_awards?: boolean;
  fa_category?: FaCategory | null;
  /** "NR" / "DF" for Household; "" or null clears it. */
  fa_output?: FaOutput | "" | null;
  monitoring_only?: boolean;
}

export interface UpdateActivityPayload {
  activity_type?: ActivityType;
  quarter?: string | null;
  month?: string | null;
  output_deliverable?: string;
  start_date?: string;
  deadline?: string;
  response_rate_fillable?: boolean;
  rate_ipcr?: boolean;
  rate_field_awards?: boolean;
  fa_category?: FaCategory | null;
  /** "NR" / "DF" for Household; "" or null clears it. */
  fa_output?: FaOutput | "" | null;
  monitoring_only?: boolean;
}

export async function createPap(
  payload: CreatePapPayload
): Promise<{ success: boolean; error?: string; data?: Pap }> {
  try {
    const headers = await getAuthHeaders();
    const res = await fetch(`${backendUrl}/api/paps`, {
      method: "POST",
      headers,
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) return { success: false, error: data.detail || "Failed to create PAP" };
    revalidatePath("/pap-config");
    revalidatePath("/monitoring");
    revalidatePath("/monitoring/[papId]", "page");
    return { success: true, data: data.data };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

export async function updatePap(
  id: string,
  name: string,
  service: string | null,
  year: number,
  /** Provinces and domains covered; leave out to keep them as they are. */
  offices?: string[]
): Promise<{ success: boolean; error?: string; data?: Pap }> {
  try {
    const headers = await getAuthHeaders();
    const res = await fetch(`${backendUrl}/api/paps/${id}`, {
      method: "PUT",
      headers,
      body: JSON.stringify(offices ? { name, service, year, offices } : { name, service, year }),
    });
    const data = await res.json();
    if (!res.ok) return { success: false, error: data.detail || "Failed to update PAP" };
    revalidatePath("/pap-config");
    revalidatePath("/monitoring");
    revalidatePath("/monitoring/[papId]", "page");
    return { success: true, data: data.data };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

export async function deletePap(id: string): Promise<{ success: boolean; error?: string }> {
  try {
    const headers = await getAuthHeaders();
    const res = await fetch(`${backendUrl}/api/paps/${id}`, {
      method: "DELETE",
      headers,
    });
    if (!res.ok) {
      const data = await res.json();
      return { success: false, error: data.detail || "Failed to delete PAP" };
    }
    revalidatePath("/pap-config");
    revalidatePath("/monitoring");
    revalidatePath("/monitoring/[papId]", "page");
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

export async function addActivityToPap(
  payload: AddActivityPayload
): Promise<{ success: boolean; error?: string; data?: PapActivity }> {
  try {
    const headers = await getAuthHeaders();
    const res = await fetch(`${backendUrl}/api/monitoring`, {
      method: "POST",
      headers,
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) return { success: false, error: data.detail || "Failed to add activity" };
    revalidatePath("/pap-config");
    revalidatePath("/monitoring");
    revalidatePath("/monitoring/[papId]", "page");
    return { success: true, data: data.data };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

export async function addActivitiesBulk(
  papId: string,
  activities: ImportActivityItem[]
): Promise<{ success: boolean; error?: string; count?: number; data?: PapActivity[] }> {
  try {
    const headers = await getAuthHeaders();
    const res = await fetch(`${backendUrl}/api/monitoring/bulk`, {
      method: "POST",
      headers,
      body: JSON.stringify({ pap_id: papId, activities }),
    });
    const data = await res.json();
    if (!res.ok) return { success: false, error: data.detail || "Failed to import activities" };
    revalidatePath("/pap-config");
    revalidatePath("/monitoring");
    revalidatePath("/monitoring/[papId]", "page");
    return { success: true, count: data.count, data: data.data };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

/**
 * Whole-year import: every row names its PAP, matched by name to that year's PAPs.
 * All rows go in together, or none do.
 */
export async function importActivitiesForYear(
  year: number,
  rows: YearActivityRow[]
): Promise<{ success: boolean; error?: string; count?: number; paps?: number }> {
  try {
    const headers = await getAuthHeaders();
    const res = await fetch(`${backendUrl}/api/monitoring/bulk-year`, {
      method: "POST",
      headers,
      body: JSON.stringify({ year, rows }),
    });
    const data = await res.json();
    if (!res.ok) return { success: false, error: data.detail || "Failed to import activities" };
    revalidatePath("/pap-config");
    revalidatePath("/monitoring");
    revalidatePath("/monitoring/[papId]", "page");
    revalidatePath("/ratings");
    return { success: true, count: data.count, paps: data.paps };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

/** Save the order of a PAP's activities: every activity id of the PAP, in order. */
export async function reorderActivities(
  papId: string,
  ids: string[]
): Promise<{ success: boolean; error?: string }> {
  try {
    const headers = await getAuthHeaders();
    const res = await fetch(`${backendUrl}/api/paps/${papId}/activity-order`, {
      method: "PUT",
      headers,
      body: JSON.stringify({ ids }),
    });
    const data = await res.json();
    if (!res.ok) return { success: false, error: data.detail || "Failed to save the order" };
    revalidatePath("/monitoring/[papId]", "page");
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

export async function updateActivity(
  id: string,
  patch: UpdateActivityPayload
): Promise<{ success: boolean; error?: string; data?: PapActivity }> {
  try {
    const headers = await getAuthHeaders();
    const res = await fetch(`${backendUrl}/api/monitoring/${id}`, {
      method: "PATCH",
      headers,
      body: JSON.stringify(patch),
    });
    const data = await res.json();
    if (!res.ok) return { success: false, error: data.detail || "Failed to update activity" };
    revalidatePath("/pap-config");
    revalidatePath("/monitoring");
    revalidatePath("/monitoring/[papId]", "page");
    return { success: true, data: data.data };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

export async function deleteActivity(id: string): Promise<{ success: boolean; error?: string }> {
  try {
    const headers = await getAuthHeaders();
    const res = await fetch(`${backendUrl}/api/monitoring/${id}`, {
      method: "DELETE",
      headers,
    });
    if (!res.ok) {
      const data = await res.json();
      return { success: false, error: data.detail || "Failed to delete activity" };
    }
    revalidatePath("/pap-config");
    revalidatePath("/monitoring");
    revalidatePath("/monitoring/[papId]", "page");
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

export interface PapWithDetails extends Pap {
  activities: PapActivity[];
}

export async function getPapsWithActivities(year: number): Promise<PapWithDetails[]> {
  try {
    const headers = await getAuthHeaders();
    const [papsRes, monRes] = await Promise.all([
      fetch(`${backendUrl}/api/paps?year=${year}`, { headers, cache: "no-store" }),
      fetch(`${backendUrl}/api/monitoring`, { headers, cache: "no-store" }),
    ]);
    const paps: Pap[] = papsRes.ok ? await papsRes.json() : [];
    const activities: PapActivity[] = monRes.ok ? await monRes.json() : [];

    return paps.map((p) => ({
      ...p,
      activities: activities.filter((a) => a.pap_id === p.id),
    }));
  } catch {
    return [];
  }
}

/**
 * One request for the PAP Configuration page: year info plus that year's PAPs,
 * each with its activities. Without a year, the API picks the default one.
 */
export async function getPapConfigOverview(
  year?: number
): Promise<PapYears & { year: number; paps: PapWithDetails[] }> {
  const thisYear = Number(new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Manila" }).slice(0, 4));
  const fallback = { years: [], current_year: thisYear, default_year: thisYear, year: year ?? thisYear, paps: [] };
  try {
    const headers = await getAuthHeaders();
    const query = new URLSearchParams({ with_activities: "true" });
    if (year) query.set("year", String(year));
    const res = await fetch(`${backendUrl}/api/paps/overview?${query}`, { headers, cache: "no-store" });
    if (!res.ok) return fallback;
    return await res.json();
  } catch {
    return fallback;
  }
}

// ── Copy a year's PAPs to another year ───────────────────────────────────────
export interface CopyYearResult {
  success: boolean;
  error?: string;
  copied?: string[];
  skipped?: string[];
  activities_copied?: number;
}

/** PAPs of one year (name, Service, id), for picking which ones to copy. */
export async function getPapsForYear(year: number): Promise<Pap[]> {
  try {
    const headers = await getAuthHeaders();
    const res = await fetch(`${backendUrl}/api/paps?year=${year}`, { headers, cache: "no-store" });
    return res.ok ? await res.json() : [];
  } catch {
    return [];
  }
}

/** Copy PAPs from one year to another. Pass papIds to copy only those PAPs. */
export async function copyPapsToYear(
  fromYear: number,
  toYear: number,
  papIds?: string[]
): Promise<CopyYearResult> {
  try {
    const headers = await getAuthHeaders();
    const res = await fetch(`${backendUrl}/api/paps/copy-year`, {
      method: "POST",
      headers,
      body: JSON.stringify({ from_year: fromYear, to_year: toYear, pap_ids: papIds ?? null }),
    });
    const data = await res.json();
    if (!res.ok) return { success: false, error: data.detail || "Failed to copy PAPs" };
    revalidatePath("/pap-config");
    revalidatePath("/monitoring");
    revalidatePath("/ratings");
    return {
      success: true,
      copied: data.copied,
      skipped: data.skipped,
      activities_copied: data.activities_copied,
    };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

// ── Focal persons ────────────────────────────────────────────────────────────
export async function getFocalAssignments(): Promise<FocalAssignment[]> {
  try {
    const headers = await getAuthHeaders();
    const res = await fetch(`${backendUrl}/api/focal-persons`, { headers, cache: "no-store" });
    return res.ok ? await res.json() : [];
  } catch {
    return [];
  }
}

export async function getStaffOptions(): Promise<StaffOption[]> {
  try {
    const headers = await getAuthHeaders();
    const res = await fetch(`${backendUrl}/api/personnel`, { headers, cache: "no-store" });
    if (!res.ok) return [];
    const rows: { id: string; name: string; office: string | null; role: string | null }[] = await res.json();
    return rows
      .filter((r) => r.office)
      .map((r) => ({ id: r.id, name: r.name, office: r.office as string, role: r.role ?? "" }))
      .sort((a, b) => a.name.localeCompare(b.name));
  } catch {
    return [];
  }
}

export async function saveFocalAssignment(
  papId: string,
  office: string,
  focalId: string | null,
  alternateId: string | null
): Promise<{ success: boolean; error?: string; data?: FocalAssignment }> {
  try {
    const headers = await getAuthHeaders();
    const res = await fetch(
      `${backendUrl}/api/paps/${papId}/focal-persons/${encodeURIComponent(office)}`,
      {
        method: "PUT",
        headers,
        body: JSON.stringify({ focal_id: focalId, alternate_id: alternateId }),
      }
    );
    const data = await res.json();
    if (!res.ok) return { success: false, error: data.detail || "Failed to save focal persons" };
    revalidatePath("/pap-config");
    revalidatePath("/ratings");
    revalidatePath("/monitoring");
    revalidatePath("/monitoring/[papId]", "page");
    return { success: true, data: data.data };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}
