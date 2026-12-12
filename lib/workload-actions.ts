"use server";

import { revalidatePath } from "next/cache";
import { backendUrl, getAuthorizationHeaders, getServerToken } from "@/lib/api/server";
import type { PapWorkload, WorkloadSettings, WorkloadSettingsInfo } from "@/lib/types";

async function headers(): Promise<Record<string, string>> {
  const token = await getServerToken();
  if (!token) throw new Error("Unauthorized: No active session.");
  return { "Content-Type": "application/json", ...getAuthorizationHeaders(token) };
}

function errorText(data: any, fallback: string): string {
  if (Array.isArray(data?.detail)) return "Use whole numbers of 0 or more.";
  return data?.detail || fallback;
}

/** Workload settings of every PAP in a year; null if they couldn't be loaded. */
export async function getWorkloadSettings(year: number): Promise<WorkloadSettingsInfo | null> {
  try {
    const res = await fetch(`${backendUrl}/api/workload-settings/${year}`, { headers: await headers(), cache: "no-store" });
    return res.ok ? await res.json() : null;
  } catch {
    return null;
  }
}

/** Save workload settings for a year's PAPs (SuperAdmin/RSSO). */
export async function saveWorkloadSettings(
  year: number,
  paps: (WorkloadSettings & { pap_id: string })[]
): Promise<{ success: boolean; error?: string; data?: WorkloadSettingsInfo }> {
  try {
    const res = await fetch(`${backendUrl}/api/workload-settings/${year}`, {
      method: "PUT",
      headers: await headers(),
      body: JSON.stringify({ paps }),
    });
    const data = await res.json();
    if (!res.ok) return { success: false, error: errorText(data, "Failed to save the workload settings") };
    revalidatePath("/pap-config/rating-settings");
    revalidatePath("/monitoring/[papId]", "page");
    return { success: true, data };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

/** A PAP's workload settings, periods and every province's figures; null if they couldn't be loaded. */
export async function getPapWorkload(papId: string): Promise<PapWorkload | null> {
  try {
    const res = await fetch(`${backendUrl}/api/paps/${papId}/workload`, { headers: await headers(), cache: "no-store" });
    return res.ok ? await res.json() : null;
  } catch {
    return null;
  }
}

/** Save one province's workload and samples responded. A row with both empty is cleared. */
export async function savePapWorkload(
  papId: string,
  office: string,
  rows: { period: string; workload: number | null; responded: number | null; counts?: Record<string, number | null> }[]
): Promise<{ success: boolean; error?: string; data?: PapWorkload }> {
  try {
    const res = await fetch(`${backendUrl}/api/paps/${papId}/workload/${encodeURIComponent(office)}`, {
      method: "PUT",
      headers: await headers(),
      body: JSON.stringify({ rows }),
    });
    const data = await res.json();
    if (!res.ok) return { success: false, error: errorText(data, "Failed to save the workload") };
    return { success: true, data };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}
