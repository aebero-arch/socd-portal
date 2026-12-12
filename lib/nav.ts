import {
  Award,
  CalendarDays,
  FileBarChart,
  GraduationCap,
  LayoutGrid,
  Link2,
  Megaphone,
  Settings2,
  ShieldCheck,
  UserCog,
  Users,
  type LucideIcon,
} from "lucide-react";
import type { PortalRole } from "@/lib/types";

/**
 * Who can open a module:
 * - hidden:   nobody; the module is being rebuilt and is left out of the sidebar
 * - everyone: every signed-in account
 * - regional: everyone except PSO (provincial) accounts
 * - ratings:  everyone except PSO accounts, and PSO accounts too once RSSO has
 *             released at least one year's ratings
 *             (and heads of PSO offices, who see their province's ratings early)
 * - socd:     SOCD staff and SuperAdmin
 * - admin:    SuperAdmin and RSSO only
 * - accounts: SuperAdmin, RSSO and heads of PSO offices (who provision their own
 *             office's PSO accounts)
 * - superadmin: SuperAdmin only
 */
export type Access = "hidden" | "everyone" | "regional" | "ratings" | "socd" | "admin" | "accounts" | "superadmin";

/** Who is looking: what decides which modules they can open. */
export type Viewer = {
  role: PortalRole | null;
  office?: string | null;
  /** Head of a PSO office. */
  isHead?: boolean;
  /** Whether RSSO has released any year's ratings to PSO accounts. */
  ratingsReleased?: boolean;
};

export type Module = {
  href: string;
  label: string;
  icon: LucideIcon;
  access: Access;
  /** Listed under "Jump to" on the Dashboard. */
  shortcut?: boolean;
  /** Shown apart from the main list in the sidebar. */
  settings?: boolean;
};

// The single list of portal modules. The sidebar, the Dashboard shortcuts and
// each page's access check all read from it, so a module is added, renamed or
// restricted here and nowhere else.
export const MODULES: Module[] = [
  { href: "/", label: "Dashboard", icon: LayoutGrid, access: "everyone" },
  // Who each account sees is decided by the API (GET /api/people): SuperAdmin and RSSO
  // everyone, PSO their own province's staff.
  { href: "/directory", label: "Personnel Directory", icon: Users, access: "everyone", shortcut: true },
  { href: "/monitoring", label: "PAP Monitoring", icon: FileBarChart, access: "everyone", shortcut: true },
  { href: "/trainings", label: "Trainings", icon: GraduationCap, access: "regional", shortcut: true },
  { href: "/leave", label: "Leave Schedule", icon: CalendarDays, access: "socd", shortcut: true },
  { href: "/comms", label: "Comms & Announcements", icon: Megaphone, access: "everyone" },
  { href: "/links", label: "Links & Resources", icon: Link2, access: "regional" },
  // Field Awards ratings: RSSO/SuperAdmin always; PSO once a year is released.
  { href: "/ratings", label: "PAP Ratings", icon: Award, access: "ratings" },
  { href: "/pap-config", label: "PAP Configuration", icon: Settings2, access: "admin", settings: true },
  { href: "/accounts", label: "User Accounts", icon: UserCog, access: "accounts", settings: true },
  { href: "/activity", label: "Activity Log", icon: ShieldCheck, access: "superadmin", settings: true },
];

export function canOpen(access: Access, viewer: Viewer): boolean {
  const { role } = viewer;
  if (access === "hidden") return false;
  if (access === "everyone") return true;
  if (access === "regional") return role !== "PSO";
  if (access === "ratings") return role !== "PSO" || !!viewer.ratingsReleased || !!viewer.isHead;
  if (access === "socd") return role === "SuperAdmin" || viewer.office === "SOCD";
  if (access === "superadmin") return role === "SuperAdmin";
  if (access === "accounts") return role === "SuperAdmin" || role === "RSSO" || !!viewer.isHead;
  return role === "SuperAdmin" || role === "RSSO";
}

export function modulesFor(viewer: Viewer): Module[] {
  return MODULES.filter((m) => canOpen(m.access, viewer));
}

export function moduleFor(href: string): Module {
  const m = MODULES.find((x) => x.href === href);
  if (!m) throw new Error(`No module is registered for ${href} in lib/nav.ts`);
  return m;
}
