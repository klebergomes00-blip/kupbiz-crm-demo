import "server-only";
import { assertPlacesEnabled, type PlacesConfig } from "./config";
import {
  placeReplySchema,
  searchReplySchema,
  PlacesError,
  type Candidate,
  type PlaceDetails,
} from "./schemas";

export const SEARCH_MASK =
  "places.id,places.displayName,places.formattedAddress,places.attributions";
export const DETAILS_MASK =
  "id,displayName,formattedAddress,primaryType,primaryTypeDisplayName,nationalPhoneNumber,websiteUri,regularOpeningHours.weekdayDescriptions,rating,userRatingCount,googleMapsUri,businessStatus,attributions";
export function publicUrl(value?: string): string | null {
  try {
    const url = new URL(value ?? "");
    return ["https:", "http:"].includes(url.protocol) &&
      !url.username &&
      !url.password
      ? url.href
      : null;
  } catch {
    return null;
  }
}
type Place = ReturnType<typeof placeReplySchema.parse>;
function candidate(row: Place): Candidate {
  return {
    placeId: row.id,
    name: row.displayName?.text ?? null,
    address: row.formattedAddress ?? null,
    attributions: (row.attributions ?? []).map((a) => ({
      provider: a.provider || "Fonte complementar",
      uri: publicUrl(a.providerUri),
    })),
  };
}
export function googlePlacesProvider(
  config: PlacesConfig,
  request: typeof fetch = fetch,
) {
  async function call(
    url: string,
    mask: string,
    body?: unknown,
  ): Promise<unknown> {
    assertPlacesEnabled(config);
    try {
      const response = await request(url, {
        method: body ? "POST" : "GET",
        cache: "no-store",
        redirect: "error",
        headers: {
          "Content-Type": "application/json",
          "X-Goog-Api-Key": config.apiKey,
          "X-Goog-FieldMask": mask,
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
        signal: AbortSignal.timeout(10000),
      });
      // Nunca devolver/logar corpo de erro, chave, URL completa ou payload do provedor.
      if (response.status === 401)
        throw new PlacesError(
          "AUTHENTICATION",
          "O Google recusou a autenticação da integração. Solicite a revisão ao administrador.",
        );
      if (response.status === 403)
        throw new PlacesError(
          "BILLING_OR_PERMISSION",
          "O Google recusou a consulta. O administrador deve verificar API, restrições da chave e faturamento.",
        );
      if (response.status === 429)
        throw new PlacesError(
          "QUOTA",
          "A quota de consultas do Google foi atingida. Aguarde antes de tentar novamente.",
        );
      if (response.status === 404)
        throw new PlacesError(
          "NOT_FOUND",
          "O local não está mais disponível no Google. Faça uma nova busca.",
        );
      if (!response.ok)
        throw new PlacesError(
          "UNAVAILABLE",
          "Não foi possível consultar o Google agora. Nenhuma repetição automática foi realizada.",
        );
      return await response.json();
    } catch (error) {
      if (error instanceof PlacesError) throw error;
      throw new PlacesError(
        "UNAVAILABLE",
        "Não foi possível confirmar a consulta ao Google. Tente mais tarde; não há repetição automática.",
      );
    }
  }
  return {
    async search(name: string, location: string) {
      const parsed = searchReplySchema.safeParse(
        await call(
          "https://places.googleapis.com/v1/places:searchText",
          SEARCH_MASK,
          {
            textQuery: `${name}, ${location}`,
            pageSize: 5,
            languageCode: "pt-BR",
            regionCode: "BR",
          },
        ),
      );
      if (!parsed.success)
        throw new PlacesError(
          "UNAVAILABLE",
          "O Google devolveu uma resposta que não pôde ser validada.",
        );
      return [
        ...new Map(
          parsed.data.places.map((place) => [place.id, place]),
        ).values(),
      ]
        .slice(0, 5)
        .map(candidate);
    },
    async details(placeId: string): Promise<PlaceDetails> {
      const parsed = placeReplySchema.safeParse(
        await call(
          `https://places.googleapis.com/v1/places/${encodeURIComponent(placeId)}?languageCode=pt-BR&regionCode=BR`,
          DETAILS_MASK,
        ),
      );
      if (!parsed.success || parsed.data.id !== placeId)
        throw new PlacesError(
          "UNAVAILABLE",
          "Não foi possível validar a correspondência retornada pelo Google.",
        );
      const row = parsed.data;
      return {
        ...candidate(row),
        category: row.primaryTypeDisplayName?.text ?? row.primaryType ?? null,
        phone: row.nationalPhoneNumber ?? null,
        website: publicUrl(row.websiteUri),
        hours: row.regularOpeningHours?.weekdayDescriptions ?? [],
        rating: row.rating ?? null,
        ratingCount: row.userRatingCount ?? null,
        mapsUrl: publicUrl(row.googleMapsUri),
        businessStatus: row.businessStatus ?? null,
      };
    },
  };
}
