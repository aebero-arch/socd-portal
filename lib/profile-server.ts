import { getJson } from "@/lib/api/server";
import type { PersonSummary, Profile } from "@/lib/profile";

function withYear(path: string, year?: number) {
  return year ? `${path}?year=${year}` : path;
}

/**
 * The signed-in account's profile for a year (default: the current year, or the latest
 * year with assignments). Always the session's own account: the API takes no person id.
 */
export function getProfile(year?: number) {
  return getJson<Profile>(withYear("/api/me/profile", year));
}

/** Personnel the viewer may open in the Personnel Directory (the API applies the scope). */
export function getPeople() {
  return getJson<PersonSummary[]>("/api/people");
}

/** One person's profile for a year; 404 when the person is outside the viewer's scope. */
export function getPersonProfile(id: string, year?: number) {
  return getJson<Profile>(withYear(`/api/people/${encodeURIComponent(id)}/profile`, year));
}

/** A year from the address (?year=), or undefined when it's missing or out of range. */
export function yearParam(value: string | undefined): number | undefined {
  const n = Number(value);
  return Number.isInteger(n) && n >= 2000 && n <= 2100 ? n : undefined;
}
