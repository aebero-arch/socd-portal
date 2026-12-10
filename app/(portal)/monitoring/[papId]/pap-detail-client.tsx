"use client";

import { useState } from "react";
import { Globe, UserRound, UserCog } from "lucide-react";
import type { FocalAssignment, Pap, PapActivity, PapFaScores, PapSubmission, PapWorkload, PortalRole, RatingSettings, StaffOption } from "@/lib/types";
import { getPapFaScores } from "@/lib/fa-actions";
import { DOMAIN_PARENT, REGIONAL_FOCAL, papCoverage, provinceOf } from "@/lib/types";
import FocalPersonsModal from "../../pap-config/focal-persons-modal";
import AllProvincesTab from "./all-provinces-tab";
import ProvinceTab from "./province-tab";

const ALL_TAB = "__all__";

interface Props {
  pap: Pap;
  allPaps: Pap[];
  initialActivities: PapActivity[];
  initialSubmissions: PapSubmission[];
  userRole: PortalRole | null;
  userOffice: string | null;   // e.g. "Davao del Sur" for PSO, null/RSSO for RSSO
  /** Head of a PSO office: sees ratings before release and sets focal persons. */
  isHead?: boolean;
  initialFocal: FocalAssignment[];
  staff: StaffOption[];
  /** Whether RSSO has released this PAP year's ratings to PSO accounts. */
  ratingsReleased: boolean;
  /** The PAP's year is locked: submissions can't be edited. */
  locked: boolean;
  /** The year's rating settings (permissions grid); null if they couldn't be loaded. */
  ratingSettings: RatingSettings | null;
  /** Workload settings and every province's figures; null if they couldn't be loaded. */
  initialWorkload: PapWorkload | null;
  /** Field Awards points; null when not shown (PSO before release) or not loaded. */
  initialFaScores: PapFaScores | null;
}

