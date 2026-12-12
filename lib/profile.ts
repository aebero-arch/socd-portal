import { getJson } from "@/lib/api/server";
import type { PortalRole, StaffMember } from "@/lib/types";

/** The signed-in account's directory record, as GET /api/me/profile returns it. */
export type ProfileAccount = {
  id: string;
  name: string;
  email: string;
  /** Position / designation. */
  role: string | null;
  unit: string | null;
  office: string | null;
  portal_role: PortalRole | null;
  local_ext: string | null;
  photo_url: string | null;
  /** Today's work status (an approved leave covering today wins). */
  status: StaffMember["status"];
  /** Every directory record can sign in; the portal has no deactivated accounts. */
  account_status: "active";
  is_office_head: boolean;
  has_password: boolean;
};

export type Designation = "primary" | "alternate";

/** One office of an assignment: a province, Davao City, or "Regional". */
export type AssignmentOffice = {
  office: string;
  designation: Designation;
  /** The other person of the pair: the alternate if this account is primary, and the reverse. */
  partner_name: string | null;
  total: number;
  submitted: number;
  overdue: number;
  /** Earliest due date (ISO) of a deliverable not yet submitted and not overdue. */
  next_due: string | null;
};

/** One PAP this account is focal person or alternate for. */
export type Assignment = {
  pap_id: string;
  pap_name: string;
  service: string | null;
  year: number;
  /** Primary if this account is the focal person for any of its offices. */
  designation: Designation;
  offices: AssignmentOffice[];
  total: number;
  submitted: number;
  overdue: number;
  next_due: string | null;
};

export type Profile = {
  account: ProfileAccount;
  year: number;
  current_year: number;
  /** Years with assignments, plus the current and chosen years. */
  years: number[];
  summary: { total: number; primary: number; alternate: number; services: number };
  assignments: Assignment[];
};

/**
 * The signed-in account's profile for a year (default: the current year, or the latest
 * year with assignments). Always the session's own account: the API takes no person id.
 */
export function getProfile(year?: number) {
  return getJson<Profile>(year ? `/api/me/profile?year=${year}` : "/api/me/profile");
}

/** Service names are upper-case in the data; shown in title case. */
export function serviceTitle(s: string | null | undefined) {
  return s ? s.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase()) : "No service yet";
}
