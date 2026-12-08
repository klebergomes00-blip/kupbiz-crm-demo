import type { z } from "zod";
import type { DiagnosticErrorCode } from "./errors";
import type {
  OfficialScore,
  MutationReply,
  channelSchema,
  observationSchema,
  adSchema,
  findingSchema,
  scoreCodes,
  adCodes,
} from "./schemas";

export type Category = "google" | "social" | "web" | "positioning";
export type CriterionCode =
  (typeof scoreCodes)[number] | (typeof adCodes)[number];
export type Criterion = {
  rubric_version: string;
  code: CriterionCode;
  kind: "score" | "advertising";
  category: Category;
  question: string;
  score_0: string | null;
  score_1: string | null;
  score_2: string | null;
  not_evaluated_when: string;
  not_applicable_when: string;
  evidence_guidance: string;
  weight: number;
  allows_na: boolean;
  position: number;
};
export type Catalogue = {
  version: string;
  title: string;
  rules: string;
  published: boolean;
  created_at: string;
  criteria: Criterion[];
};
export type Diagnostic = {
  id: string;
  company_id: string;
  organization_id: string;
  rubric_version: string;
  previous_diagnostic_id: string | null;
  title: string;
  reference_at: string;
  status: "draft" | "finalized";
  commercial_summary: string;
  company_snapshot: {
    name: string;
    industry: string | null;
    city: string | null;
    state: string | null;
    website: string | null;
  };
  score_snapshot: OfficialScore | null;
  created_by: string;
  updated_by: string;
  created_at: string;
  updated_at: string;
  finalized_at: string | null;
  finalized_by: string | null;
  archived_at: string | null;
  archived_by: string | null;
  archive_reason: string | null;
  row_version: number;
};
export type Channel = z.output<typeof channelSchema>;
export type Observation = Omit<z.output<typeof observationSchema>, "code"> & {
  criterion_code: (typeof scoreCodes)[number];
  rubric_version: string;
};
export type AdObservation = Omit<z.output<typeof adSchema>, "status"> & {
  observation_status: z.output<typeof adSchema>["status"];
  rubric_version: string;
};
export type Finding = Omit<z.output<typeof findingSchema>, "basis_codes"> & {
  id: string;
  currency: "BRL";
  pipeline_status: "not_sent";
  created_by: string;
  created_at: string;
};
export type FindingBasis = {
  finding_id: string;
  criterion_code: (typeof scoreCodes)[number];
};
export type DiagnosticDetail = {
  diagnostic: Diagnostic;
  catalogue: Catalogue;
  channels: Channel[];
  observations: Observation[];
  ads: AdObservation[];
  findings: Finding[];
  basis: FindingBasis[];
};
export type DiagnosticState =
  | {
      success: true;
      message: string;
      company_id: string;
      result: MutationReply;
    }
  | {
      success: false;
      message: string;
      code: DiagnosticErrorCode;
      fields?: Record<string, string[]>;
    };
