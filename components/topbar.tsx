import Link from "next/link";
import { KeyRound, LogOut } from "lucide-react";
import { logout } from "@/app/login/actions";
import { getMe } from "@/lib/me";
import { getNotifications } from "@/lib/notifications";
import Avatar from "./avatar";
import NotificationBell from "./notification-bell";
import { SidebarToggle } from "./sidebar-shell";

// Every portal page is behind sign-in (see app/(portal)/layout.tsx), so there is always a user here.
export default async function Topbar() {
  const [me, notifications] = await Promise.all([getMe(), getNotifications()]);
  const name = me?.name ?? "";
  const role = me?.portal_role ? `${me.portal_role}${me.office ? ` · ${me.office}` : ""}` : me?.role ?? "";

  return (
    <header className="h-14 border-b border-border bg-surface/80 backdrop-blur flex items-center justify-between gap-3 px-3 sm:px-6 md:px-8 sticky top-0 z-30">
      <div className="flex items-center gap-2">
        <SidebarToggle />
        <span className="font-display text-sm font-semibold text-ink md:hidden">SOCD Portal</span>
      </div>
      <div className="flex items-center gap-1.5 sm:gap-3" title={role}>
        <NotificationBell data={notifications} />
        <Link
          href="/profile"
          className="flex items-center gap-2 rounded-full sm:rounded-md p-0.5 sm:pr-2 hover:bg-ink/5 transition-colors"
          title="My profile"
          aria-label="My profile"
        >
          <Avatar name={name} photoUrl={me?.photo_url} className="w-8 h-8 text-xs" />
          <span className="hidden sm:block text-sm font-medium">{name}</span>
        </Link>
        <Link
          href="/account"
          className="text-ink-400 hover:text-ink transition-colors p-1.5 rounded-md hover:bg-ink/5 flex items-center justify-center"
          title="Change password"
          aria-label="Change password"
        >
          <KeyRound size={16} />
        </Link>
        <form action={logout}>
          <button
            type="submit"
            className="text-ink-400 hover:text-red-500 transition-colors p-1.5 rounded-md hover:bg-red-50/50 flex items-center justify-center cursor-pointer"
            title="Sign out"
            aria-label="Sign out"
          >
            <LogOut size={16} />
          </button>
        </form>
      </div>
    </header>
  );
}
