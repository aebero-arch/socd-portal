import { getPapsOverview, getAllFocalAssignments, getMyProfile } from "@/lib/monitoring-actions";
import { getReleasedYears } from "@/lib/rating-release";
import ReleaseSwitch from "../ratings/release-switch";
import LockSwitch from "./lock-switch";
import { getRatingSettings } from "@/lib/rating-settings-actions";
import PageHeader from "@/components/page-header";
import { pickYear } from "@/lib/types";
import YearSelect from "@/components/year-select";
import PapListClient from "./pap-list-client";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "PAP Monitoring — SOCD Portal",
  description: "Track progress and status of Programs, Activities and Projects",
};

interface Props {
  searchParams: Promise<{ year?: string }>;
}

export default async function MonitoringPage({ searchParams }: Props) {
  const { year: yearParam } = await searchParams;
  // One request returns the year info and that year's PAPs.
  const requested = yearParam && /^\d{4}$/.test(yearParam) ? Number(yearParam) : undefined;
  const [overview, focal, profile, releasedYears] = await Promise.all([
    getPapsOverview(requested),
    getAllFocalAssignments(),
    getMyProfile(),
    getReleasedYears(),
  ]);
  const canRelease = profile?.portal_role === "RSSO" || profile?.portal_role === "SuperAdmin";
  const yearInfo = overview;
  const year = pickYear(yearParam, overview.year);
  const paps = overview.paps;
  const locked = canRelease ? !!(await getRatingSettings(year))?.locked : false;

  return (
    <div>
      <PageHeader
        title={`${year} PAP Monitoring`}
        actions={
          <div className="flex flex-wrap items-center justify-end gap-2">
            {canRelease && (
              <>
                <ReleaseSwitch year={year} released={releasedYears.includes(year)} />
                <LockSwitch year={year} locked={locked} />
                <span className="mx-1 hidden h-5 w-px bg-border sm:block" aria-hidden />
              </>
            )}
            <YearSelect
              years={[...yearInfo.years, yearInfo.current_year]}
              value={year}
              basePath="/monitoring"
            />
          </div>
        }
      />

      <PapListClient
        paps={paps}
        year={year}
        focal={focal}
        userOffice={profile?.portal_role === "PSO" ? profile.office : null}
      />
    </div>
  );
}
