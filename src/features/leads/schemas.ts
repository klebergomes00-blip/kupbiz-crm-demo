import { z } from "zod";
import { pt } from "zod/locales";
z.config(pt());
const enumKeys = <T extends Record<string, string>>(values: T) =>
  Object.keys(values) as [keyof T & string, ...(keyof T & string)[]];
export class LeadError extends Error {}

export const priorities = {
  nao_definida: "Não definida",
  baixa: "Baixa",
  media: "Média",
  alta: "Alta",
  urgente: "Urgente",
} as const;
export const statuses = {
  nao_classificado: "Não classificado",
  novo: "Novo",
  em_contato: "Em contato",
  qualificado: "Qualificado",
  nao_qualificado: "Não qualificado",
  convertido: "Convertido",
  perdido: "Perdido",
} as const;
export const kinds = {
  nota: "Observação",
  ligacao: "Ligação",
  whatsapp: "WhatsApp",
  email: "E-mail",
  instagram: "Instagram",
  reuniao: "Reunião",
  outro: "Outro",
} as const;
export const states = [
  "AC",
  "AL",
  "AP",
  "AM",
  "BA",
  "CE",
  "DF",
  "ES",
  "GO",
  "MA",
  "MT",
  "MS",
  "MG",
  "PA",
  "PB",
  "PR",
  "PE",
  "PI",
  "RJ",
  "RN",
  "RS",
  "RO",
  "RR",
  "SC",
  "SP",
  "SE",
  "TO",
] as const;
const text = (max: number) =>
  z.string().trim().max(max, `Use até ${max} caracteres.`);
const optional = (max: number) => text(max).transform((v) => v || null);
const email = text(254)
  .refine(
    (v) => !v || z.email().safeParse(v).success,
    "Informe um e-mail válido.",
  )
  .transform((v) => v.toLowerCase() || null);
const phone = text(40)
  .refine(
    (v) =>
      !v ||
      (/^\+?[\d\s().-]+$/.test(v) &&
        v.replace(/\D/g, "").length >= 8 &&
        v.replace(/\D/g, "").length <= 15),
    "Informe um telefone válido.",
  )
  .transform((v) => (v ? v.replace(/[^\d+]/g, "") : null));
export function safeWebUrl(value: string | null | undefined) {
  if (!value) return null;
  try {
    const url = new URL(value);
    return ["http:", "https:"].includes(url.protocol) &&
      !url.username &&
      !url.password
      ? url.href
      : null;
  } catch {
    return null;
  }
}
const website = text(500)
  .refine(
    (v) => !v || !!safeWebUrl(v),
    "Use uma URL completa com http:// ou https://, sem credenciais.",
  )
  .transform((v) => safeWebUrl(v));
export const idSchema = z.uuid();
const optionalId = z
  .union([z.literal(""), idSchema])
  .transform((v) => v || null);
export const versionSchema = z.coerce
  .number()
  .int()
  .positive()
  .max(Number.MAX_SAFE_INTEGER);
export const companySchema = z.object({
  name: text(200).min(1, "Informe o nome da empresa."),
  industry: optional(120),
  city: optional(120),
  state: z.union([z.literal(""), z.enum(states)]).transform((v) => v || null),
  phone,
  whatsapp: phone,
  email,
  instagram: text(200)
    .refine(
      (v) =>
        !v ||
        /^@?[a-zA-Z0-9_.]+$/.test(v) ||
        (!!safeWebUrl(v) &&
          new URL(v).hostname.replace(/^www\./, "") === "instagram.com"),
      "Use @perfil ou uma URL do Instagram.",
    )
    .transform((v) => v || null),
  website,
  notes: optional(10000),
  priority: z.enum(enumKeys(priorities)),
  commercial_status: z.enum(enumKeys(statuses)),
  owner_id: optionalId,
});
export const contactSchema = z.object({
  full_name: text(160).min(1, "Informe o nome do contato."),
  position: optional(120),
  email,
  phone,
  whatsapp: phone,
  notes: optional(5000),
});
export const interactionSchema = z.object({
  kind: z.enum(enumKeys(kinds)),
  summary: text(5000).min(1, "Descreva a interação."),
  contact_id: optionalId,
});
const instant = text(80)
  .refine(
    (v) => !v || z.iso.datetime({ offset: true }).safeParse(v).success,
    "Informe uma data válida com fuso horário.",
  )
  .transform((v) => (v ? new Date(v).toISOString() : null));
export const activitySchema = z.object({
  title: text(200).min(1, "Informe o título."),
  description: optional(5000),
  due_at: instant,
  assigned_to: optionalId,
});
export const filterSchema = z.object({
  q: text(120).default(""),
  status: z.union([z.literal(""), z.enum(enumKeys(statuses))]).default(""),
  priority: z.union([z.literal(""), z.enum(enumKeys(priorities))]).default(""),
  owner: z.union([z.literal(""), z.literal("none"), idSchema]).default(""),
  state: z.union([z.literal(""), z.enum(states)]).default(""),
  city: text(120).default(""),
  industry: text(120).default(""),
  archived: z.enum(["active", "archived", "all"]).default("active"),
  sort: z.enum(["recent", "oldest", "name", "updated"]).default("recent"),
  page: z.coerce.number().int().min(1).max(10000).default(1),
  size: z.coerce
    .number()
    .pipe(z.union([z.literal(10), z.literal(25), z.literal(50)]))
    .default(25),
});
export type Filters = z.infer<typeof filterSchema>;
export type CompanyInput = z.infer<typeof companySchema>;
export function escapeLike(value: string) {
  return value.replace(/[\\%_*]/g, "\\$&");
}
export function parseFilters(
  input: Record<string, string | string[] | undefined>,
) {
  const result = filterSchema.safeParse(input);
  return result.success
    ? { filters: result.data, invalid: false }
    : { filters: filterSchema.parse({}), invalid: true };
}
export function pagination(page: number, size: number, count: number) {
  return {
    pages: Math.max(1, Math.ceil(count / size)),
    from: (page - 1) * size,
    to: page * size - 1,
  };
}
