"use client";

import { useState } from "react";
import { AlertCircle, CheckCircle2 } from "lucide-react";
import { Dialog, DialogActions } from "@/components/dialog";
import { addStaff } from "./actions";
import { importRowForm, type CheckedRow } from "./import-export";

/**
 * The list import's preview: every row from the file, marked ready or with the
 * reason it will be skipped. Nothing is saved until the button is pressed; then
 * the ready rows are added one by one and the result goes back to the page.
 */
export default function ImportDialog({
  fileName,
  rows,
  onClose,
  onDone,
}: {
  fileName: string;
  rows: CheckedRow[];
  onClose: () => void;
  onDone: (added: number, errors: string[]) => void;
}) {
  const [progress, setProgress] = useState<{ current: number; total: number } | null>(null);
  const [onlyProblems, setOnlyProblems] = useState(false);
  const ready = rows.filter((r) => !r.problem);
  const skipped = rows.length - ready.length;
  const shown = onlyProblems ? rows.filter((r) => r.problem) : rows;
  const busy = progress !== null;

  async function run() {
    if (busy || ready.length === 0) return;
    const errors: string[] = rows
      .filter((r) => r.problem)
      .map((r) => `Row ${r.line} (${r.name || r.email || "no name"}): ${r.problem}`);
    let added = 0;
    setProgress({ current: 0, total: ready.length });
    for (let i = 0; i < ready.length; i++) {
      const row = ready[i];
      try {
        const result = await addStaff(null, importRowForm(row));
        if (result.success) added++;
        else errors.push(`Row ${row.line} (${row.name}): ${result.error ?? "Could not be added."}`);
      } catch (err) {
        errors.push(`Row ${row.line} (${row.name}): ${err instanceof Error ? err.message : "Could not be added."}`);
      }
      setProgress({ current: i + 1, total: ready.length });
    }
    onDone(added, errors);
  }

  return (
    <Dialog
      title={`Import personnel · ${fileName}`}
      onClose={onClose}
      busy={busy}
      size="xl"
      footer={
        <DialogActions
          onCancel={onClose}
          busy={busy}
          busyLabel={progress ? `Adding ${progress.current} of ${progress.total}…` : "Adding…"}
          label={ready.length > 0 ? `Import ${ready.length} ${ready.length === 1 ? "person" : "people"}` : "Nothing to import"}
          disabled={ready.length === 0}
          onConfirm={run}
        />
      }
    >
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
        <span className="inline-flex items-center gap-1.5 text-emerald-700">
          <CheckCircle2 size={15} aria-hidden="true" /> {ready.length} ready
        </span>
        {skipped > 0 && (
          <span className="inline-flex items-center gap-1.5 text-red-700">
            <AlertCircle size={15} aria-hidden="true" /> {skipped} will be skipped
          </span>
        )}
        {skipped > 0 && (
          <label className="ml-auto inline-flex items-center gap-2 text-xs text-ink-400 cursor-pointer">
            <input type="checkbox" checked={onlyProblems} onChange={(e) => setOnlyProblems(e.target.checked)} />
            Show only rows with problems
          </label>
        )}
      </div>
      <p className="text-xs text-ink-400">
        Only personnel records are added. No portal accounts are created: provision them in User Accounts.
      </p>

      <div className="overflow-x-auto rounded-md border border-border">
        <table className="w-full text-left text-xs">
          <thead className="bg-ink-50/60 text-ink-400 font-mono uppercase tracking-wide">
            <tr>
              <th scope="col" className="px-3 py-2 font-normal">Row</th>
              <th scope="col" className="px-3 py-2 font-normal">Status</th>
              <th scope="col" className="px-3 py-2 font-normal">Name</th>
              <th scope="col" className="px-3 py-2 font-normal">Position</th>
              <th scope="col" className="px-3 py-2 font-normal">Office</th>
              <th scope="col" className="px-3 py-2 font-normal">Email</th>
              <th scope="col" className="px-3 py-2 font-normal">Contact</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {shown.map((r) => (
              <tr key={r.line} className={r.problem ? "bg-red-50/40" : undefined}>
                <td className="px-3 py-2 font-mono text-ink-400">{r.line}</td>
                <td className="px-3 py-2 min-w-[11rem]">
                  {r.problem ? (
                    <span className="text-red-700">{r.problem}</span>
                  ) : (
                    <span className="text-emerald-700">Ready</span>
                  )}
                </td>
                <td className="px-3 py-2 text-ink min-w-[10rem]">{r.name || <span className="text-ink-400">—</span>}</td>
                <td className="px-3 py-2 min-w-[9rem]">{r.role || <span className="text-ink-400">—</span>}</td>
                <td className="px-3 py-2 whitespace-nowrap">{r.office ?? (r.office_text || <span className="text-ink-400">—</span>)}</td>
                <td className="px-3 py-2 whitespace-nowrap">{r.email || <span className="text-ink-400">—</span>}</td>
                <td className="px-3 py-2 whitespace-nowrap">{r.local_ext || <span className="text-ink-400">—</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Dialog>
  );
}
