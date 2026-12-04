import { requireAccess } from "@/lib/access";
import PageHeader from "@/components/page-header";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "PAP Ratings — SOCD Portal",
  description: "Year-end Field Awards ratings per province, per focal person and per project.",
};

/**
 * The old ratings were retired in Dec 2026. This page comes back with the Field
 * Awards ratings; until then the module is hidden (lib/nav.ts) and requireAccess
 * sends anyone who opens /ratings back to the Dashboard.
 */
export default async function RatingsPage() {
  await requireAccess("/ratings");

  return (
    <div>
      <PageHeader title="PAP Ratings" />
      <div className="border border-border rounded-xl bg-surface p-10 text-center text-sm text-ink-400">
        Field Awards ratings are being set up. This page will return once the criteria are in place.
      </div>
    </div>
  );
}
