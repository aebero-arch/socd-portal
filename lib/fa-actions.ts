"use server";

import { backendUrl, getAuthorizationHeaders, getServerToken } from "@/lib/api/server";
import type { PapFaScores } from "@/lib/types";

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
