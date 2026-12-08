import { GlassPanel } from "@/components/ui/glass-surface";
import {
  CompaniesTable,
  EmptyLeads,
  filterHref,
  LeadFilters,
  LeadsHeading,
  PageLinks,
  Unavailable,
} from "@/features/leads/components";
import { leadContext } from "@/features/leads/queries";
import { LeadError, parseFilters } from "@/features/leads/schemas";
export const metadata = { title: "Empresas e Leads | K. Up Biz CRM" };
export default async function LeadsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { repo } = await leadContext();
  const { filters, invalid } = parseFilters(await searchParams);
  let result, owners;
  try {
    [result, owners] = await Promise.all([
      repo.list(filters),
      repo.assignees(),
    ]);
  } catch (error) {
    return (
      <>
        <LeadsHeading />
        <Unavailable
          message={error instanceof LeadError ? error.message : undefined}
        />
      </>
    );
  }
  const filtered = !!(
    filters.q ||
    filters.status ||
    filters.priority ||
    filters.owner ||
    filters.state ||
    filters.city ||
    filters.industry ||
    filters.archived !== "active"
  );
  return (
    <div className="leads-page">
      <LeadsHeading />
      {invalid && (
        <p className="form-error" role="alert">
          Os filtros da URL eram inválidos e foram restaurados.
        </p>
      )}
      <GlassPanel variant="solid">
        <LeadFilters filters={filters} owners={owners} />
        {result.companies.length ? (
          <CompaniesTable rows={result.companies} owners={owners} />
        ) : (
          <EmptyLeads filtered={filtered || filters.page > 1} />
        )}
        <PageLinks
          page={filters.page}
          size={filters.size}
          count={result.count}
          href={(page) => filterHref(filters, page)}
        />
      </GlassPanel>
    </div>
  );
}
