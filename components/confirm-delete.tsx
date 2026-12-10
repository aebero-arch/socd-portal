"use client";

import { useState } from "react";
import { AlertTriangle, Trash2 } from "lucide-react";
import { Dialog, FormError } from "@/components/dialog";
import { useSaveStatus } from "@/lib/form-status";

/** Spaces trimmed and squeezed, case ignored: what the typed phrase is compared on. */
function normalise(s: string) {
  return s.trim().replace(/\s+/g, " ").toLowerCase();
}

/**
 * A guarded delete: the person reads what will be lost, ticks each statement, then
 * types "DELETE <name>" before the Delete button works. For PAPs, deliverables and
 * staff accounts, where a slip can't be undone.
 */
export default function ConfirmDeleteDialog({
  title,
  name,
  consequences,
  checks,
  onConfirm,
  onClose,
  onDeleted,
}: {
  /** e.g. "Delete PAP". */
  title: string;
  /** The item's name; the person types "DELETE <name>". */
  name: string;
  /** What will be lost, one line each. */
  consequences: string[];
  /** Statements the person must tick (one or two). */
  checks: string[];
  /** Does the delete; returns the action's result. */
  onConfirm: () => Promise<{ success: boolean; error?: string }>;
  onClose: () => void;
  /** Called after a successful delete (the dialog closes itself first). */
  onDeleted: () => void;
}) {
  const [ticked, setTicked] = useState<boolean[]>(() => checks.map(() => false));
  const [typed, setTyped] = useState("");
  const status = useSaveStatus();
  const phrase = `DELETE ${name.trim().replace(/\s+/g, " ")}`;
  const phraseOk = normalise(typed) === normalise(phrase);
  const ready = ticked.every(Boolean) && phraseOk;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!ready || status.busy) return;
    const res = await status.run(onConfirm, "The delete didn't go through. Nothing was removed.");
    if (res) {
      onClose();
      onDeleted();
    }
  }

  return (
    <Dialog title={title} onClose={onClose} busy={status.busy} onSubmit={submit} size="sm"
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            disabled={status.busy}
            className="px-3 py-1.5 text-xs font-mono text-ink-400 border border-border rounded-md hover:text-ink disabled:opacity-50"
          >
            Keep it
          </button>
          <button
            type="submit"
            disabled={!ready || status.busy}
            className="inline-flex items-center gap-1.5 px-4 py-1.5 bg-red-600 text-white text-xs font-mono rounded-md hover:bg-red-700 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
          >
            <Trash2 size={13} /> {status.busy ? "Deleting…" : "Delete for good"}
          </button>
        </>
      }
    >
      <div className="flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800">
        <AlertTriangle size={16} className="mt-0.5 shrink-0" />
        <div className="space-y-1.5">
          <p className="font-semibold">This can&apos;t be undone.</p>
          <ul className="list-disc space-y-0.5 pl-4">
            {consequences.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
        </div>
      </div>

      <fieldset className="space-y-2">
        <legend className="sr-only">Confirm you understand</legend>
        {checks.map((c, i) => (
          <label key={c} className="flex items-start gap-2 text-sm text-ink cursor-pointer">
            <input
              type="checkbox"
              checked={ticked[i]}
              disabled={status.busy}
              onChange={(e) => setTicked((t) => t.map((v, j) => (j === i ? e.target.checked : v)))}
              className="mt-1 cursor-pointer"
            />
            <span>{c}</span>
          </label>
        ))}
      </fieldset>

      <div>
        <label htmlFor="confirm-delete-phrase" className="block text-xs text-ink-700 mb-1">
          To confirm, type <span className="font-mono font-semibold text-red-700 break-words">{phrase}</span>
        </label>
        <input
          id="confirm-delete-phrase"
          type="text"
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          disabled={status.busy}
          autoComplete="off"
          spellCheck={false}
          className={`w-full rounded-md border bg-background px-3 py-2 text-sm font-mono text-ink focus:outline-none focus:ring-2 ${
            typed && !phraseOk ? "border-amber-300 focus:ring-amber-200" : "border-border focus:ring-red-200"
          }`}
        />
        {typed && !phraseOk && <p className="mt-1 text-[11px] text-amber-700">Doesn&apos;t match yet.</p>}
      </div>

      <FormError message={status.error} />
    </Dialog>
  );
}
