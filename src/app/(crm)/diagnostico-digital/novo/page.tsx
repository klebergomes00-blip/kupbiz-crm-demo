import { notFound } from "next/navigation";
import { diagnosticContext } from "@/features/digital-diagnostics/queries";
import { DiagnosticError } from "@/features/digital-diagnostics/errors";
import { idSchema } from "@/features/digital-diagnostics/schemas";
import {
  DiagnosticHeading,
  DiagnosticUnavailable,
} from "@/features/digital-diagnostics/components";
import { DiagnosticEditor } from "@/features/digital-diagnostics/editor";
import { leadRepository } from "@/features/leads/repository";
import { assigneeLabel, defaultAssignee } from "@/features/leads/assignees";

export const metadata = { title: "Novo diagnóstico | K. Up Biz CRM" };
export default async function NewDiagnostic({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const context = await diagnosticContext();
  const query = await searchParams;
  if (
    typeof query.empresa !== "string" ||
    !idSchema.safeParse(query.empresa).success
  )
    notFound();
  const companyId = query.empresa;
  const leads = leadRepository(context.supabase, context.organizationId);
  let company, catalogue, history, owners;
  try {
    [company, catalogue, history, owners] = await Promise.all([
      leads.company(companyId),
      context.repo.catalogue(),
      context.repo.list(companyId, {
        status: "finalized",
        archived: "all",
        size: 50,
      }),
      leads.assignees(),
    ]);
  } catch (error) {
    if (error instanceof DiagnosticError && error.code === "NOT_FOUND")
      notFound();
    return (
      <div className="dd-page">
        <DiagnosticHeading
          title="Novo diagnóstico"
          back={`/diagnostico-digital?empresa=${companyId}`}
        />
        <DiagnosticUnavailable
          message={error instanceof DiagnosticError ? error.message : undefined}
          href={`/diagnostico-digital/novo?empresa=${companyId}`}
        />
      </div>
    );
  }
  if (!company) notFound();
  if (company.archived_at)
    return (
      <div className="dd-page">
        <DiagnosticHeading
          title="Empresa arquivada"
          back={`/diagnostico-digital?empresa=${companyId}`}
        />
        <DiagnosticUnavailable
          message="Não é possível criar diagnósticos para uma empresa arquivada. O histórico permanece disponível."
          href={`/diagnostico-digital?empresa=${companyId}`}
        />
      </div>
    );
  const choices = owners
    .filter(
      (o) =>
        o.active && ["administrador", "gestor", "comercial"].includes(o.role),
    )
    .map((o) => ({ value: o.user_id, label: assigneeLabel(o) }));
  return (
    <div className="dd-page">
      <DiagnosticHeading
        title="Novo diagnóstico"
        description={company.name}
        back={`/diagnostico-digital?empresa=${companyId}`}
      />
      <DiagnosticEditor
        company={{ id: company.id, name: company.name }}
        catalogue={catalogue}
        reference={new Date().toISOString()}
        owners={choices}
        previous={history.diagnostics.map(({ id, title, status }) => ({
          id,
          title,
          status,
        }))}
        defaultOwner={defaultAssignee(owners, context.user.id) || null}
      />
    </div>
  );
}
