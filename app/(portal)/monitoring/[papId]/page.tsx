import { notFound } from "next/navigation";
import PageHeader from "@/components/page-header";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import {
  getMyProfile,
  getPap,
  getActivities,
  getPaps,
  getSubmissions,
  getPapFocalAssignments,
} from "@/lib/monitoring-actions";
import { getStaffOptions } from "../../pap-config/actions";
import { getReleasedYears } from "@/lib/rating-release";
import { getRatingSettings } from "@/lib/rating-settings-actions";
import { getPapWorkload } from "@/lib/workload-actions";
import { getPapFaScores } from "@/lib/fa-actions";
import PapDetailClient from "./pap-detail-client";

export const dynamic = "force-dynamic";

interface Props {
  params: Promise<{ papId: string }>;
}

export default async function PapDetailPage({ params }: Props) {
  const { papId } = await params;

  const [pap, profile, initialActivities, allPaps, initialSubmissions, focal, staff, releasedYears, workload, faScores] = await Promise.all([
    getPap(papId),
    getMyProfile(),
    getActivities(papId),
    getPaps(),
    getSubmissions(papId),
    getPapFocalAssignments(papId),
    getStaffOptions(),
    getReleasedYears(),
    getPapWorkload(papId),
    getPapFaScores(papId),
  ]);

  if (!pap) notFound();
  const ratingSettings = await getRatingSettings(pap.year);

  // Only offer PAPs from the same year when switching between PAPs.
  const sameYearPaps = allPaps.filter((p) => p.year === pap.year);

  return (
    <div>
      {/* Breadcrumb */}
      <nav aria-label="Breadcrumb" className="mb-2 flex items-center gap-1 text-xs text-ink-400">
        <Link href={`/monitoring?year=${pap.year}`} className="hover:text-accent transition-colors">
          {pap.year} PAP Monitoring
        </Link>
        <ChevronRight size={12} className="text-ink-400/60" aria-hidden />
        <span className="truncate text-ink-700">{pap.name}</span>
      </nav>

      <PageHeader title={pap.name} />

      <PapDetailClient
        pap={pap}
        allPaps={sameYearPaps}
        initialActivities={initialActivities}
        initialSubmissions={initialSubmissions}
        userRole={profile?.portal_role ?? null}
        userOffice={profile?.office ?? null}
        isHead={!!profile?.is_office_head}
        initialFocal={focal}
        staff={staff}
        ratingsReleased={releasedYears.includes(pap.year)}
        locked={!!ratingSettings?.locked}
        ratingSettings={ratingSettings?.settings ?? null}
        initialWorkload={workload}
        initialFaScores={faScores}
      />
    </div>
  );
}
