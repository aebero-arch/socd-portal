"use server";

import {
  backendUrl,
  getAuthorizationHeaders,
  getServerToken,
} from "@/lib/api/server";
import { revalidatePath } from "next/cache";

// Personnel records only. Portal accounts (role, sign-in, activation) are managed in
// User Accounts (app/(portal)/accounts/actions.ts); adding or importing personnel never
// creates an account.

export interface ActionState {
  success: boolean;
  error: string | null;
  message: string | null;
}

async function getAuthHeaders() {
  const token = await getServerToken();
  if (!token) {
    throw new Error("Unauthorized: No active session found.");
  }
  return {
    "Content-Type": "application/json",
    ...getAuthorizationHeaders(token),
  };
}

function refresh() {
  revalidatePath("/directory");
  revalidatePath("/accounts");
}

/** The record fields from the staff dialog (or one imported row). */
function personnelBody(formData: FormData) {
  const areaCode = String(formData.get("area_code") ?? "+63");
  let contactNo = String(formData.get("contact_no") ?? "");
  if (contactNo.startsWith("0")) contactNo = contactNo.substring(1);
  contactNo = contactNo.replace(/\D/g, "");
  return {
    name: String(formData.get("name") ?? ""),
    email: String(formData.get("email") ?? ""),
    role: String(formData.get("role") ?? ""),
    office: String(formData.get("office") ?? ""),
    local_ext: contactNo ? `${areaCode} ${contactNo}` : null,
  };
}

async function detail(res: Response, fallback: string): Promise<string> {
  const data = await res.json().catch(() => null);
  return typeof data?.detail === "string" ? data.detail : fallback;
}

export async function addStaff(state: ActionState | null, formData: FormData): Promise<ActionState> {
  try {
    const res = await fetch(`${backendUrl}/api/personnel`, {
      method: "POST",
      headers: await getAuthHeaders(),
      body: JSON.stringify(personnelBody(formData)),
    });
    if (!res.ok) return { success: false, error: await detail(res, "Failed to add staff member"), message: null };
    refresh();
    return { success: true, error: null, message: "Staff member added." };
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : "An unexpected error occurred.", message: null };
  }
}

export async function editStaff(id: string, state: ActionState | null, formData: FormData): Promise<ActionState> {
  try {
    const res = await fetch(`${backendUrl}/api/personnel/${encodeURIComponent(id)}`, {
      method: "PUT",
      headers: await getAuthHeaders(),
      body: JSON.stringify(personnelBody(formData)),
    });
    if (!res.ok) return { success: false, error: await detail(res, "Failed to update staff member"), message: null };
    refresh();
    return { success: true, error: null, message: "Staff member updated." };
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : "An unexpected error occurred.", message: null };
  }
}

export async function deleteStaff(id: string) {
  try {
    const res = await fetch(`${backendUrl}/api/personnel/${encodeURIComponent(id)}`, {
      method: "DELETE",
      headers: await getAuthHeaders(),
    });
    if (!res.ok) return { success: false, error: await detail(res, "Failed to delete staff member") };
    refresh();
    return { success: true };
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : "An unexpected error occurred." };
  }
}

export async function updateStaffStatus(id: string, status: "in-office" | "wfh" | "on-leave" | "fieldwork") {
  try {
    const res = await fetch(`${backendUrl}/api/personnel/${encodeURIComponent(id)}/status`, {
      method: "PATCH",
      headers: await getAuthHeaders(),
      body: JSON.stringify({ status }),
    });
    if (!res.ok) return { success: false, error: await detail(res, "Failed to update status") };
    refresh();
    return { success: true };
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : "An unexpected error occurred." };
  }
}

/** Marks a person inactive (left the organization; also deactivates their account) or active again. */
export async function setPersonnelStatus(id: string, personnel_status: "active" | "inactive") {
  try {
    const res = await fetch(`${backendUrl}/api/personnel/${encodeURIComponent(id)}/personnel-status`, {
      method: "PATCH",
      headers: await getAuthHeaders(),
      body: JSON.stringify({ personnel_status }),
    });
    if (!res.ok) return { success: false, error: await detail(res, "Failed to update personnel status") };
    refresh();
    return { success: true };
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : "An unexpected error occurred." };
  }
}
