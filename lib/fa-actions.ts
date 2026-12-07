"use server";

import { backendUrl, getAuthorizationHeaders, getServerToken } from "@/lib/api/server";
import type { FaRatingsReport, PapFaScores } from "@/lib/types";

/**
 * A PAP's Field Awards points per deliverable and province, and its round scores.
 * Null when they can't be shown: not signed in, PSO before the year's release, or an error.
 */
export async function getPapFaScores(papId: string): Promise<PapFaScores | null> {
  try {
    const token = await getServerToken();
    if (!token) return null;
    const res = await fetch(`${backendUrl}/api/paps/${papId}/fa-scores`, {
      headers: { ...getAuthorizationHeaders(token) },
      cache: "no-store",
    });
    return res.ok ? await res.json() : null;
  } catch {
    return null;
  }
}

/**
 * Each province's Field Awards ratings for the year or mid-year, with focal persons.
 * `error` says why there is no report (e.g. not released yet for PSO accounts).
 */
export async function getFaRatings(
  year: number,
  period: "year" | "midyear"
): Promise<{ data: FaRatingsReport | null; error?: string }> {
  try {
    const token = await getServerToken();
    if (!token) return { data: null, error: "Please sign in again." };
    const res = await fetch(`${backendUrl}/api/fa-ratings/${year}?period=${period}`, {
      headers: { ...getAuthorizationHeaders(token) },
      cache: "no-store",
    });
    const body = await res.json().catch(() => null);
    if (!res.ok) return { data: null, error: body?.detail || "The ratings couldn't be loaded." };
    return { data: body };
  } catch {
    return { data: null, error: "The ratings couldn't be loaded." };
  }
}
