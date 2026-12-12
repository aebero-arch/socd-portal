"use client";

import { useState, type InputHTMLAttributes } from "react";
import { fmtDateWithDay } from "@/lib/types";

/**
 * The browser's date box, with the chosen date spelled out under it
 * ("Thursday, 4 November 2026"). The box itself shows dates in the computer's own
 * format (DD/MM or MM/DD), so the line under it confirms what was picked.
 * Works controlled (value + onChange) or uncontrolled (defaultValue + name).
 */
export default function DateInput({
  value,
  defaultValue,
  onChange,
  ...rest
}: Omit<InputHTMLAttributes<HTMLInputElement>, "type" | "value" | "defaultValue"> & {
  value?: string;
  defaultValue?: string;
}) {
  const [inner, setInner] = useState(defaultValue ?? "");
  const shown = value !== undefined ? value : inner;
  return (
    <>
      <input
        type="date"
        {...rest}
        {...(value !== undefined ? { value } : { defaultValue })}
        onChange={(e) => {
          if (value === undefined) setInner(e.target.value);
          onChange?.(e);
        }}
      />
      {/* Safari shows today's date faintly in an empty box, so say plainly when none is chosen. */}
      <span aria-live="polite" className="mt-1 block text-[11px] text-ink-400">
        {shown ? fmtDateWithDay(shown) : rest.disabled ? "No date" : "No date chosen yet"}
      </span>
    </>
  );
}
