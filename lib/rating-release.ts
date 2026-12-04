import { cache } from "react";
import { getJson } from "@/lib/api/server";

/**
 * PAP years whose ratings RSSO has released to PSO accounts, newest first.
 * Fetched at most once per page load (the sidebar, access check and page share it).
 */
export const getReleasedYears = cache(async (): Promise<number[]> => {
  const res = await getJson<{ released_years: number[] }>("/api/ratings/release");
  return res.data?.released_years ?? [];
});
