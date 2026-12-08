import "server-only";
import { assertPlacesEnabled, type PlacesConfig } from "./config";
import {
  searchSchema,
  detailsSchema,
  PlacesError,
  type PlacesResult,
  type SearchResult,
  type DetailsResult,
} from "./schemas";
import type { PlacesControl, PlacesIdentity } from "./consumption-repository";
import type { googlePlacesProvider } from "./provider";

type Context = {
  userId: string;
  organizationId: string;
  role: string;
  company: (id: string) => Promise<{
    id: string;
    organization_id: string;
    archived_at: string | null;
  } | null>;
};
type Dependencies = {
  config: PlacesConfig;
  control: PlacesControl;
  provider: ReturnType<typeof googlePlacesProvider>;
  now?: () => number;
};
export async function executePlacesQuery(
  context: Context,
  raw: unknown,
  operation: "search",
  deps: Dependencies,
): Promise<PlacesResult<SearchResult>>;
export async function executePlacesQuery(
  context: Context,
  raw: unknown,
  operation: "details",
  deps: Dependencies,
): Promise<PlacesResult<DetailsResult>>;
export async function executePlacesQuery(
  context: Context,
  raw: unknown,
  operation: "search" | "details",
  deps: Dependencies,
): Promise<PlacesResult<SearchResult | DetailsResult>> {
  try {
    if (!context.userId)
      throw new PlacesError(
        "SESSION_EXPIRED",
        "Sua sessão expirou. Entre novamente para consultar.",
      );
    if (!["administrador", "gestor", "comercial"].includes(context.role))
      throw new PlacesError(
        "FORBIDDEN",
        "Você não tem permissão para consultar dados do Google.",
      );
    const parsed =
      operation === "search"
        ? searchSchema.safeParse(raw)
        : detailsSchema.safeParse(raw);
    if (!parsed.success)
      throw new PlacesError(
        "VALIDATION",
        operation === "search"
          ? "Informe um nome comercial e uma cidade/estado válidos, sem campos adicionais."
          : "Selecione uma correspondência da busca e confirme a consulta dos detalhes.",
      );
    const company = await context.company(parsed.data.company_id);
    if (
      !company ||
      company.id !== parsed.data.company_id ||
      company.organization_id !== context.organizationId
    )
      throw new PlacesError(
        "NOT_FOUND",
        "A empresa não está disponível para sua organização.",
      );
    if (company.archived_at)
      throw new PlacesError(
        "COMPANY_ARCHIVED",
        "A empresa está arquivada. Não é possível iniciar novas consultas.",
      );
    assertPlacesEnabled(deps.config);
    const identity: PlacesIdentity = {
      userId: context.userId,
      organizationId: context.organizationId,
      companyId: company.id,
    };
    const input =
      operation === "search"
        ? searchSchema.parse(raw)
        : detailsSchema.parse(raw);
    const reservation = await deps.control.reserve(
      identity,
      operation,
      "name" in input ? `${input.name}, ${input.location}` : input.place_id,
      "place_id" in input
        ? { token: input.selection_token, id: input.place_id }
        : undefined,
    );
    let finishStarted = false;
    try {
      if ("name" in input) {
        const candidates = await deps.provider.search(
          input.name,
          input.location,
        );
        finishStarted = true;
        await deps.control.finish(
          reservation,
          "success",
          candidates.map((c) => c.placeId),
        );
        return {
          success: true,
          data: {
            candidates,
            selectionToken: reservation.cycle_id,
            queriedAt: new Date((deps.now ?? Date.now)()).toISOString(),
          },
        };
      }
      const place = await deps.provider.details(input.place_id);
      finishStarted = true;
      await deps.control.finish(reservation, "success");
      return {
        success: true,
        data: {
          place,
          queriedAt: new Date((deps.now ?? Date.now)()).toISOString(),
        },
      };
    } catch (error) {
      if (!finishStarted) {
        try {
          await deps.control.finish(reservation, "failed");
        } catch {
          throw new PlacesError(
            "UNAVAILABLE",
            "A consulta não pôde ser reconciliada. A reserva foi mantida; não repita automaticamente.",
          );
        }
      }
      throw error;
    }
  } catch (error) {
    return error instanceof PlacesError
      ? { success: false, code: error.code, message: error.message }
      : {
          success: false,
          code: "UNAVAILABLE",
          message:
            "Não foi possível confirmar a consulta. Atualize a sessão e tente mais tarde.",
        };
  }
}
