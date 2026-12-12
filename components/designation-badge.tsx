import type { Designation } from "@/lib/profile";

// Primary focal person: filled. Alternate: outlined and muted. Text, not color alone, carries the meaning.
export default function DesignationBadge({ value }: { value: Designation }) {
  return value === "primary" ? (
    <span className="inline-flex items-center rounded px-1.5 py-0.5 text-[11px] font-medium leading-none bg-accent text-white">
      Primary
    </span>
  ) : (
    <span className="inline-flex items-center rounded px-1.5 py-0.5 text-[11px] font-medium leading-none border border-border text-ink-700">
      Alternate
    </span>
  );
}
