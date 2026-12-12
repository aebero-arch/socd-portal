import PageHeader from "@/components/page-header";
import AssignedProjects from "@/components/profile/assigned-projects";
import ProfileHeader from "@/components/profile/profile-header";
import ProfileInformation from "@/components/profile/profile-information";
import RetryButton from "@/components/retry-button";
import YearSelect from "@/components/year-select";
import { getProfile, yearParam } from "@/lib/profile-server";

// My profile: the signed-in account's own record and the PAPs it is focal person or
// alternate for. Every signed-in account can open it; it only ever shows the session's own
// account (the API takes no person id) and grants nothing beyond what the account already has.
// Uses the same components as Personnel Profiles.
export default async function ProfilePage({
  searchParams,
}: {
  searchParams: Promise<{ year?: string }>;
}) {
  const { year } = await searchParams;
  const res = await getProfile(yearParam(year));

  if (!res.data) {
    return (
      <div className="max-w-5xl">
        <PageHeader title="My profile" />
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <p className="text-red-700">Your profile could not be loaded.</p>
          <RetryButton />
        </div>
      </div>
    );
  }

  const profile = res.data;
  return (
    <div className="max-w-5xl">
      <PageHeader title="My profile" />
      <ProfileHeader account={profile.account} />
      <section className="py-6 border-b border-border">
        <h2 className="font-display font-semibold text-base mb-4">Profile information</h2>
        <ProfileInformation account={profile.account} self />
      </section>
      <div className="pt-6">
        <AssignedProjects
          profile={profile}
          self
          yearControl={<YearSelect years={profile.years} value={profile.year} basePath="/profile" />}
        />
      </div>
    </div>
  );
}
