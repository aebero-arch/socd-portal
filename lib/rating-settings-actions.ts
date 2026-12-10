"use server";

import { revalidatePath } from "next/cache";
import { backendUrl, getAuthorizationHeaders, getServerToken } from "@/lib/api/server";
import type { EstWeightsInfo, RatingRoundsInfo, RatingSettings, RatingSettingsInfo, SurveyDomain } from "@/lib/types";

async function headers(): Promise<Record<string, string>> {
  const token = await getServerToken();
  if (!token) throw new Error("Unauthorized: No active session.");
  return { "Content-Type": "application/json", ...getAuthorizationHeaders(token) };
}

/** A year's rating settings, permissions and lock; null if they couldn't be loaded. */
export async function getRatingSettings(year: number): Promise<RatingSettingsInfo | null> {
  try {
    const res = await fetch(`${backendUrl}/api/rating-settings/${year}`, { headers: await headers(), cache: "no-store" });
    return res.ok ? await res.json() : null;
  } catch {
    return null;
  }
}

/** Save a year's rating settings (SuperAdmin/RSSO). */
export async function saveRatingSettings(
  year: number,
  settings: RatingSettings
): Promise<{ success: boolean; error?: string; data?: RatingSettingsInfo }> {
  try {
    const res = await fetch(`${backendUrl}/api/rating-settings/${year}`, {
      method: "PUT",
      headers: await headers(),
      body: JSON.stringify(settings),
    });
    const data = await res.json();
    if (!res.ok) {
      const detail = Array.isArray(data.detail)
        ? "Some values are out of range. Check the numbers and try again."
        : data.detail;
      return { success: false, error: detail || "Failed to save the settings" };
    }
    revalidatePath("/pap-config/rating-settings");
    revalidatePath("/monitoring/[papId]", "page");
    return { success: true, data };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

/** Lock or unlock a year (SuperAdmin/RSSO). */
export async function setYearLock(
  year: number,
  locked: boolean
): Promise<{ success: boolean; error?: string }> {
  try {
    const res = await fetch(`${backendUrl}/api/rating-settings/${year}/lock`, {
      method: "PUT",
      headers: await headers(),
      body: JSON.stringify({ locked }),
    });
    const data = await res.json();
    if (!res.ok) return { success: false, error: data.detail || "Failed to save the lock" };
    revalidatePath("/monitoring");
    revalidatePath("/monitoring/[papId]", "page");
    revalidatePath("/pap-config");
    revalidatePath("/pap-config/rating-settings");
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

/** A year's Field Awards Household rounds with their weights and domains; null if they couldn't be loaded. */
export async function getRatingRounds(year: number): Promise<RatingRoundsInfo | null> {
  try {
    const res = await fetch(`${backendUrl}/api/rating-rounds/${year}`, { headers: await headers(), cache: "no-store" });
    return res.ok ? await res.json() : null;
  } catch {
    return null;
  }
}

/** Save round weights and survey domains (SuperAdmin/RSSO). */
export async function saveRatingRounds(
  year: number,
  rounds: { pap_id: string; period: string; weight: number | null; domain: SurveyDomain | null }[]
): Promise<{ success: boolean; error?: string; data?: RatingRoundsInfo }> {
  try {
    const res = await fetch(`${backendUrl}/api/rating-rounds/${year}`, {
      method: "PUT",
      headers: await headers(),
      body: JSON.stringify({ rounds }),
    });
    const data = await res.json();
    if (!res.ok) {
      const detail = Array.isArray(data.detail)
        ? "Each weight must be a number from 0 to 100."
        : data.detail;
      return { success: false, error: detail || "Failed to save the rounds" };
    }
    revalidatePath("/pap-config/rating-settings");
    return { success: true, data };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

/** Save each PAP's share of the Field Awards Household rating (SuperAdmin/RSSO). */
export async function saveFaPapWeights(
  year: number,
  paps: { pap_id: string; weight: number | null }[]
): Promise<{ success: boolean; error?: string; data?: RatingRoundsInfo }> {
  try {
    const res = await fetch(`${backendUrl}/api/rating-pap-weights/${year}`, {
      method: "PUT",
      headers: await headers(),
      body: JSON.stringify({ paps }),
    });
    const data = await res.json();
    if (!res.ok) {
      const detail = Array.isArray(data.detail) ? "Each weight must be a number from 0 to 100." : data.detail;
      return { success: false, error: detail || "Failed to save the PAP weights" };
    }
    revalidatePath("/pap-config/rating-settings");
    return { success: true, data };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

/** Every PAP of the year with its Field Awards Establishment inclusion and weight; null if they couldn't be loaded. */
export async function getEstWeights(year: number): Promise<EstWeightsInfo | null> {
  try {
    const res = await fetch(`${backendUrl}/api/rating-est-weights/${year}`, { headers: await headers(), cache: "no-store" });
    return res.ok ? await res.json() : null;
  } catch {
    return null;
  }
}

/** Save which PAPs count toward Field Awards Establishment, and their weights (RSSO/SuperAdmin). */
export async function saveEstWeights(
  year: number,
  paps: { pap_id: string; included: boolean; weight: number | null }[]
): Promise<{ success: boolean; error?: string; data?: EstWeightsInfo }> {
  try {
    const res = await fetch(`${backendUrl}/api/rating-est-weights/${year}`, {
      method: "PUT",
      headers: await headers(),
      body: JSON.stringify({ paps }),
    });
    const data = await res.json();
    if (!res.ok) {
      const detail = Array.isArray(data.detail) ? "Each weight must be a number from 0 to 100." : data.detail;
      return { success: false, error: detail || "Failed to save the Establishment PAPs" };
    }
    revalidatePath("/pap-config/rating-settings");
    return { success: true, data };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}
