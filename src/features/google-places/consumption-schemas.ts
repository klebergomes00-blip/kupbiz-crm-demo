import { z } from "zod";
const count = z.number().int().min(0).max(10000000);
export const limitsSchema = z.object({
  daily_cycles: count.max(100000),
  daily_search: count.max(100000),
  daily_details: count.max(100000),
  monthly_search: count,
  monthly_details: count,
  row_version: z.number().int().min(0),
});
export const accountLimitsSchema = limitsSchema.extend({
  hard_daily_cycles: count,
  hard_daily_search: count,
  hard_daily_details: count,
  hard_monthly_search: count,
  hard_monthly_details: count,
  safety_approved_at: z.string().nullable(),
  external_mode: z.literal("outside_crm_only"),
  external_complete: z.boolean(),
  external_observed_at: z.string().nullable(),
  external_reconciled_at: z.string().nullable(),
  external_max_age_seconds: count,
  external_guard_search: count,
  external_guard_details: count,
  free_search: count,
  free_details: count,
  external_search: count,
  external_details: count,
  external_month: z.iso.date().nullable(),
});
const stats = z.object({
  day_cycles: count,
  month_reserved_pairs: count,
  day_search: count,
  day_details: count,
  month_search: count,
  month_details: count,
  last_query: z.string().nullable(),
});
export const usageReportSchema = z.object({
  day: z.iso.date(),
  month: z.iso.date(),
  enabled: z.boolean(),
  external_fresh: z.boolean(),
  safety_approved: z.boolean(),
  owner_admin: z.boolean(),
  organization: stats.extend({
    completed_cycles: count,
    pending: count,
    failed: count,
  }),
  limits: limitsSchema,
  account: stats.nullable(),
  account_limits: accountLimitsSchema.nullable(),
});
export const usageConfigurationSchema = z.discriminatedUnion("scope", [
  z.strictObject({
    scope: z.literal("organization"),
    row_version: z.number().int().min(0),
    limits: limitsSchema.omit({ row_version: true }).strict(),
  }),
  z.strictObject({
    scope: z.literal("account"),
    row_version: z.number().int().min(1),
    limits: limitsSchema.omit({ row_version: true }).strict(),
  }),
]);
export type UsageReport = z.output<typeof usageReportSchema>;
export type UsageConfiguration = z.input<typeof usageConfigurationSchema>;

export const reconciliationSchema = z
  .strictObject({
    row_version: z.number().int().min(1),
    mode: z.literal("outside_crm_only"),
    external_month: z.iso.date(),
    external_search: count,
    external_details: count,
    external_observed_at: z.iso.datetime({ offset: true }).nullable(),
    external_complete: z.boolean(),
  })
  .refine(
    (value) => !value.external_complete || value.external_observed_at !== null,
    {
      message:
        "Informe até quando os dados externos completos foram conferidos.",
      path: ["external_observed_at"],
    },
  );
