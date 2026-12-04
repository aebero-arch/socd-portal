import { requireAccess } from "@/lib/access";
import { getMe } from "@/lib/me";
import { getJson } from "@/lib/api/server";
import { getReleasedYears } from "@/lib/rating-release";
import PageHeader from "@/components/page-header";
import type { PortalRole, RatingsReport } from "@/lib/types";
import RatingsClient from "./ratings-client";
import ReleaseSwitch from "./release-switch";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "PAP Ratings — SOCD Portal",
  description: "Year-end ratings per province, per focal person and per project.",
};

interface Props {
  searchParams: Promise<{ year?: string }>;
}

/** PSO accounts only see released years: the requested one if released, else the latest. */
async function yearForPso(requested: number | null): Promise<number | null> {
  const released = await getReleasedYears();
  return requested && released.includes(requested) ? requested : released[0] ?? null;
}

export default async function RatingsPage({ searchParams }: Props) {
  const { year } = await searchParams;
  const yearNum = year && /^\d{4}$/.test(year) ? Number(year) : null;

  // The layout has already loaded the signed-in user, so this adds no request.
  const me = await getMe();
  const userRole: PortalRole | null = me?.portal_role ?? null;
  const userOffice: string | null = me?.office ?? null;
  const isPSO = userRole === "PSO";

  // Start loading the ratings straight away, while the access check runs.
  const ratingsP = (isPSO ? yearForPso(yearNum) : Promise.resolve(yearNum)).then((y) =>
    getJson<RatingsReport>(`/api/ratings${y ? `?year=${y}` : ""}`)
  );
  await requireAccess("/ratings");

  const ratingsRes = await ratingsP;
  const report: RatingsReport | null = ratingsRes.data;

  return (
    <div>
      <PageHeader
        title={`${report ? `${report.year} ` : ""}PAP Ratings`}
        actions={report && !isPSO ? <ReleaseSwitch year={report.year} released={report.released} /> : undefined}
      />

      {report ? (
        <RatingsClient report={report} userRole={userRole} userOffice={userOffice} />
      ) : (
        <div className="border border-border rounded-xl bg-surface p-10 text-center text-sm text-ink-400">
          {ratingsRes.status === 403
            ? "These ratings haven't been released yet."
            : "Ratings could not be loaded. Please refresh the page or try again later."}
        </div>
      )}
    </div>
  );
}