export default function PapDetailClient({
  pap,
  allPaps,
  initialActivities,
  initialSubmissions,
  userRole,
  userOffice,
  isHead = false,
  initialFocal,
  staff,
  ratingsReleased,
  locked,
  ratingSettings,
  initialWorkload,
  initialFaScores,
}: Props) {
  const isRSSO         = userRole === "RSSO" || userRole === "SuperAdmin";
  const isPSO          = userRole === "PSO";
  // RSSO always sees ratings; PSO only once RSSO releases the year.
  const showRatings    = isRSSO || (isPSO && (ratingsReleased || isHead));

  // Provinces and domains this PAP covers (e.g. Davao City under Davao del Sur).
  const coverage = papCoverage(pap);
  // PSO accounts see their province and its domains, where the PAP covers them.
  const myTabs = isPSO && userOffice ? coverage.filter((o) => provinceOf(o) === userOffice) : [];

  // PSO starts on their own province tab; RSSO starts on "All Provinces"
  const defaultTab = isPSO ? (myTabs[0] ?? "") : ALL_TAB;
  const [activeTab, setActiveTab] = useState<string>(defaultTab);

  // Shared state — lifted so both AllProvincesTab and ProvinceTab stay in sync
  const [activities,   setActivities]   = useState<PapActivity[]>(initialActivities);
  const [submissions,  setSubmissions]  = useState<PapSubmission[]>(initialSubmissions);
  const [focal,        setFocal]        = useState<FocalAssignment[]>(initialFocal);
  const [workload,     setWorkload]     = useState<PapWorkload | null>(initialWorkload);
  const [faScores,     setFaScores]     = useState<PapFaScores | null>(initialFaScores);
  // Points depend on submissions, scores and workload: reload them after any save.
  const refreshFaScores = async () => setFaScores(await getPapFaScores(pap.id));
  // Which focal persons dialog is open: a province's (from its tab) or the regional pair.
  const [editingFocal, setEditingFocal] = useState<null | "province" | "regional">(null);
  const regional = focal.find((f) => f.office === REGIONAL_FOCAL);

  // Build tab list
  const tabs: { id: string; label: string }[] = [];
  if (isRSSO) {
    tabs.push({ id: ALL_TAB, label: "All Provinces" });
  }
  const domainLabel = (o: string) => (DOMAIN_PARENT[o] ? `${o} (${DOMAIN_PARENT[o]})` : o);
  if (isPSO) {
    myTabs.forEach((office) => tabs.push({ id: office, label: domainLabel(office) }));
  } else if (isRSSO) {
    coverage.forEach((office) => tabs.push({ id: office, label: domainLabel(office) }));
  }
  const notCovered = isPSO && myTabs.length === 0;

  const onProvince = activeTab !== ALL_TAB && activeTab !== "";
  // Each tab has its own focal persons. A domain's (Davao City) are chosen from its
  // province's staff, and that province's accounts can set them.
  const focalOffice = activeTab;
  const isDomain = onProvince && provinceOf(activeTab) !== activeTab;
  const current = focal.find((f) => f.office === focalOffice);
  // RSSO, or any PSO account of that province (changes are in the history).
  const canSetFocal = onProvince && (isRSSO || (isPSO && userOffice === provinceOf(activeTab)));

  return (
    <div className="flex flex-col gap-4">
      {/* Regional focal person and alternate (RSSO staff); only RSSO/SuperAdmin set them */}
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-lg border border-border bg-surface px-4 py-2.5 text-xs">
        <span className="flex items-center gap-1.5 text-ink-400 font-mono text-[10px] uppercase tracking-wider">
          <UserRound size={12} /> Regional
        </span>
        <span>
          <span className="text-ink-400">Focal person: </span>
          {regional?.focal_name ? (
            <strong className="font-medium text-ink">{regional.focal_name}</strong>
          ) : (
            <span className="text-amber-700">not set</span>
          )}
        </span>
        <span>
          <span className="text-ink-400">Alternate: </span>
          {regional?.alternate_name ? (
            <strong className="font-medium text-ink">{regional.alternate_name}</strong>
          ) : (
            <span className="text-ink-400">—</span>
          )}
        </span>
        {isRSSO && (
          <button
            type="button"
            onClick={() => setEditingFocal("regional")}
            className="ml-auto inline-flex items-center gap-1.5 px-3 py-1.5 border border-border rounded-md text-xs font-mono text-ink hover:border-accent/50 hover:text-accent transition-colors cursor-pointer"
          >
            <UserCog size={13} /> {regional?.focal_id || regional?.alternate_id ? "Change" : "Set"} regional
          </button>
        )}
      </div>

      {/* Province tab bar */}
      <div className="flex items-center gap-0.5 border-b border-border overflow-x-auto pb-0">
        {tabs.map((tab) => {
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`
                flex items-center gap-1.5 px-4 py-2.5 text-xs font-mono whitespace-nowrap border-b-2 -mb-px transition-colors
                ${isActive
                  ? "border-accent text-accent"
                  : "border-transparent text-ink-400 hover:text-ink hover:border-ink/20"}
              `}
            >
              {tab.id === ALL_TAB && <Globe size={12} />}
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Focal persons of the province shown */}
      {onProvince && (
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-lg border border-border bg-surface px-4 py-2.5 text-xs">
          <span className="flex items-center gap-1.5 text-ink-400 font-mono text-[10px] uppercase tracking-wider">
            <UserRound size={12} /> {focalOffice}
            {isDomain && <span className="normal-case tracking-normal">· {provinceOf(activeTab)} staff</span>}
          </span>
          <span>
            <span className="text-ink-400">Focal person: </span>
            {current?.focal_name ? (
              <strong className="font-medium text-ink">{current.focal_name}</strong>
            ) : (
              <span className="text-amber-700">not set</span>
            )}
          </span>
          <span>
            <span className="text-ink-400">Alternate: </span>
            {current?.alternate_name ? (
              <strong className="font-medium text-ink">{current.alternate_name}</strong>
            ) : (
              <span className="text-ink-400">—</span>
            )}
          </span>
          {canSetFocal && (
            <button
              type="button"
              onClick={() => setEditingFocal("province")}
              className="ml-auto inline-flex items-center gap-1.5 px-3 py-1.5 border border-border rounded-md text-xs font-mono text-ink hover:border-accent/50 hover:text-accent transition-colors cursor-pointer"
            >
              <UserCog size={13} /> {current?.focal_id || current?.alternate_id ? "Change" : "Set"} focal persons
            </button>
          )}
        </div>
      )}

      {/* Tab content */}
      {notCovered ? (
        <div className="rounded-lg border border-border bg-surface px-4 py-6 text-sm text-ink-400 text-center">
          {pap.name} doesn&apos;t run in {userOffice}, so it has nothing to submit or rate there.
        </div>
      ) : activeTab === ALL_TAB && isRSSO ? (
        <AllProvincesTab
          activities={activities}
          submissions={submissions}
          focal={focal}
          offices={coverage}
          onSelectProvince={(office) => setActiveTab(office)}
        />
      ) : (
        <ProvinceTab
          pap={pap}
          office={activeTab}
          activities={activities}
          submissions={submissions}
          userRole={userRole}
          showRatings={showRatings}
          locked={locked}
          ratingSettings={ratingSettings}
          userOffice={userOffice}
          isHead={isHead}
          workload={workload}
          onWorkloadChange={(w) => {
            setWorkload(w);
            void refreshFaScores();
          }}
          faScores={faScores}
          onScoresStale={refreshFaScores}
          onActivitiesChange={setActivities}
          onSubmissionsChange={setSubmissions}
        />
      )}

      {editingFocal && (editingFocal === "regional" || onProvince) && (() => {
        // The dialog shows one row: the regional pair, or the province on screen.
        const office = editingFocal === "regional" ? REGIONAL_FOCAL : activeTab;
        return (
          <FocalPersonsModal
            papId={pap.id}
            papName={pap.name}
            assignments={focal}
            staff={staff}
            offices={[office]}
            onClose={() => setEditingFocal(null)}
            onSaved={(updated) => {
              // updated holds the shown row's new value plus the untouched others.
              setFocal((prev) => [
                ...prev.filter((f) => f.office !== office),
                ...updated.filter((f) => f.office === office),
              ]);
            }}
          />
        );
      })()}
    </div>
  );
}
