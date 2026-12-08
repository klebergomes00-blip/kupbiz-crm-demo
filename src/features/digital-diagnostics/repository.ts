import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { DiagnosticError, diagnosticDatabaseError } from "./errors";
import {
  idSchema,
  listSchema,
  mutationSchema,
  mutationReplySchema,
  scoreCodes,
  adCodes,
  versionSchema,
  type CreateInput,
  type PatchInput,
  type ArchiveInput,
  type ListInput,
  type ParsedMutation,
} from "./schemas";
import type {
  Diagnostic,
  Catalogue,
  Criterion,
  Channel,
  Observation,
  AdObservation,
  Finding,
  FindingBasis,
} from "./types";

export const diagnosticColumns =
  "id,organization_id,company_id,rubric_version,previous_diagnostic_id,title,reference_at,company_snapshot,status,commercial_summary,score_snapshot,created_by,updated_by,created_at,updated_at,finalized_at,finalized_by,archived_at,archived_by,archive_reason,row_version";
const criterionColumns =
  "rubric_version,code,kind,category,question,score_0,score_1,score_2,not_evaluated_when,not_applicable_when,evidence_guidance,weight,allows_na,position";
type Response = {
  data: unknown;
  error: { code?: string; status?: number } | null;
  count?: number | null;
  status?: number;
};
export type DiagnosticIdentity = {
  organizationId: string;
  userId: string;
  role: string;
};

