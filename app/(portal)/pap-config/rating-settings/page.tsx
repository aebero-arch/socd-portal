import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { requireAccess } from "@/lib/access";
import { getMe } from "@/lib/me";
import PageHeader from "@/components/page-header";
import YearSelect from "@/components/year-select";
import { pickYear } from "@/lib/types";
import { getEstWeights, getRatingRounds, getRatingSettings } from "@/lib/rating-settings-actions";
import RatingSettingsClient from "./rating-settings-client";
import RoundsSection from "./rounds-section";
import WorkloadSection from "./workload-section";
import EstWeightsSection from "./est-weights-section";
import { getWorkloadSettings } from "@/lib/workload-actions";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Rating Settings — SOCD Portal",
  description: "How Field Awards ratings are counted for a year: days, holidays, weights, scales and permissions.",
};

interface Props {
  searchParams: Promise<{ year?: string; tab?: string }>;
}

export default async function RatingSettingsPage({ searchParams }: Props) {
  const { year: yearParam, tab } = await searchParams;
  await requireAccess("/pap-config");

  const year = pickYear(yearParam, new Date().getFullYear());
  const [info, me, rounds, workload, estWeights] = await Promise.all([
    getRatingSettings(year),
    getMe(),
    getRatingRounds(year),
    getWorkloadSettings(year),
    getEstWeights(year),
  ]);
  const thisYear = new Date().getFullYear();

  return (
    <div>
      <nav className="mb-2 flex items-center gap-1 text-xs font-mono text-ink-400">
        <Link href={`/pap-config?year=${year}`} className="hover:text-accent">
          PAP Configuration
        </Link>
        <ChevronRight size={12} />
        <span className="text-ink">Rating Settings</span>
      </nav>
      <PageHeader
        title={`${year} Rating Settings`}
        actions={
          <YearSelect
            years={[thisYear - 1, thisYear, thisYear + 1]}
            value={year}
            basePath="/pap-config/rating-settings"
          />
        }
      />
      {info ? (
        <div className="pb-24">
          <RatingSettingsClient
            key={year}
            info={info}
            userRole={me?.portal_role ?? null}
            initialTab={tab}
            generalExtra={<WorkloadSection key={`workload-${year}`} year={year} info={workload} />}
            householdExtra={<RoundsSection key={`rounds-${year}`} year={year} info={rounds} />}
            establishmentExtra={<EstWeightsSection key={`est-${year}`} year={year} info={estWeights} />}
          />
        </div>
      ) : (
        <div className="border border-border rounded-xl bg-surface p-10 text-center text-sm text-ink-400">
          The settings couldn&apos;t be loaded. Please refresh the page or try again later.
        </div>
      )}
    </div>
  );
}
