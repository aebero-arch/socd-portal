import PageHeader from "@/components/page-header";
import RetryButton from "@/components/retry-button";
import { requireAccess } from "@/lib/access";
import { getJson } from "@/lib/api/server";
import { getMe } from "@/lib/me";
import AccountsClient, { type AccountsData } from "./accounts-client";

export const dynamic = "force-dynamic";
export const metadata = { title: "User Accounts — SOCD Portal" };

// User Accounts (SuperAdmin and RSSO; heads of PSO offices provision their own office's
// PSO accounts, and the API shows them only their office): the portal accounts of personnel records.
// Personnel details are kept in the Personnel Directory; this page provisions accounts
// for existing records and manages role, office, sign-in and activation.
export default async function AccountsPage({ searchParams }: { searchParams: Promise<{ person?: string }> }) {
  await requireAccess("/accounts");
  const [{ person }, me, res] = await Promise.all([searchParams, getMe(), getJson<AccountsData>("/api/accounts")]);

  return (
    <div>
      <PageHeader title="User Accounts" />
      {res.data ? (
        <AccountsClient
          data={res.data}
          viewerId={me?.id ?? null}
          viewerIsSuperAdmin={me?.portal_role === "SuperAdmin"}
          headOffice={
            me && me.portal_role !== "SuperAdmin" && me.portal_role !== "RSSO" && me.is_office_head ? me.office : null
          }
          openPerson={person ?? null}
        />
      ) : (
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <p className="text-red-700">The accounts could not be loaded.</p>
          <RetryButton />
        </div>
      )}
    </div>
  );
}
