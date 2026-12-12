"use server";

import { revalidatePath } from "next/cache";
import { backendUrl, getAuthorizationHeaders, getServerToken } from "@/lib/api/server";

// User Accounts: the portal account of an existing personnel record. Every rule
// (who may change what, role/office fit, last SuperAdmin, duplicates) is enforced by
// the API; these only pass the request on with the viewer's own session.

export type AccountResult = { success: boolean; error?: string };

const ID = /^[\w-]{1,64}$/;

async function call(path: string, method: string, body?: unknown): Promise<AccountResult> {
  try {
    const token = await getServerToken();
    if (!token) return { success: false, error: "Your session has ended. Please sign in again." };
    const res = await fetch(`${backendUrl}${path}`, {
      method,
      headers: { "Content-Type": "application/json", ...getAuthorizationHeaders(token) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => null);
      return { success: false, error: typeof data?.detail === "string" ? data.detail : "The change could not be saved." };
    }
    revalidatePath("/accounts");
    revalidatePath("/directory");
    return { success: true };
  } catch {
    return { success: false, error: "The portal API could not be reached. Please try again." };
  }
}

export async function provisionAccount(
  id: string,
  input: { portal_role: string; office: string; auth: "google" | "password"; password?: string; account_status: string },
) {
  if (!ID.test(id)) return { success: false, error: "Unknown person." };
  return call(`/api/accounts/${id}/provision`, "POST", {
    portal_role: input.portal_role,
    office: input.office,
    auth: input.auth,
    password: input.auth === "password" ? input.password ?? "" : null,
    account_status: input.account_status,
  });
}

export async function updateAccount(id: string, portal_role: string, office: string) {
  if (!ID.test(id)) return { success: false, error: "Unknown person." };
  return call(`/api/accounts/${id}`, "PATCH", { portal_role, office });
}

export async function setAccountActive(id: string, active: boolean) {
  if (!ID.test(id)) return { success: false, error: "Unknown person." };
  return call(`/api/accounts/${id}/${active ? "activate" : "deactivate"}`, "POST");
}

/** Sets a password through the existing endpoint (hashing, rules, session reset). */
export async function setAccountPassword(email: string, password: string) {
  return call("/api/auth/set-password", "POST", { email, password });
}

export async function removeAccountPassword(id: string) {
  if (!ID.test(id)) return { success: false, error: "Unknown person." };
  return call(`/api/accounts/${id}/password`, "DELETE");
}
