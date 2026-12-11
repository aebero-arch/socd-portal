"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Bell } from "lucide-react";
import type { DeliverableAlert, Notifications } from "@/lib/notifications";

function dueText(a: DeliverableAlert) {
  if (a.state === "overdue") return `Overdue by ${-a.days} day${a.days === -1 ? "" : "s"}`;
  if (a.days === 0) return "Due today";
  return `Due in ${a.days} day${a.days === 1 ? "" : "s"}`;
}

function AlertRow({ a, showOffice }: { a: DeliverableAlert; showOffice?: boolean }) {
  return (
    <li>
      <Link href={`/monitoring/${a.pap_id}`} className="block px-4 py-2 hover:bg-ink/[0.03]">
        <span className="block text-sm text-ink leading-snug line-clamp-2">{a.output_deliverable}</span>
        <span className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[11px] text-ink-400">
          <span className={a.state === "overdue" ? "text-red-600 font-medium" : "text-amber-700"}>{dueText(a)}</span>
          <span>{a.pap_name}</span>
          {showOffice && <span>· {a.office}</span>}
          {a.extended && <span className="text-purple-700">· extended</span>}
        </span>
      </Link>
    </li>
  );
}

/**
 * Bell in the top bar: deliverables that need action. Focal persons see their own
 * PAPs; heads of office also see a summary of every PAP in their province.
 */
export default function NotificationBell({ data }: { data: Notifications | null }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const count = data?.count ?? 0;

  // Close on a click outside or Escape; the listeners are removed when it closes.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-label={count ? `Notifications: ${count} need action` : "Notifications"}
        title="Notifications"
        className="relative text-ink-400 hover:text-ink transition-colors p-1.5 rounded-md hover:bg-ink/5 flex items-center justify-center cursor-pointer"
      >
        <Bell size={16} />
        {count > 0 && (
          <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-1 rounded-full bg-red-600 text-white text-[10px] font-semibold leading-4 text-center">
            {count > 99 ? "99+" : count}
          </span>
        )}
      </button>
      {open && (
        <div className="fixed inset-x-3 top-14 sm:absolute sm:inset-x-auto sm:top-auto sm:right-0 sm:mt-2 sm:w-[22rem] max-h-[calc(100vh-5rem)] overflow-y-auto rounded-xl border border-border bg-surface shadow-xl z-50">
          <div className="px-4 py-3 border-b border-border">
            <p className="text-sm font-semibold text-ink">Notifications</p>
            <p className="text-[11px] text-ink-400">
              Not yet submitted: overdue, or due within {data?.due_soon_days ?? 7} days.
            </p>
          </div>
          <div className="max-h-[70vh] overflow-y-auto py-1">
            {!data ? (
              <p className="px-4 py-6 text-center text-sm text-ink-400">Notifications couldn&apos;t be loaded.</p>
            ) : (
              <>
                {data.office && (
                  <section className="pb-1">
                    <p className="px-4 pt-2 pb-1 text-[10px] font-mono uppercase tracking-wider text-ink-400">
                      {data.office.office} · all PAPs
                    </p>
                    {data.office.overdue + data.office.due_soon === 0 ? (
                      <p className="px-4 py-2 text-sm text-ink-400">Nothing overdue or due soon in your office.</p>
                    ) : (
                      <>
                        <p className="px-4 pb-1 text-sm text-ink">
                          <span className="text-red-600 font-semibold">{data.office.overdue} overdue</span>
                          <span className="text-ink-400"> · </span>
                          <span className="text-amber-700 font-semibold">{data.office.due_soon} due soon</span>
                        </p>
                        <ul>
                          {data.office.by_pap.map((p) => (
                            <li key={p.pap_id}>
                              <Link
                                href={`/monitoring/${p.pap_id}`}
                                className="flex items-center justify-between gap-3 px-4 py-1.5 text-xs hover:bg-ink/[0.03]"
                              >
                                <span className="text-ink-700 truncate">{p.pap_name}</span>
                                <span className="shrink-0 font-mono">
                                  {p.overdue > 0 && <span className="text-red-600">{p.overdue} overdue</span>}
                                  {p.overdue > 0 && p.due_soon > 0 && <span className="text-ink-400"> · </span>}
                                  {p.due_soon > 0 && <span className="text-amber-700">{p.due_soon} due soon</span>}
                                </span>
                              </Link>
                            </li>
                          ))}
                        </ul>
                      </>
                    )}
                  </section>
                )}
                <section className={data.office ? "border-t border-border pt-1" : ""}>
                  <p className="px-4 pt-2 pb-1 text-[10px] font-mono uppercase tracking-wider text-ink-400">
                    PAPs you handle
                  </p>
                  {data.mine.length === 0 ? (
                    <p className="px-4 py-2 pb-3 text-sm text-ink-400">
                      Nothing overdue or due soon for the PAPs where you&apos;re the focal person or alternate.
                    </p>
                  ) : (
                    <ul className="pb-1">
                      {data.mine.map((a) => (
                        <AlertRow key={`${a.activity_id}-${a.office}`} a={a} />
                      ))}
                    </ul>
                  )}
                </section>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
