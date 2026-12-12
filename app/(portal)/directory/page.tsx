import PageHeader from "@/components/page-header";
import RetryButton from "@/components/retry-button";
import { getMe } from "@/lib/me";
import { getPeople, getPersonProfile, yearParam } from "@/lib/profile-server";
import DirectoryClient from "./directory-client";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Personnel Directory — SOCD Portal",
  description: "PSA Region XI personnel, their details and PAP assignments",
};

// Personnel Directory: search personnel and see each person's details, account status and
// PAP assignments by year, and (for those allowed) add, edit, import and export records.
// Who appears is decided by the API (GET /api/people): SuperAdmin and RSSO see everyone,
// PSO accounts their own province's staff. Portal accounts are managed in User Accounts.
export default async function DirectoryPage({
  searchParams,
}: {
  searchParams: Promise<{ person?: string; year?: string }>;
}) {
  const [{ person, year }, me, peopleRes] = await Promise.all([searchParams, getMe(), getPeople()]);

  if (!peopleRes.data) {
    return (
      <div>
        <PageHeader title="Personnel Directory" />
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <p className="text-red-700">The personnel list could not be loaded.</p>
          <RetryButton />
        </div>
      </div>
    );
  }

  const people = peopleRes.data;
  // Open the person in the address, else the viewer, else the first in the list.
  const firstId =
    (person && people.some((p) => p.id === person) ? person : null) ??
    (me && people.some((p) => p.id === me.id) ? me.id : null) ??
    people[0]?.id ??
    null;
  const chosenYear = yearParam(year);
  const first = firstId ? await getPersonProfile(firstId, chosenYear) : null;

  return (
    <div>
      <PageHeader title="Personnel Directory" />
      <DirectoryClient
        people={people}
        viewer={{
          id: me?.id ?? null,
          role: me?.portal_role ?? null,
          office: me?.office ?? null,
          isHead: !!me?.is_office_head,
        }}
        initialId={firstId}
        initialYear={chosenYear}
        initialProfile={first?.data ?? null}
        initialStatus={first?.status ?? 0}
        openDetail={!!person}
      />
    </div>
  );
}
