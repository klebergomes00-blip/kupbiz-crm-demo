import { z } from "zod";
import { pt } from "zod/locales";

z.config(pt());
export const scoreCodes = [
  "GBP-01",
  "GBP-02",
  "GBP-03",
  "GBP-04",
  "GBP-05",
  "SOC-01",
  "SOC-02",
  "SOC-03",
  "SOC-04",
  "SOC-05",
  "WEB-01",
  "WEB-02",
  "WEB-03",
  "WEB-04",
  "WEB-05",
  "POS-01",
  "POS-02",
  "POS-03",
  "POS-04",
  "POS-05",
] as const;
export const adCodes = ["ADS-META-01", "ADS-GOOGLE-01"] as const;
// Mensagens de apresentação: não altera os limites nem as regras dos schemas.
export function diagnosticValidationMessage(issue: z.core.$ZodIssue): string {
  if (issue.code === "custom") return issue.message;
  const key = String(issue.path.at(-1) ?? "");
  const labels: Record<string, string> = {
    title: "Título do diagnóstico",
    reference_at: "Data e horário de referência",
    commercial_summary: "Resumo comercial",
    previous_diagnostic_id: "Análise anterior",
    presence: "Presença do canal",
    evaluation: "Avaliação do critério",
    score: "Nota do critério",
    observed_value: "Dados observados",
    evidence: "Evidência observada",
    justification: "Justificativa da não aplicabilidade",
    source_url: "URL da fonte",
    observed_at: "Data e horário da observação",
    status: "Resultado da consulta de anúncios",
    advertiser_query: "Anunciante ou termo consultado",
    region: "Região da consulta",
    filters: "Filtros e escopo",
    period_start: "Início do período consultado",
    period_end: "Fim do período consultado",
    limitation: "Limitação da evidência",
    problem: "Problema identificado",
    recommendation: "Recomendação",
    basis_note: "Fundamentação da recomendação",
    basis_codes: "Critérios que fundamentam a recomendação",
    expected_benefit: "Benefício esperado",
    service_kind: "Serviço indicado",
    commercial_priority: "Prioridade comercial",
    priority_reason: "Motivo da prioridade",
    effort: "Esforço estimado",
    interest: "Interesse comercial",
    confirmed_deadline: "Prazo comercial confirmado",
    qualification_source: "Origem da qualificação comercial",
    interlocutor_note: "Interlocutor ou referência comercial",
    budget_status: "Situação do orçamento",
    budget_amount: "Orçamento conhecido",
    estimated_value: "Valor estimado",
    proposed_title: "Título da futura oportunidade",
    proposed_owner_id: "Responsável proposto",
    next_action: "Próxima ação",
    next_action_at: "Prazo da próxima ação",
    archive_reason: "Motivo do arquivamento",
    channels: "Canais",
    observations: "Critérios",
    ads: "Observações de anúncios",
    findings: "Recomendações",
  };
  const label = labels[key];
  if (!label)
    return "Não foi possível validar esta informação. Recarregue os dados e revise o diagnóstico.";
  if (issue.code === "too_small") {
    if (issue.origin === "string" && issue.minimum === 1) return issue.message;
    if (key === "basis_codes")
      return "Selecione pelo menos um critério avaliado que fundamenta esta recomendação.";
    if (issue.origin === "number")
      return `${label}: informe um valor igual ou maior que ${issue.minimum}.`;
    return `${label}: preencha a informação obrigatória.`;
  }
  if (issue.code === "too_big") {
    if (issue.origin === "string")
      return `${label}: use no máximo ${issue.maximum} caracteres.`;
    if (issue.origin === "array")
      return `${label}: inclua no máximo ${issue.maximum} itens.`;
    return `${label}: o valor ultrapassa o limite permitido.`;
  }
  if (issue.code === "invalid_format") {
    if (["reference_at", "observed_at", "next_action_at"].includes(key))
      return `${label}: informe uma data e horário válidos, com fuso horário.`;
    if (["confirmed_deadline", "period_start", "period_end"].includes(key))
      return `${label}: informe uma data válida.`;
    if (key === "source_url")
      return "Informe uma URL HTTP/HTTPS completa, sem credenciais.";
    return `${label}: selecione uma referência válida.`;
  }
  return `${label}: informe ou selecione uma opção válida.`;
}
export const idSchema = z.uuid();
export const versionSchema = z
  .number()
  .int()
  .positive()
  .max(Number.MAX_SAFE_INTEGER);