// Somente o contexto SSR fornece identidade/tenant. Nunca criar com dados do navegador.
export function diagnosticRepository(
  db: SupabaseClient,
  identity: DiagnosticIdentity,
) {
  const { organizationId: org, userId, role } = identity;
  function authorize() {
    if (
      !idSchema.safeParse(org).success ||
      !idSchema.safeParse(userId).success ||
      !["administrador", "gestor", "comercial"].includes(role)
    )
      throw new DiagnosticError(
        "FORBIDDEN",
        "Você não tem acesso ao Diagnóstico Digital.",
      );
  }
  async function read<T>(
    operation: string,
    request: () => PromiseLike<Response>,
  ) {
    authorize();
    try {
      const response = await request();
      if (response.error)
        diagnosticDatabaseError(
          {
            ...response.error,
            status: response.status ?? response.error.status,
          },
          operation,
        );
      return { data: response.data as T, count: response.count ?? 0 };
    } catch (error) {
      if (error instanceof DiagnosticError) throw error;
      diagnosticDatabaseError({}, operation);
    }
  }
  async function company(companyId: string, creating = false) {
    authorize();
    idSchema.parse(companyId);
    const { data } = await read<{
      id: string;
      archived_at: string | null;
    } | null>("company", () =>
      db
        .from("companies")
        .select("id,archived_at")
        .eq("organization_id", org)
        .eq("id", companyId)
        .maybeSingle(),
    );
    if (!data)
      throw new DiagnosticError(
        "NOT_FOUND",
        "Empresa indisponível nesta organização.",
      );
    if (creating && data.archived_at)
      throw new DiagnosticError(
        "COMPANY_ARCHIVED",
        "Não é possível criar diagnósticos para uma empresa arquivada.",
      );
    return data;
  }
  async function header(companyId: string, id: string) {
    authorize();
    idSchema.parse(companyId);
    idSchema.parse(id);
    const { data } = await read<Diagnostic | null>("diagnostic", () =>
      db
        .from("digital_diagnostics")
        .select(diagnosticColumns)
        .eq("organization_id", org)
        .eq("company_id", companyId)
        .eq("id", id)
        .maybeSingle(),
    );
    if (!data)
      throw new DiagnosticError(
        "NOT_FOUND",
        "Diagnóstico indisponível nesta empresa e organização.",
      );
    return data;
  }
  async function catalogue(version: "1.0" = "1.0"): Promise<Catalogue> {
    authorize();
    if (version !== "1.0")
      throw new DiagnosticError(
        "UNAVAILABLE",
        "Esta versão do catálogo ainda não é suportada.",
      );
    const [{ data: rubric }, { data: criteria }] = await Promise.all([
      read<Omit<Catalogue, "criteria"> | null>("catalogue", () =>
        db
          .from("digital_rubric_versions")
          .select("version,title,rules,published,created_at")
          .eq("version", version)
          .eq("published", true)
          .maybeSingle(),
      ),
      read<Criterion[]>("criteria", () =>
        db
          .from("digital_rubric_criteria")
          .select(criterionColumns)
          .eq("rubric_version", version)
          .order("position", { ascending: true }),
      ),
    ]);
    if (
      !rubric ||
      !criteria ||
      criteria.length !== 22 ||
      scoreCodes.some(
        (code) => !criteria.some((c) => c.code === code && c.kind === "score"),
      ) ||
      adCodes.some(
        (code) =>
          !criteria.some((c) => c.code === code && c.kind === "advertising"),
      )
    )
      throw new DiagnosticError(
        "UNAVAILABLE",
        "O catálogo de avaliação está incompleto ou indisponível.",
      );
    return { ...rubric, criteria };
  }
  async function list(companyId: string, input: ListInput = {}) {
    authorize();
    const filters = listSchema.parse(input);
    await company(companyId);
    const { data, count } = await read<Diagnostic[]>("list", () => {
      let query = db
        .from("digital_diagnostics")
        .select(diagnosticColumns, { count: "exact" })
        .eq("organization_id", org)
        .eq("company_id", companyId);
      if (filters.q)
        query = query.ilike(
          "title",
          `%${filters.q.replace(/[\\%_]/g, "\\$&")}%`,
        );
      if (filters.status !== "all") query = query.eq("status", filters.status);
      if (filters.archived === "active") query = query.is("archived_at", null);
      if (filters.archived === "archived")
        query = query.not("archived_at", "is", null);
      return query
        .order("reference_at", { ascending: false })
        .order("id", { ascending: true })
        .range(
          (filters.page - 1) * filters.size,
          filters.page * filters.size - 1,
        );
    });
    return {
      diagnostics: data ?? [],
      count,
      page: filters.page,
      size: filters.size,
    };
  }
  async function detail(companyId: string, id: string) {
    const diagnostic = await header(companyId, id);
    if (diagnostic.rubric_version !== "1.0")
      throw new DiagnosticError(
        "UNAVAILABLE",
        "Esta versão do diagnóstico ainda não é suportada.",
      );
    const children = <T>(table: string, columns: string, order: string) =>
      read<T[]>("detail", () =>
        db
          .from(table)
          .select(columns)
          .eq("organization_id", org)
          .eq("diagnostic_id", diagnostic.id)
          .order(order, { ascending: true }),
      );
    const [catalog, channels, observations, ads, findings, basis] =
      await Promise.all([
        catalogue(diagnostic.rubric_version),
        children<Channel>(
          "digital_diagnostic_channels",
          "channel,presence,evidence,source_url,observed_at",
          "channel",
        ),
        children<Observation>(
          "digital_diagnostic_observations",
          "criterion_code,rubric_version,evaluation,score,observed_value,evidence,justification,source_url,observed_at",
          "criterion_code",
        ),
        children<AdObservation>(
          "digital_diagnostic_ads",
          "platform,rubric_version,observation_status,advertiser_query,region,filters,period_start,period_end,evidence,limitation,source_url,observed_at",
          "platform",
        ),
        children<Finding>(
          "digital_diagnostic_findings",
          "id,problem,recommendation,basis_note,expected_benefit,service_kind,commercial_priority,priority_reason,effort,interest,confirmed_deadline,qualification_source,interlocutor_note,budget_status,budget_amount,estimated_value,currency,proposed_title,proposed_owner_id,next_action,next_action_at,pipeline_status,created_by,created_at",
          "id",
        ),
        children<FindingBasis>(
          "digital_finding_basis",
          "finding_id,criterion_code",
          "finding_id",
        ),
      ]);
    // Leituras REST separadas não compartilham snapshot: recusar composição concorrente.
    const current = await header(companyId, id);
    if (current.row_version !== diagnostic.row_version)
      throw new DiagnosticError(
        "CONFLICT",
        "O diagnóstico mudou durante a consulta. Recarregue para ver uma versão consistente.",
      );
    return {
      diagnostic,
      catalogue: catalog,
      channels: channels.data ?? [],
      observations: observations.data ?? [],
      ads: ads.data ?? [],
      findings: findings.data ?? [],
      basis: basis.data ?? [],
    };
  }
  async function previous(companyId: string, id: string) {
    const diagnostic = await header(companyId, id);
    return diagnostic.previous_diagnostic_id
      ? header(companyId, diagnostic.previous_diagnostic_id)
      : null;
  }
  async function mutate(raw: ParsedMutation) {
    authorize();
    const input = mutationSchema.parse(raw);
    let expectedStatus: "draft" | "finalized" =
      input.action === "finalize" ? "finalized" : "draft";
    await company(input.company_id, input.action === "create");
    if (input.action === "create") {
      if (input.payload.previous_diagnostic_id) {
        const prior = await header(
          input.company_id,
          input.payload.previous_diagnostic_id,
        );
        if (prior.status !== "finalized")
          throw new DiagnosticError(
            "VALIDATION",
            "Vincule uma análise anterior finalizada desta empresa.",
          );
      }
    } else {
      if (
        input.action === "archive" &&
        !["administrador", "gestor"].includes(role)
      )
        throw new DiagnosticError(
          "FORBIDDEN",
          "Somente Administrador e Gestor podem arquivar diagnósticos.",
        );
      const diagnostic = await header(input.company_id, input.id);
      if (input.action === "archive") expectedStatus = diagnostic.status;
      if (role === "comercial" && diagnostic.created_by !== userId)
        throw new DiagnosticError(
          "FORBIDDEN",
          "Você só pode editar ou finalizar os próprios rascunhos.",
        );
      if (diagnostic.archived_at)
        throw new DiagnosticError(
          "ARCHIVED",
          "Este diagnóstico está arquivado e não pode ser alterado.",
        );
      if (input.action !== "archive" && diagnostic.status === "finalized")
        throw new DiagnosticError(
          "FINALIZED",
          "Este diagnóstico foi finalizado e seu conteúdo é imutável.",
        );
      versionSchema.parse(diagnostic.row_version);
      if (diagnostic.row_version !== input.row_version)
        throw new DiagnosticError(
          "CONFLICT",
          "O diagnóstico foi atualizado. Recarregue antes de tentar novamente.",
        );
    }
    const { data } = await read<unknown>("mutate", () =>
      db.rpc("mutate_digital_diagnostic", {
        p_org: org,
        p_id: input.action === "create" ? null : input.id,
        p_expected_version:
          input.action === "create" ? null : input.row_version,
        p_action: input.action,
        p_payload:
          input.action === "create"
            ? { ...input.payload, company_id: input.company_id }
            : input.payload,
      }),
    );
    const parsed = mutationReplySchema.safeParse(data);
    if (
      !parsed.success ||
      (input.action !== "create" && parsed.data.id !== input.id) ||
      parsed.data.row_version !==
        (input.action === "create" ? 1 : input.row_version + 1) ||
      parsed.data.status !== expectedStatus ||
      (input.action === "finalize" && !parsed.data.score) ||
      (input.action === "archive" && parsed.data.archived !== true)
    )
      throw new DiagnosticError(
        "UNEXPECTED",
        "Não foi possível confirmar o resultado. Recarregue o diagnóstico antes de tentar novamente.",
      );
    // Nenhuma repetição automática: inclusive erros de conexão podem suceder um COMMIT.
    return parsed.data;
  }
  return {
    list,
    detail,
    catalogue,
    previous,
    history: (companyId: string, page = 1) =>
      list(companyId, { archived: "all", status: "all", page }),
    create: (companyId: string, payload: CreateInput) =>
      mutate(
        mutationSchema.parse({
          action: "create",
          company_id: companyId,
          payload,
        }),
      ),
    save: (
      companyId: string,
      id: string,
      rowVersion: number,
      payload: PatchInput,
    ) =>
      mutate(
        mutationSchema.parse({
          action: "save",
          company_id: companyId,
          id,
          row_version: rowVersion,
          payload,
        }),
      ),
    finalize: (
      companyId: string,
      id: string,
      rowVersion: number,
      payload: PatchInput = {},
    ) =>
      mutate(
        mutationSchema.parse({
          action: "finalize",
          company_id: companyId,
          id,
          row_version: rowVersion,
          payload,
        }),
      ),
    archive: (
      companyId: string,
      id: string,
      rowVersion: number,
      payload: ArchiveInput,
    ) =>
      mutate(
        mutationSchema.parse({
          action: "archive",
          company_id: companyId,
          id,
          row_version: rowVersion,
          payload,
        }),
      ),
  };
}
export type DiagnosticRepository = ReturnType<typeof diagnosticRepository>;
