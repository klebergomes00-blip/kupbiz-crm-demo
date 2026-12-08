import { z } from "zod";
import {
  mutationSchema,
  observationSchema,
  channelSchema,
  adSchema,
  findingSchema,
  diagnosticValidationMessage,
  type PatchInput,
  type DiagnosticMutation,
} from "./schemas";
import type { Catalogue, Category, DiagnosticDetail } from "./types";

export const categoryLabels: Record<Category, string> = {
  google: "Perfil da Empresa no Google",
  social: "Redes sociais",
  web: "Sites e landing pages",
  positioning: "Presença e posicionamento",
};
export const channelLabels = {
  google: "Perfil da Empresa no Google",
  social: "Rede social principal",
  web: "Site ou landing page",
};
export const statusLabels = {
  draft: "Rascunho",
  finalized: "Finalizado",
  archived: "Arquivado",
};
export type ObservationValue = z.output<typeof observationSchema>;
export type FindingValue = z.output<typeof findingSchema>;
export type Draft = {
  title: string;
  reference_at: string;
  commercial_summary: string;
  previous_diagnostic_id: string | null;
  channels: z.output<typeof channelSchema>[];
  observations: ObservationValue[];
  ads: z.output<typeof adSchema>[];
  findings: { key: string; value: FindingValue }[];
};
export type ReadinessIssue = {
  message: string;
  step: number;
  category?: Category | "ads";
  field?: string;
};
export const readinessGroups = [
  { id: "initial", label: "Informações iniciais" },
  ...Object.entries(categoryLabels).map(([id, label]) => ({ id, label })),
  { id: "ads", label: "Meta Ads e Google Ads" },
  { id: "opportunities", label: "Oportunidades comerciais" },
  { id: "summary", label: "Resumo e finalização" },
];
export function groupReadinessIssues(issues: ReadinessIssue[]) {
  return readinessGroups.map((group) => ({
    ...group,
    issues: issues.filter(
      (issue) =>
        (issue.category ??
          (issue.step === 2
            ? "opportunities"
            : issue.step === 3
              ? "summary"
              : "initial")) === group.id,
    ),
  }));
}
export function issueForField(
  message: string,
  field: string,
  draft: Draft,
  catalogue: Catalogue,
): ReadinessIssue {
  const clean = field.replace(/^payload\./, "");
  const [section, index] = clean.split(".");
  const category =
    section === "observations"
      ? catalogue.criteria.find(
          (c) => c.code === draft.observations[Number(index)]?.code,
        )?.category
      : section === "channels"
        ? draft.channels[Number(index)]?.channel
        : section === "ads"
          ? ("ads" as const)
          : undefined;
  const prefix =
    section === "observations"
      ? draft.observations[Number(index)]?.code
      : section === "channels"
        ? category && category !== "ads"
          ? channelLabels[category as keyof typeof channelLabels]
          : undefined
        : section === "ads"
          ? draft.ads[Number(index)]?.platform === "meta"
            ? "Meta Ads"
            : "Google Ads"
          : section === "findings" && index !== undefined
            ? `Recomendação ${Number(index) + 1}`
            : undefined;
  return {
    message: prefix ? `${prefix}: ${message}` : message,
    field: clean,
    step:
      section === "commercial_summary"
        ? 3
        : section === "findings"
          ? 2
          : ["observations", "channels", "ads"].includes(section)
            ? 1
            : 0,
    category,
  };
}
export function draftFromDetail(
  catalogue: Catalogue,
  reference: string,
  detail?: DiagnosticDetail,
): Draft {
  return {
    title: detail?.diagnostic.title ?? "Diagnóstico de presença digital",
    reference_at: detail?.diagnostic.reference_at ?? reference,
    commercial_summary: detail?.diagnostic.commercial_summary ?? "",
    previous_diagnostic_id: detail?.diagnostic.previous_diagnostic_id ?? null,
    channels: (["google", "social", "web"] as const).map((channel) =>
      channelSchema.parse(
        detail?.channels.find((c) => c.channel === channel) ?? {
          channel,
          presence: "unknown",
        },
      ),
    ),
    observations: catalogue.criteria
      .filter((c) => c.kind === "score")
      .map((c) => {
        const row = detail?.observations.find(
          (o) => o.criterion_code === c.code,
        );
        return observationSchema.parse({
          code: c.code,
          evaluation: row?.evaluation ?? "not_evaluated",
          score: row?.score ?? null,
          observed_value: row?.observed_value ?? "",
          evidence: row?.evidence ?? "",
          justification: row?.justification ?? "",
          source_url: row?.source_url ?? null,
          observed_at: row?.observed_at ?? null,
        });
      }),
    ads: (["meta", "google"] as const).map((platform) => {
      const row = detail?.ads.find((a) => a.platform === platform);
      return adSchema.parse({
        platform,
        status: row?.observation_status ?? "not_evaluated",
        advertiser_query: row?.advertiser_query ?? "",
        region: row?.region ?? "",
        filters: row?.filters ?? "",
        period_start: row?.period_start ?? null,
        period_end: row?.period_end ?? null,
        evidence: row?.evidence ?? "",
        limitation: row?.limitation ?? "",
        source_url: row?.source_url ?? null,
        observed_at: row?.observed_at ?? null,
      });
    }),
    findings: (detail?.findings ?? []).map((row) => ({
      key: row.id,
      value: findingSchema.parse({
        ...Object.fromEntries(
          Object.keys(findingSchema.shape).map((key) => [
            key,
            Reflect.get(row, key),
          ]),
        ),
        basis_codes: detail!.basis
          .filter((b) => b.finding_id === row.id)
          .map((b) => b.criterion_code),
      }),
    })),
  };
}
export function emptyFinding(
  key: string,
  owner: string | null = null,
): Draft["findings"][number] {
  return {
    key,
    value: {
      problem: "",
      recommendation: "",
      basis_note: "",
      expected_benefit: "",
      service_kind: "site",
      commercial_priority: "medium",
      priority_reason: "",
      effort: "unknown",
      interest: "unknown",
      confirmed_deadline: null,
      qualification_source: "",
      interlocutor_note: "",
      budget_status: "unknown",
      budget_amount: null,
      estimated_value: null,
      proposed_title: "",
      proposed_owner_id: owner,
      next_action: "",
      next_action_at: null,
      basis_codes: [],
    },
  };
}
export function draftPayload(draft: Draft, includeFindings = true): PatchInput {
  return {
    title: draft.title,
    reference_at: draft.reference_at,
    commercial_summary: draft.commercial_summary,
    channels: draft.channels,
    observations: draft.observations,
    ads: draft.ads,
    ...(includeFindings
      ? { findings: draft.findings.map((f) => f.value) }
      : {}),
  };
}
export function mutationForDraft(
  draft: Draft,
  companyId: string,
  target?: { id: string; version: number },
  action: "save" | "finalize" = "save",
  findingsChanged = false,
): DiagnosticMutation {
  const payload = draftPayload(draft, !target || findingsChanged);
  return target
    ? {
        action,
        company_id: companyId,
        id: target.id,
        row_version: target.version,
        payload,
      }
    : {
        action: "create",
        company_id: companyId,
        payload: {
          ...payload,
          rubric_version: "1.0",
          previous_diagnostic_id: draft.previous_diagnostic_id,
        },
      };
}
const dependentNA = [
  "GBP-02",
  "GBP-04",
  "SOC-02",
  "SOC-03",
  "SOC-04",
  "SOC-05",
  "WEB-02",
  "WEB-03",
  "WEB-04",
];
export function allowsNA(code: string, catalogue: Catalogue, draft: Draft) {
  const criterion = catalogue.criteria.find((c) => c.code === code);
  return (
    !!criterion?.allows_na &&
    !(
      dependentNA.includes(code) &&
      draft.channels.some(
        (c) => c.channel === criterion.category && c.presence === "present",
      )
    )
  );
}
export function applyConfirmedAbsence(
  draft: Draft,
  catalogue: Catalogue,
  channel: "google" | "social" | "web",
): Draft {
  const source = draft.channels.find((c) => c.channel === channel);
  if (
    !source ||
    source.presence !== "absent" ||
    !source.evidence.trim() ||
    !source.observed_at
  )
    throw new Error(
      "Registre a ausência confirmada, sua evidência e data antes de aplicar.",
    );
  return {
    ...draft,
    observations: draft.observations.map((o) => {
      if (
        catalogue.criteria.find((c) => c.code === o.code)?.category !== channel
      )
        return o;
      const initial = ["GBP-01", "SOC-01", "WEB-01"].includes(o.code);
      return {
        ...o,
        evaluation: initial ? "scored" : "not_applicable",
        score: initial ? 0 : null,
        evidence: source.evidence,
        source_url: source.source_url,
        observed_at: source.observed_at,
        justification: initial
          ? ""
          : `Canal ausente confirmado. ${source.evidence}`.slice(0, 2000),
      };
    }),
  };
}
export function validationIssues(
  draft: Draft,
  catalogue: Catalogue,
  companyId: string,
  finalize = false,
): ReadinessIssue[] {
  const parsed = mutationSchema.safeParse({
    action: "create",
    company_id: companyId,
    payload: {
      ...draftPayload(draft),
      rubric_version: "1.0",
      previous_diagnostic_id: draft.previous_diagnostic_id,
    },
  });
  const issues: ReadinessIssue[] = [];
  if (!parsed.success)
    for (const issue of parsed.error.issues) {
      const path =
        issue.path[0] === "payload" ? issue.path.slice(1) : issue.path;
      issues.push(
        issueForField(
          diagnosticValidationMessage(issue),
          path.join("."),
          draft,
          catalogue,
        ),
      );
    }
  for (const [index, finding] of draft.findings.entries())
    if (
      finding.value.basis_codes.some(
        (code) =>
          !draft.observations.some(
            (o) => o.code === code && o.evaluation === "scored",
          ),
      )
    )
      issues.push({
        message:
          "Use somente critérios avaliados (0, 1 ou 2) para fundamentar a recomendação.",
        step: 2,
        field: `findings.${index}.basis_codes`,
      });
  if (finalize) {
    if (!draft.commercial_summary.trim())
      issues.push({
        message: "Escreva o resumo comercial antes de finalizar.",
        step: 3,
        field: "commercial_summary",
      });
    for (const [index, channel] of draft.channels.entries())
      if (channel.presence === "unknown")
        issues.push({
          message: `Confirme a presença do canal: ${channelLabels[channel.channel]}.`,
          step: 1,
          category: channel.channel,
          field: `channels.${index}.presence`,
        });
    for (const [index, o] of draft.observations.entries()) {
      const category = catalogue.criteria.find(
        (c) => c.code === o.code,
      )?.category;
      if (o.evaluation === "not_evaluated")
        issues.push({
          message: `${o.code}: conclua a avaliação ou justifique NA quando permitido.`,
          step: 1,
          category,
          field: `observations.${index}.evaluation`,
        });
      if (
        o.evaluation === "not_applicable" &&
        !allowsNA(o.code, catalogue, draft)
      )
        issues.push({
          message: `${o.code}: NA não é compatível com a presença informada do canal.`,
          step: 1,
          category,
          field: `observations.${index}.evaluation`,
        });
      const channel = draft.channels.find((c) => c.channel === category);
      if (channel?.presence === "absent") {
        const initial = ["GBP-01", "SOC-01", "WEB-01"].includes(o.code);
        if (
          initial
            ? o.evaluation !== "scored" || o.score !== 0
            : o.evaluation !== "not_applicable"
        )
          issues.push({
            message: `${o.code}: canal ausente exige zero no critério inicial e NA nos dependentes.`,
            step: 1,
            category,
            field: `observations.${index}.evaluation`,
          });
      }
      if (
        channel?.presence === "not_applicable" &&
        o.evaluation !== "not_applicable"
      )
        issues.push({
          message: `${o.code}: justifique NA para o canal declarado não aplicável.`,
          step: 1,
          category,
          field: `observations.${index}.evaluation`,
        });
      if (
        o.code === "GBP-01" &&
        o.score === 0 &&
        channel?.presence === "present"
      )
        issues.push({
          message: "GBP-01: nota zero exige ausência confirmada do perfil.",
          step: 1,
          category: "google",
          field: `observations.${index}.evaluation`,
        });
    }
    for (const [index, ad] of draft.ads.entries())
      if (ad.status === "not_evaluated")
        issues.push({
          message: `Conclua a observação de ${ad.platform === "meta" ? "Meta Ads" : "Google Ads"}; evidência inconclusiva é aceita quando fundamentada.`,
          step: 1,
          category: "ads",
          field: `ads.${index}.status`,
        });
  }
  return issues;
}
export function progress(draft: Draft) {
  return {
    decided: draft.observations.filter((o) => o.evaluation !== "not_evaluated")
      .length,
    scored: draft.observations.filter((o) => o.evaluation === "scored").length,
    excluded: draft.observations.filter(
      (o) => o.evaluation === "not_applicable",
    ).length,
    total: draft.observations.length,
  };
}
export function criterionCompletion(draft: Draft, issues: ReadinessIssue[]) {
  const complete = draft.observations.filter(
    (o, index) =>
      o.evaluation !== "not_evaluated" &&
      !issues.some(
        (issue) =>
          issue.field === `observations.${index}` ||
          issue.field?.startsWith(`observations.${index}.`),
      ),
  ).length;
  return { complete, pending: draft.observations.length - complete };
}
export function canEditDiagnostic(
  role: string,
  userId: string,
  diagnostic: DiagnosticDetail["diagnostic"],
) {
  return (
    !diagnostic.archived_at &&
    diagnostic.status === "draft" &&
    (["administrador", "gestor"].includes(role) ||
      (role === "comercial" && diagnostic.created_by === userId))
  );
}
