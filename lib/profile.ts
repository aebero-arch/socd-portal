import type { PortalRole, StaffMember } from "@/lib/types";

// Types and helpers for My Profile and Personnel Profiles. Safe to import from client
// components; the server-side loaders are in lib/profile-server.ts.

/** A person's directory record, as GET /api/me/profile and /api/people/{id}/profile return it. */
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
  /** Portal account: null = not provisioned yet (User Accounts). */
  account_status: AccountStatus | null;
  /** The person, apart from the account: inactive once they leave. */
  personnel_status: PersonnelStatus;
  is_office_head: boolean;
  /** Only on the viewer's own profile. */
  has_password?: boolean;
};

export type AccountStatus = "active" | "deactivated";
export type PersonnelStatus = "active" | "inactive";

/** How a record's account reads on screen: "Account active", "Not provisioned", "Account deactivated". */
export function accountLabel(status: AccountStatus | null | undefined): string {
  return status === "active" ? "Account active" : status === "deactivated" ? "Account deactivated" : "Not provisioned";
}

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

/** Service names are upper-case in the data; shown in title case. */
export function serviceTitle(s: string | null | undefined) {
  return s ? s.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase()) : "No service yet";
}

/** One row of the Personnel Profiles list (GET /api/people). */
export type PersonSummary = {
  id: string;
  name: string;
  role: string | null;
  unit: string | null;
  office: string | null;
  portal_role: PortalRole | null;
  email: string;
  photo_url: string | null;
  status: StaffMember["status"];
  local_ext: string | null;
  account_status: AccountStatus | null;
  personnel_status: PersonnelStatus;
};
