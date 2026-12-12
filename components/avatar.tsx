"use client";

import { useState } from "react";
import { safeHref } from "@/lib/safe-url";

function initialsOf(name: string | null | undefined) {
  return (name ?? "")
    .split(" ")
    .filter(Boolean)
    .map((n) => n[0])
    .join("")
    .toUpperCase()
    .slice(0, 2);
}

// The directory photo when there is an http(s) one that loads, otherwise the person's initials.
// Photos are often Google profile pictures: those can expire or refuse requests that carry a
// referrer, so no referrer is sent and a photo that fails to load falls back to the initials.
export default function Avatar({
  name,
  photoUrl,
  className = "",
}: {
  name: string;
  photoUrl?: string | null;
  /** Size and text size, e.g. "w-16 h-16 text-lg". */
  className?: string;
}) {
  const [failed, setFailed] = useState(false);
  const href = safeHref(photoUrl);
  const src = href && /^https?:\/\//i.test(href) ? href : undefined;
  if (src && !failed) {
    return (
      // A directory photo can live on any host, so next/image (which needs each host listed) isn't used.
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={src}
        alt=""
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className={`rounded-full object-cover shrink-0 ${className}`}
      />
    );
  }
  return (
    <div
      aria-hidden="true"
      className={`rounded-full bg-accent text-white flex items-center justify-center font-medium shrink-0 ${className}`}
    >
      {initialsOf(name)}
    </div>
  );
}
