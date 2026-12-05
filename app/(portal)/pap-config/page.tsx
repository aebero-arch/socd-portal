import { requireAccess } from "@/lib/access";
import { getMe } from "@/lib/me";
import PageHeader from "@/components/page-header";
import type { PortalRole } from "@/lib/types";
import { pickYear } from "@/lib/types";
import YearSelect from "@/components/year-select";
import PapConfigClient from "./pap-config-client";
import Link from "next/link";
import { SlidersHorizontal } from "lucide-react";
import { getPapConfigOverview, getFocalAssignments, getStaffOptions } from "./actions";
import { getRatingSettings } from "@/lib/rating-settings-actions";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "PAP Configuration — SOCD Portal",
  description: "Manage Programs, Activities, and Projects configuration for monitoring.",
};

interface Props {
  searchParams: Promise<{ year?: string }>;
}

export default async function PapConfigPage({ searchParams }: Props) {
  const { year: yearParam } = await searchParams;
  const requested = yearParam && /^\d{4}$/.test(yearParam) ? Number(yearParam) : undefined;

  // Start loading the page data straight away, while the access check runs.
  const overviewP = getPapConfigOverview(requested);
  const focalP = getFocalAssignments();
  const staffP = getStaffOptions();

  await requireAccess("/pap-config");
  const userRole: PortalRole | null = (await getMe())?.portal_role ?? null;

  const [overview, focalAssignments, staff] = await Promise.all([overviewP, focalP, staffP]);
  const yearInfo = overview;
  const year = pickYear(yearParam, overview.year);
  const paps = overview.paps;
  const locked = !!(await getRatingSettings(year))?.locked;

  return (
    <div>
      <PageHeader
        title={`${year} PAP Configuration`}
        actions={
          <>
            <Link
              href={`/pap-config/rating-settings?year=${year}`}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md border border-border bg-surface text-xs font-mono text-ink hover:border-accent/50 hover:text-accent transition-colors"
            >
              <SlidersHorizontal size={14} /> Rating Settings
            </Link>
            <YearSelect
              years={[...yearInfo.years, yearInfo.current_year, yearInfo.current_year + 1]}
              value={year}
              basePath="/pap-config"
            />
          </>
        }
      />

      <PapConfigClient
        key={year}
        year={year}
        initialPaps={paps}
        userRole={userRole}
        initialFocal={focalAssignments}
        staff={staff}
        locked={locked}
      />
    </div>
  );
}
