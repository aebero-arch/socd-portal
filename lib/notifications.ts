import { getJson } from "@/lib/api/server";

export type DeliverableAlert = {
  activity_id: string;
  pap_id: string;
  pap_name: string;
  office: string;
  output_deliverable: string;
  /** Due date (ISO): the approved extension if there is one. */
  due: string;
  extended: boolean;
  state: "overdue" | "due_soon";
  /** Days until due; negative when overdue. */
  days: number;
};

export type Notifications = {
  today: string;
  due_soon_days: number;
  /** PAPs the person handles (focal or alternate) for their province. */
  mine: DeliverableAlert[];
  /** Heads of PSO offices: every PAP of their province. */
  office: {
    office: string;
    overdue: number;
    due_soon: number;
    by_pap: { pap_id: string; pap_name: string; overdue: number; due_soon: number }[];
    items: DeliverableAlert[];
  } | null;
  /** Deliverables needing action (each counted once). */
  count: number;
};

/** The signed-in person's notifications; null if they couldn't be loaded. */
export async function getNotifications(): Promise<Notifications | null> {
  const res = await getJson<Notifications>("/api/notifications");
  return res.data;
}
