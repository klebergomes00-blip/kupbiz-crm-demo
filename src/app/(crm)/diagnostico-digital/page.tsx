import { notFound } from "next/navigation";
import { diagnosticContext } from "@/features/digital-diagnostics/queries";
import { DiagnosticError } from "@/features/digital-diagnostics/errors";
import { idSchema, listSchema } from "@/features/digital-diagnostics/schemas";
import {
  CompanyPicker,
  DiagnosticHeading,
  DiagnosticList,
  DiagnosticUnavailable,
} from "@/features/digital-diagnostics/components";
import { leadRepository } from "@/features/leads/repository";
import { parseFilters } from "@/features/leads/schemas";

export const metadata = { title: "Diagnóstico Digital | K. Up Biz CRM" };
export default async function DiagnosticsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const context = await diagnosticContext();
  const query = await searchParams;
  const leads = leadRepository(context.supabase, context.organizationId);
  const selected = typeof query.empresa === "string" ? query.empresa : "";
  if (selected && !idSchema.safeParse(selected).success) notFound();
  if (!selected) {
    const { filters, invalid } = parseFilters({
      q: query.busca_empresa,
      page: query.pagina_empresa,
      archived: "all",
    });
    let result;
    try {
      result = await leads.list(filters);
    } catch {
      return (
        <div className="dd-page">
          <DiagnosticHeading />
          <DiagnosticUnavailable />
        </div>
      );
    }
    return (
      <div className="dd-page">
        <DiagnosticHeading />
        {invalid && (
          <p className="dd-notice" role="status">
            Os filtros inválidos foram restaurados.
          </p>
        )}
        <CompanyPicker
          companies={result.companies}
          q={filters.q}
          page={filters.page}
          count={result.count}
        />
      </div>
    );
  }
  const parsed = listSchema.safeParse({
    q: typeof query.q === "string" ? query.q : "",
    page: typeof query.page === "string" ? Number(query.page) : 1,
    status: query.status ?? "all",
    archived: query.archived ?? "all",
    size: 20,
  });
  const filters = parsed.success
    ? parsed.data
    : listSchema.parse({ archived: "all" });
  let company, result, authors;
  try {
    [company, result, authors] = await Promise.all([
      leads.company(selected),
      context.repo.list(selected, filters),
      leads.assignees(),
    ]);
  } catch (error) {
    if (error instanceof DiagnosticError && error.code === "NOT_FOUND")
      notFound();
    return (
      <div className="dd-page">
        <DiagnosticHeading />
        <DiagnosticUnavailable
          message={error instanceof DiagnosticError ? error.message : undefined}
          href={"/diagnostico-digital?empresa=" + selected}
        />
      </div>
    );
  }
  if (!company) notFound();
  return (
    <div className="dd-page">
      <DiagnosticHeading />
      {!parsed.success && (
        <p className="dd-notice" role="status">
          Os filtros inválidos foram restaurados.
        </p>
      )}
      <DiagnosticList
        company={company}
        rows={result.diagnostics}
        count={result.count}
        page={filters.page}
        q={filters.q}
        status={filters.status}
        archived={filters.archived}
        authors={authors}
      />
    </div>
  );
}