const text = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .refine((v) => !v.includes("\0"), "Remova os caracteres inválidos.");
const required = (max: number, message: string) => text(max).min(1, message);
export const instantSchema = z.iso.datetime({ offset: true });
const instant = instantSchema.nullable().default(null);
const date = z.iso.date().nullable().default(null);
const url = text(2048)
  .regex(
    /^https?:\/\/[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?(:[0-9]{1,5})?([/?#][^\s@]*)?$/,
    "Use uma URL HTTP/HTTPS completa, sem credenciais.",
  )
  .refine((v) => {
    try {
      const u = new URL(v);
      return !u.username && !u.password;
    } catch {
      return false;
    }
  }, "Informe uma URL válida.")
  .nullable()
  .default(null);
const source = {
  evidence: text(5000).default(""),
  source_url: url,
  observed_at: instant,
};

export const channelSchema = z
  .strictObject({
    channel: z.enum(["google", "social", "web"]),
    presence: z.enum(["unknown", "present", "absent", "not_applicable"]),
    ...source,
  })
  .superRefine((v, ctx) => {
    if (v.presence !== "unknown") {
      if (!v.evidence)
        ctx.addIssue({
          code: "custom",
          path: ["evidence"],
          message: "Registre a evidência da presença do canal.",
        });
      if (!v.observed_at)
        ctx.addIssue({
          code: "custom",
          path: ["observed_at"],
          message: "Informe quando o canal foi observado.",
        });
    }
    if (v.channel === "web" && v.presence === "not_applicable")
      ctx.addIssue({
        code: "custom",
        path: ["presence"],
        message: "A ausência de site deve permanecer explícita.",
      });
  });
export const observationSchema = z
  .strictObject({
    code: z.enum(scoreCodes),
    evaluation: z.enum(["not_evaluated", "scored", "not_applicable"]),
    score: z
      .union([z.literal(0), z.literal(1), z.literal(2)])
      .nullable()
      .default(null),
    observed_value: text(5000).default(""),
    justification: text(2000).default(""),
    ...source,
  })
  .superRefine((v, ctx) => {
    if ((v.evaluation === "scored") !== (v.score !== null))
      ctx.addIssue({
        code: "custom",
        path: ["score"],
        message: "Use nota 0, 1 ou 2 somente em critérios avaliados.",
      });
    if (v.evaluation !== "not_evaluated") {
      if (!v.evidence)
        ctx.addIssue({
          code: "custom",
          path: ["evidence"],
          message: "Registre a evidência da avaliação.",
        });
      if (!v.observed_at)
        ctx.addIssue({
          code: "custom",
          path: ["observed_at"],
          message: "Informe quando a avaliação foi observada.",
        });
    }
    if (v.evaluation === "not_applicable") {
      if (!v.justification)
        ctx.addIssue({
          code: "custom",
          path: ["justification"],
          message: "Justifique a não aplicabilidade.",
        });
      if (["WEB-01", "POS-05"].includes(v.code))
        ctx.addIssue({
          code: "custom",
          path: ["evaluation"],
          message: "Este critério não aceita Não aplicável.",
        });
    }
  });
export const adSchema = z
  .strictObject({
    platform: z.enum(["meta", "google"]),
    status: z.enum([
      "not_evaluated",
      "observed",
      "not_found_in_scope",
      "inconclusive",
    ]),
    advertiser_query: text(500).default(""),
    region: text(160).default(""),
    filters: text(2000).default(""),
    period_start: date,
    period_end: date,
    limitation: text(2000).default(""),
    ...source,
  })
  .superRefine((v, ctx) => {
    if (v.status !== "not_evaluated") {
      for (const key of [
        "advertiser_query",
        "region",
        "filters",
        "evidence",
        "observed_at",
      ] as const) {
        if (!v[key])
          ctx.addIssue({
            code: "custom",
            path: [key],
            message: {
              advertiser_query: "Informe o anunciante ou termo consultado.",
              region: "Informe a região da consulta de anúncios.",
              filters:
                "Descreva os filtros e o escopo da consulta de anúncios.",
              evidence:
                "Registre a evidência observada na consulta de anúncios.",
              observed_at:
                "Informe a data e o horário da consulta de anúncios.",
            }[key],
          });
      }
    }
    if (v.status === "inconclusive" && !v.limitation)
      ctx.addIssue({
        code: "custom",
        path: ["limitation"],
        message: "Descreva a limitação da evidência inconclusiva.",
      });
    if (v.period_start && v.period_end && v.period_start > v.period_end)
      ctx.addIssue({
        code: "custom",
        path: ["period_end"],
        message: "O período final deve ser igual ou posterior ao inicial.",
      });
  });
const money = z
  .number()
  .finite()
  .min(0)
  .max(999999999999.99)
  .nullable()
  .default(null);
export const findingSchema = z
  .strictObject({
    problem: required(
      5000,
      "Descreva o problema observado nesta recomendação.",
    ),
    recommendation: required(5000, "Descreva a melhoria recomendada."),
    basis_note: required(
      5000,
      "Explique como as evidências fundamentam esta recomendação.",
    ),
    expected_benefit: text(2000).default(""),
    service_kind: z.enum([
      "site",
      "landing_page",
      "paid_traffic",
      "google_profile",
      "other",
    ]),
    commercial_priority: z.enum(["low", "medium", "high"]),
    priority_reason: required(
      2000,
      "Explique o motivo da prioridade comercial.",
    ),
    effort: z.enum(["unknown", "low", "medium", "high"]).default("unknown"),
    interest: z.enum(["unknown", "yes", "no"]).default("unknown"),
    confirmed_deadline: date,
    qualification_source: text(2000).default(""),
    interlocutor_note: text(500).default(""),
    budget_status: z.enum(["unknown", "known"]).default("unknown"),
    budget_amount: money,
    estimated_value: money,
    proposed_title: text(200).default(""),
    proposed_owner_id: idSchema.nullable().default(null),
    next_action: text(2000).default(""),
    next_action_at: instant,
    basis_codes: z
      .array(z.enum(scoreCodes))
      .min(
        1,
        "Selecione pelo menos um critério avaliado que fundamenta esta recomendação.",
      )
      .max(20, "Selecione no máximo os 20 critérios do catálogo.")
      .refine(
        (v) => new Set(v).size === v.length,
        "Não repita critérios de fundamentação.",
      ),
  })
  .superRefine((v, ctx) => {
    if ((v.budget_status === "known") !== (v.budget_amount !== null))
      ctx.addIssue({
        code: "custom",
        path: ["budget_amount"],
        message: "Informe valor somente quando o orçamento for conhecido.",
      });
    if (
      v.commercial_priority === "high" &&
      v.interest !== "yes" &&
      !v.confirmed_deadline
    )
      ctx.addIssue({
        code: "custom",
        path: ["commercial_priority"],
        message: "Prioridade alta exige interesse ou prazo confirmado.",
      });
    if (
      (v.commercial_priority === "high" ||
        v.interest !== "unknown" ||
        v.confirmed_deadline ||
        v.budget_status === "known" ||
        v.interlocutor_note) &&
      !v.qualification_source
    )
      ctx.addIssue({
        code: "custom",
        path: ["qualification_source"],
        message: "Informe a origem da qualificação comercial.",
      });
  });
const unique =
  <T>(key: (v: T) => string) =>
  (values: T[]) =>
    new Set(values.map(key)).size === values.length;
const patch = {
  title: required(200, "Informe o título do diagnóstico.").optional(),
  reference_at: instantSchema.optional(),
  commercial_summary: text(10000).optional(),
  channels: z
    .array(channelSchema)
    .max(3)
    .refine(
      unique((v: z.output<typeof channelSchema>) => v.channel),
      "Não repita canais.",
    )
    .optional(),
  observations: z
    .array(observationSchema)
    .max(20)
    .refine(
      unique((v: z.output<typeof observationSchema>) => v.code),
      "Não repita critérios.",
    )
    .optional(),
  ads: z
    .array(adSchema)
    .max(2)
    .refine(
      unique((v: z.output<typeof adSchema>) => v.platform),
      "Não repita plataformas.",
    )
    .optional(),
  // Quando presente, substitui TODAS as conclusões do rascunho; [] remove todas.
  findings: z.array(findingSchema).max(50).optional(),
};
export const patchSchema = z.strictObject(patch);
export const createPayloadSchema = z.strictObject({
  ...patch,
  rubric_version: z.literal("1.0").default("1.0"),
  previous_diagnostic_id: idSchema.nullable().optional(),
});
export const archivePayloadSchema = z.strictObject({
  archive_reason: required(1000, "Informe o motivo do arquivamento."),
});
const target = {
  company_id: idSchema,
  id: idSchema,
  row_version: versionSchema,
};
export const mutationSchema = z
  .discriminatedUnion("action", [
    z.strictObject({
      action: z.literal("create"),
      company_id: idSchema,
      payload: createPayloadSchema,
    }),
    z.strictObject({
      action: z.literal("save"),
      ...target,
      payload: patchSchema,
    }),
    z.strictObject({
      action: z.literal("finalize"),
      ...target,
      payload: patchSchema,
    }),
    z.strictObject({
      action: z.literal("archive"),
      ...target,
      payload: archivePayloadSchema,
    }),
  ])
  .refine(
    (v) =>
      new TextEncoder().encode(
        JSON.stringify(
          v.action === "create"
            ? { ...v.payload, company_id: v.company_id }
            : v.payload,
        ),
      ).length <= 250000,
    "O diagnóstico excede o limite de envio. Divida as alterações.",
  );
export const listSchema = z.strictObject({
  q: text(120).default(""),
  page: z.number().int().min(1).max(100000).default(1),
  size: z.number().int().min(1).max(50).default(20),
  status: z.enum(["all", "draft", "finalized"]).default("all"),
  archived: z.enum(["active", "archived", "all"]).default("active"),
});
const categoryScore = z.object({
  score: z.number().min(0).max(100).nullable(),
  evaluated: z.number().int().min(0),
  excluded: z.number().int().min(0),
  total: z.number().int().min(0),
});
export const officialScoreSchema = z.object({
  categories: z.object({
    google: categoryScore,
    social: categoryScore,
    web: categoryScore,
    positioning: categoryScore,
  }),
  overall: z.number().min(0).max(100).nullable(),
  evaluated: z.number().int().min(0),
  excluded: z.number().int().min(0),
  total: z.number().int().min(0),
});
export const mutationReplySchema = z.object({
  id: idSchema,
  row_version: versionSchema,
  status: z.enum(["draft", "finalized"]),
  score: officialScoreSchema.nullable().optional(),
  archived: z.boolean().optional(),
});
export type DiagnosticMutation = z.input<typeof mutationSchema>;
export type ParsedMutation = z.output<typeof mutationSchema>;
export type CreateInput = z.input<typeof createPayloadSchema>;
export type PatchInput = z.input<typeof patchSchema>;
export type ArchiveInput = z.input<typeof archivePayloadSchema>;
export type ListInput = z.input<typeof listSchema>;
export type OfficialScore = z.output<typeof officialScoreSchema>;
export type MutationReply = z.output<typeof mutationReplySchema>;
