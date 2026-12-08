import Link from "next/link";
import { notFound } from "next/navigation";
import { GlassPanel } from "@/components/ui/glass-surface";
import { GlassButton } from "@/components/ui/glass-button";
import { SectionHeader } from "@/components/ui/section-header";
import { diagnosticContext } from "@/features/digital-diagnostics/queries";
import { DiagnosticError } from "@/features/digital-diagnostics/errors";
import { idSchema } from "@/features/digital-diagnostics/schemas";
import {
  DiagnosticHeading,
  DiagnosticReadOnly,
  DiagnosticStatus,
  DiagnosticUnavailable,
  diagnosticDate,
} from "@/features/digital-diagnostics/components";
import { DiagnosticEditor } from "@/features/digital-diagnostics/editor";
import { ArchiveDiagnostic } from "@/features/digital-diagnostics/archive-button";
import { canEditDiagnostic } from "@/features/digital-diagnostics/view-model";
import { leadRepository } from "@/features/leads/repository";
import { assigneeLabel, defaultAssignee } from "@/features/leads/assignees";

export const metadata = { title: "Detalhes do diagnóstico | K. Up Biz CRM" };
export default async function DiagnosticPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const context = await diagnosticContext();
  const { id } = await params;
  const query = await searchParams;
  if (
    !idSchema.safeParse(id).success ||
    typeof query.empresa !== "string" ||
    !idSchema.safeParse(query.empresa).success
  )
    notFound();
  const companyId = query.empresa;
  const leads = leadRepository(context.supabase, context.organizationId);
  let detail, company, owners, history;
  try {
    [detail, company, owners, history] = await Promise.all([
      context.repo.detail(companyId, id),
      leads.company(companyId),
      leads.assignees(),
      context.repo.history(companyId),
    ]);
  } catch (error) {
    if (error instanceof DiagnosticError && error.code === "NOT_FOUND")
      notFound();
    return (
      <div className="dd-page">
        <DiagnosticHeading
          title="Detalhes do diagnóstico"
          back={`/diagnostico-digital?empresa=${companyId}`}
        />
        <DiagnosticUnavailable
          message={error instanceof DiagnosticError ? error.message : undefined}
          href={`/diagnostico-digital/${id}?empresa=${companyId}`}
        />
      </div>
    );
  }
  if (!company) notFound();
  const editable = canEditDiagnostic(
    context.role,
    context.user.id,
    detail.diagnostic,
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
        title={detail.diagnostic.title}
        description={company.name}
        back={`/diagnostico-digital?empresa=${companyId}`}
        actions={
          <>
            {!company.archived_at && (
              <GlassButton asChild variant="outline">
                <Link href={`/diagnostico-digital/novo?empresa=${companyId}`}>
                  Nova análise
                </Link>
              </GlassButton>
            )}
            {!detail.diagnostic.archived_at &&
              ["administrador", "gestor"].includes(context.role) && (
                <ArchiveDiagnostic
                  key={`archive-${id}-${detail.diagnostic.row_version}`}
                  companyId={companyId}
                  id={id}
                  version={detail.diagnostic.row_version}
                />
              )}
          </>
        }
      />
      <div className="dd-record-meta">
        <DiagnosticStatus diagnostic={detail.diagnostic} />
        <span>
          Catálogo {detail.diagnostic.rubric_version} · Revisão{" "}
          {detail.diagnostic.row_version}
        </span>
        <span>
          Referência: {diagnosticDate(detail.diagnostic.reference_at)} ·
          Brasília
        </span>
        <span>
          Autor:{" "}
          {owners.find((o) => o.user_id === detail.diagnostic.created_by)
            ? assigneeLabel(
                owners.find((o) => o.user_id === detail.diagnostic.created_by),
              )
            : "Usuário sem nome"}
        </span>
      </div>
      {detail.diagnostic.archived_at && (
        <p className="dd-notice">
          Arquivado em {diagnosticDate(detail.diagnostic.archived_at)}. Motivo:{" "}
          {detail.diagnostic.archive_reason}
        </p>
      )}
      {editable ? (
        <DiagnosticEditor
          key={`${id}:${detail.diagnostic.row_version}`}
          company={{ id: company.id, name: company.name }}
          catalogue={detail.catalogue}
          reference={detail.diagnostic.reference_at}
          detail={detail}
          owners={choices}
          previous={[]}
          defaultOwner={defaultAssignee(owners, context.user.id) || null}
        />
      ) : (
        <>
          <p className="dd-notice">
            Consulta somente de leitura.{" "}
            {detail.diagnostic.status === "finalized"
              ? "O conteúdo finalizado é imutável."
              : detail.diagnostic.archived_at
                ? "O diagnóstico está arquivado."
                : "Este rascunho pertence a outro colaborador."}
          </p>
          <DiagnosticReadOnly detail={detail} owners={owners} />
        </>
      )}
      <GlassPanel>
        <SectionHeader
          title="Histórico de análises da empresa"
          description="Análises independentes preservam o passado. A revisão identifica o estado atual do rascunho; não representa cópias recuperáveis de cada edição."
        />
        {detail.diagnostic.previous_diagnostic_id && (
          <p className="dd-notice">
            <Link
              href={`/diagnostico-digital/${detail.diagnostic.previous_diagnostic_id}?empresa=${companyId}`}
            >
              Abrir análise anterior vinculada
            </Link>
          </p>
        )}
        <ol className="dd-history">
          {history.diagnostics.map((row) => (
            <li key={row.id}>
              <span className="dd-history-dot" />
              <div>
                <Link
                  href={`/diagnostico-digital/${row.id}?empresa=${companyId}`}
                  aria-current={row.id === id ? "page" : undefined}
                >
                  {row.title}
                </Link>
                <small>
                  {diagnosticDate(row.reference_at)} · Catálogo{" "}
                  {row.rubric_version} · Revisão {row.row_version}
                </small>
              </div>
              <DiagnosticStatus diagnostic={row} />
            </li>
          ))}
        </ol>
        {history.count > 20 && (
          <p className="dd-muted">Exibindo as 20 análises mais recentes.</p>
        )}
        <Link
          className="dd-text-link"
          href={`/diagnostico-digital?empresa=${companyId}`}
        >
          Ver histórico completo e filtros
        </Link>
      </GlassPanel>
    </div>
  );
}
