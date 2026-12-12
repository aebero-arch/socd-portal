"use server";

import type { Profile } from "@/lib/profile";
import { getPersonProfile } from "@/lib/profile-server";

export type ProfileResult = { ok: true; profile: Profile } | { ok: false; status: number };

/**
 * One person's profile for a year, for the Personnel Directory to load without reloading the page.
 * Runs with the viewer's own session; the API decides whether the viewer may see this person
 * (404 otherwise), so calling this with another id grants nothing.
 */
export async function loadPersonProfile(id: string, year?: number): Promise<ProfileResult> {
  if (typeof id !== "string" || !/^[\w-]{1,64}$/.test(id)) return { ok: false, status: 400 };
  const y = Number.isInteger(year) && year! >= 2000 && year! <= 2100 ? year : undefined;
  const res = await getPersonProfile(id, y);
  return res.ok && res.data ? { ok: true, profile: res.data } : { ok: false, status: res.status };
}
