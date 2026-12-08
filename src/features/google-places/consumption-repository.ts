import "server-only";
import { createHmac, randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { PlacesError } from "./schemas";
import {
  reconciliationSchema,
  usageReportSchema,
  usageConfigurationSchema,
} from "./consumption-schemas";
export type PlacesIdentity = {
  userId: string;
  organizationId: string;
  companyId: string;
};
export type Reservation = { request_id: string; cycle_id: string };
export interface PlacesControl {
  reserve(
    identity: PlacesIdentity,
    operation: "search" | "details",
    value: string,
    selection?: { token: string; id: string },
  ): Promise<Reservation>;
  finish(
    reservation: Reservation,
    outcome: "success" | "failed",
    candidateIds?: string[],
  ): Promise<void>;
}
export function sharedPlacesControl(
  db: SupabaseClient,
  organizationId: string,
  secret: string,
) {
  const placeHash = (id: string) =>
    createHmac("sha256", secret).update(`place:${id}`).digest("hex");
  async function rpc(action: string, payload: unknown = {}) {
    if (secret.length < 32)
      throw new PlacesError(
        "LIMITER_REQUIRED",
        "Controle compartilhado ainda não configurado.",
      );
    const { data, error } = await db.rpc("google_places_control", {
      p_org: organizationId,
      p_secret: secret,
      p_action: action,
      p_payload: payload,
    });
    if (error) {
      const code = error.code;
      if (code === "54000")
        throw new PlacesError(
          "RATE_LIMIT",
          "Limite preventivo de consumo atingido. Confira o painel administrativo.",
        );
      if (code === "23505")
        throw new PlacesError(
          "DUPLICATE",
          "Consulta já reservada ou repetida. Não houve nova chamada ao Google.",
        );
      if (code === "40001")
        throw new PlacesError(
          "CONFLICT",
          "Os limites foram alterados. Recarregue antes de salvar novamente.",
        );
      if (code === "22023")
        throw new PlacesError(
          "CONFIRMATION_REQUIRED",
          "Confirmação ou configuração inválida/expirada. Revise os dados e faça nova busca quando apropriado.",
        );
      if (code === "42501")
        throw new PlacesError(
          "FORBIDDEN",
          "Não foi possível autorizar o controle de consumo. Solicite a verificação ao administrador.",
        );
      throw new PlacesError(
        "LIMITER_REQUIRED",
        "Controle compartilhado indisponível ou ainda não ativado. Nenhuma nova consulta foi autorizada.",
      );
    }
    return data as unknown;
  }
  return {
    async reserve(
      identity: PlacesIdentity,
      operation: "search" | "details",
      value: string,
      selection?: { token: string; id: string },
    ) {
      if (identity.organizationId !== organizationId)
        throw new PlacesError("FORBIDDEN", "Organização não autorizada.");
      const common = {
        request_id: randomUUID(),
        company_id: identity.companyId,
      };
      const payload =
        operation === "search"
          ? {
              ...common,
              query_hash: createHmac("sha256", secret)
                .update(
                  value
                    .normalize("NFKC")
                    .toLocaleLowerCase("pt-BR")
                    .replace(/\s+/g, " ")
                    .trim(),
                )
                .digest("hex"),
            }
          : {
              ...common,
              cycle_id: selection?.token,
              place_hash: selection?.id ? placeHash(selection.id) : undefined,
            };
      const parsed = z
        .object({ request_id: z.uuid(), cycle_id: z.uuid() })
        .safeParse(await rpc(`reserve_${operation}`, payload));
      if (!parsed.success || parsed.data.request_id !== common.request_id)
        throw new PlacesError(
          "UNAVAILABLE",
          "Não foi possível confirmar a reserva. Não repita automaticamente a operação.",
        );
      return parsed.data;
    },
    async finish(
      reservation: Reservation,
      outcome: "success" | "failed",
      candidateIds?: string[],
    ) {
      const result = await rpc("finish", {
        request_id: reservation.request_id,
        outcome,
        ...(candidateIds
          ? { candidate_hashes: candidateIds.map(placeHash) }
          : {}),
      });
      if (!z.object({ finished: z.literal(true) }).safeParse(result).success)
        throw new PlacesError(
          "UNAVAILABLE",
          "Não foi possível confirmar o registro de consumo.",
        );
    },
    async report() {
      const parsed = usageReportSchema.safeParse(await rpc("report"));
      if (!parsed.success)
        throw new PlacesError(
          "UNAVAILABLE",
          "Relatório de consumo indisponível.",
        );
      return parsed.data;
    },
    async reconcile(raw: unknown) {
      const result = await rpc("reconcile", reconciliationSchema.parse(raw));
      if (!z.object({ saved: z.literal(true) }).safeParse(result).success)
        throw new PlacesError(
          "UNAVAILABLE",
          "Não foi possível confirmar a reconciliação.",
        );
    },
    async configure(raw: unknown) {
      const input = usageConfigurationSchema.parse(raw);
      const result = await rpc("configure", input);
      if (!z.object({ saved: z.literal(true) }).safeParse(result).success)
        throw new PlacesError(
          "UNAVAILABLE",
          "Não foi possível confirmar a configuração.",
        );
    },
  };
}
