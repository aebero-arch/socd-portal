import { redirect } from "next/navigation";
import { getMe } from "@/lib/me";
import { canOpen, moduleFor } from "@/lib/nav";
import { getReleasedYears } from "@/lib/rating-release";

/**
 * Call first in a module's page. Accounts that can't open the module (see
 * lib/nav.ts) go back to the Dashboard. Reuses the page load's shared /api/me
 * result, so it adds no request.
 */
export async function requireAccess(href: string): Promise<void> {
  const { access } = moduleFor(href);
  const me = await getMe();
  if (!me) {
    // Role unknown: admin modules stay closed; for the rest the page's own checks apply.
    if (access === "admin" || access === "accounts" || access === "superadmin") redirect("/");
    return;
  }
  const role = me.portal_role ?? null;
  const isHead = !!me.is_office_head;
  // Only PSO staff (not heads) depend on released ratings, so only they need the extra lookup.
  const ratingsReleased =
    access === "ratings" && role === "PSO" && !isHead ? (await getReleasedYears()).length > 0 : false;
  if (!canOpen(access, { role, office: me.office, isHead, ratingsReleased })) redirect("/");
}
