import PageHeader from "@/components/page-header";
import RetryButton from "@/components/retry-button";
import { getMe } from "@/lib/me";
import { getPeople, getPersonProfile, yearParam } from "@/lib/profile-server";
import DirectoryClient, { type DirectoryView } from "./directory-client";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Personnel Directory — SOCD Portal",
  description: "PSA Region XI personnel, their details and PAP assignments",
};

// Personnel Directory: office tabs, one search and set of filters, and two views of the
// same records: a List (dense table) and Profiles (list beside a person's profile, with
// their PAP assignments by year). Those allowed add, edit, import and export records.
// Who appears is decided by the API (GET /api/people): SuperAdmin and RSSO see everyone,
// PSO accounts their own province's staff. Portal accounts are managed in User Accounts.
export default async function DirectoryPage({
  searchParams,
}: {
  searchParams: Promise<{ person?: string; year?: string; view?: string; office?: string }>;
}) {
  const [{ person, year, view, office }, me, peopleRes] = await Promise.all([searchParams, getMe(), getPeople()]);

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
  // Profiles when asked for, or when a person is named (links from User Accounts); else the List.
  const initialView: DirectoryView = view === "profiles" || (view !== "list" && person) ? "profiles" : "list";
  const initialOffice = office && people.some((p) => p.office === office) ? office : "";
  // Open the person in the address, else the viewer, else the first in the list.
  const firstId =
    (person && people.some((p) => p.id === person) ? person : null) ??
    (me && people.some((p) => p.id === me.id) ? me.id : null) ??
    people[0]?.id ??
    null;
  const chosenYear = yearParam(year);
  // The List view needs no profile until someone is opened.
  const first = firstId && initialView === "profiles" ? await getPersonProfile(firstId, chosenYear) : null;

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
        initialView={initialView}
        initialOffice={initialOffice}
      />
    </div>
  );
}
