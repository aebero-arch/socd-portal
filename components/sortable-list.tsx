"use client";

import { useState } from "react";
import type { ReactNode } from "react";
import { ChevronDown, ChevronUp, GripVertical } from "lucide-react";

/**
 * A list whose items can be reordered by dragging a handle, or with the move-up
 * and move-down buttons beside it (keyboards and touch screens). Items only move
 * within this list, so one list per period keeps deliverables in their period.
 *
 * `children` renders each item and receives the handle to place in the row.
 * With `enabled` false no handle is shown and nothing moves.
 */
export default function SortableList<T extends { id: string }>({
  items,
  enabled,
  onReorder,
  label,
  className,
  children,
}: {
  items: T[];
  enabled: boolean;
  onReorder: (orderedIds: string[]) => void;
  /** Names an item for screen readers, e.g. its deliverable text. */
  label: (item: T) => string;
  className?: string;
  children: (item: T, handle: ReactNode) => ReactNode;
}) {
  // The row being dragged and the row it is over; drag only starts from the handle.
  const [armed, setArmed] = useState<string | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);

  function move(fromId: string, toIndex: number) {
    const ids = items.map((i) => i.id);
    const from = ids.indexOf(fromId);
    if (from < 0 || toIndex < 0 || toIndex >= ids.length || from === toIndex) return;
    ids.splice(from, 1);
    ids.splice(toIndex, 0, fromId);
    onReorder(ids);
  }

  function reset() {
    setArmed(null);
    setDragging(null);
    setOver(null);
  }

  return (
    <div className={className}>
      {items.map((item, index) => {
        const handle = enabled ? (
          <span className="flex flex-col items-center -ml-1 mr-0.5 shrink-0 text-ink-400">
            <button
              type="button"
              aria-label={`Move up: ${label(item)}`}
              title="Move up"
              disabled={index === 0}
              onClick={() => move(item.id, index - 1)}
              className="p-0.5 rounded hover:text-accent hover:bg-accent-50 disabled:opacity-25 disabled:hover:bg-transparent cursor-pointer"
            >
              <ChevronUp size={11} />
            </button>
            <span
              aria-hidden="true"
              title="Drag to reorder within this period"
              onPointerDown={() => setArmed(item.id)}
              onPointerUp={() => setArmed(null)}
              className="p-0.5 rounded cursor-grab active:cursor-grabbing hover:text-accent"
            >
              <GripVertical size={13} />
            </span>
            <button
              type="button"
              aria-label={`Move down: ${label(item)}`}
              title="Move down"
              disabled={index === items.length - 1}
              onClick={() => move(item.id, index + 1)}
              className="p-0.5 rounded hover:text-accent hover:bg-accent-50 disabled:opacity-25 disabled:hover:bg-transparent cursor-pointer"
            >
              <ChevronDown size={11} />
            </button>
          </span>
        ) : null;

        const isOver = over === item.id && dragging !== null && dragging !== item.id;
        return (
          <div
            key={item.id}
            draggable={enabled && armed === item.id}
            onDragStart={(e) => {
              if (!enabled || armed !== item.id) return;
              e.dataTransfer.effectAllowed = "move";
              e.dataTransfer.setData("text/plain", item.id);
              setDragging(item.id);
            }}
            onDragOver={(e) => {
              // Only rows of this list accept the drop.
              if (!dragging) return;
              e.preventDefault();
              e.dataTransfer.dropEffect = "move";
              if (over !== item.id) setOver(item.id);
            }}
            onDrop={(e) => {
              if (!dragging) return;
              e.preventDefault();
              move(dragging, index);
              reset();
            }}
            onDragEnd={reset}
            className={`rounded-lg transition-shadow ${dragging === item.id ? "opacity-50" : ""} ${
              isOver ? "ring-2 ring-accent/40" : ""
            }`}
          >
            {children(item, handle)}
          </div>
        );
      })}
    </div>
  );
}
