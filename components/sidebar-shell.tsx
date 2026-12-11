"use client";

import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { PanelLeft, X } from "lucide-react";

/**
 * Shows and hides the sidebar.
 * - Desktop (md and up): a toggle hides or shows it; the choice is kept in a cookie so
 *   the next page load starts the same way (read in app/(portal)/layout.tsx).
 * - Phone and tablet: the sidebar is a drawer that slides in over the page and closes
 *   on a link, the backdrop, the close button or Escape.
 */

const COOKIE = "sidebar";

type SidebarState = {
  /** Desktop: the sidebar is hidden. */
  hidden: boolean;
  /** Phone/tablet: the drawer is open. */
  mobileOpen: boolean;
  toggle: () => void;
  closeMobile: () => void;
};

const Ctx = createContext<SidebarState | null>(null);

function useSidebar() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("Sidebar parts must be inside <SidebarProvider>.");
  return ctx;
}

/** Below Tailwind's md breakpoint the sidebar is a drawer. */
function isMobile() {
  return typeof window !== "undefined" && window.matchMedia("(max-width: 767px)").matches;
}

export function SidebarProvider({ initialHidden, children }: { initialHidden: boolean; children: React.ReactNode }) {
  const [hidden, setHidden] = useState(initialHidden);
  const [mobileOpen, setMobileOpen] = useState(false);

  function toggle() {
    if (isMobile()) {
      setMobileOpen((o) => !o);
      return;
    }
    setHidden((h) => {
      const next = !h;
      document.cookie = `${COOKIE}=${next ? "hidden" : "shown"}; path=/; max-age=31536000; samesite=lax`;
      return next;
    });
  }

  const closeMobile = useCallback(() => setMobileOpen(false), []);

  return (
    <Ctx.Provider value={{ hidden, mobileOpen, toggle, closeMobile }}>
      {children}
    </Ctx.Provider>
  );
}

/** The sidebar itself: a column on desktop, a drawer on phones. Its links are rendered on the server. */
export function SidebarFrame({ children }: { children: React.ReactNode }) {
  const { hidden, mobileOpen, closeMobile } = useSidebar();

  // While the drawer is open: Escape closes it and the page behind doesn't scroll.
  useEffect(() => {
    if (!mobileOpen) return undefined;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeMobile();
    };
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
    };
  }, [mobileOpen, closeMobile]);

  return (
    <>
      {/* Backdrop behind the drawer (phones only) */}
      <div
        aria-hidden
        onClick={closeMobile}
        className={`fixed inset-0 z-40 bg-ink/40 transition-opacity md:hidden ${
          mobileOpen ? "opacity-100" : "pointer-events-none opacity-0"
        }`}
      />
      <aside
        id="portal-sidebar"
        aria-label="Main navigation"
        className={`fixed inset-y-0 left-0 z-50 flex w-64 flex-col bg-ink text-white shadow-xl transition-transform duration-200 md:sticky md:top-0 md:z-auto md:h-screen md:w-60 md:shrink-0 md:translate-x-0 md:shadow-none ${
          mobileOpen ? "translate-x-0" : "-translate-x-full"
        } ${hidden ? "md:hidden" : "md:flex"}`}
        // A tap on any link closes the drawer on phones.
        onClick={(e) => {
          if ((e.target as HTMLElement).closest("a")) closeMobile();
        }}
      >
        <button
          type="button"
          onClick={closeMobile}
          aria-label="Close menu"
          className="absolute right-3 top-4 rounded-md p-1.5 text-ink-100 hover:bg-white/10 hover:text-white md:hidden cursor-pointer"
        >
          <X size={18} />
        </button>
        {children}
      </aside>
    </>
  );
}

/** The button in the top bar that shows or hides the sidebar (opens the drawer on phones). */
export function SidebarToggle() {
  const { hidden, mobileOpen, toggle } = useSidebar();
  return (
    <button
      type="button"
      onClick={toggle}
      aria-controls="portal-sidebar"
      aria-expanded={mobileOpen || !hidden}
      aria-label="Show or hide the menu"
      title={hidden ? "Show the menu" : "Hide the menu"}
      className="flex h-8 w-8 items-center justify-center rounded-md text-ink-400 hover:bg-ink/5 hover:text-ink transition-colors cursor-pointer"
    >
      <PanelLeft size={18} />
    </button>
  );
}
