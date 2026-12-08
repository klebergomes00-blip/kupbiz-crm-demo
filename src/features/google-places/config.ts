import "server-only";
import { PlacesError } from "./schemas";

export type PlacesConfig = {
  apiKey: string;
  enabled: boolean;
  costApproved: boolean;
  termsUrl: string;
  privacyUrl: string;
  controlSecret: string;
};
export function placesConfig(): PlacesConfig {
  return {
    apiKey: process.env.GOOGLE_PLACES_API_KEY?.trim() ?? "",
    enabled: process.env.GOOGLE_PLACES_ENABLED === "true",
    costApproved: process.env.GOOGLE_PLACES_COST_APPROVED === "true",
    termsUrl: process.env.GOOGLE_PLACES_TERMS_URL?.trim() ?? "",
    privacyUrl: process.env.GOOGLE_PLACES_PRIVACY_URL?.trim() ?? "",
    controlSecret: process.env.GOOGLE_PLACES_CONTROL_SECRET?.trim() ?? "",
  };
}
export function assertPlacesEnabled(config: PlacesConfig) {
  if (!config.apiKey)
    throw new PlacesError(
      "NOT_CONFIGURED",
      "A consulta ao Google ainda não foi configurada pelo administrador.",
    );
  if (!config.enabled || !config.costApproved)
    throw new PlacesError(
      "DISABLED",
      "Consultas ao Google desativadas até a aprovação dos custos e da configuração.",
    );
  for (const value of [config.termsUrl, config.privacyUrl]) {
    try {
      const url = new URL(value);
      if (url.protocol !== "https:" || url.username || url.password)
        throw new Error();
    } catch {
      throw new PlacesError(
        "DISABLED",
        "Consulta indisponível até a configuração dos termos de uso e da política de privacidade da aplicação.",
      );
    }
  }
  if (config.controlSecret.length < 32)
    throw new PlacesError(
      "LIMITER_REQUIRED",
      "Consultas indisponíveis: configure o controle compartilhado de consumo antes da ativação.",
    );
}
export function publicPlacesAvailability() {
  try {
    const config = placesConfig();
    assertPlacesEnabled(config);
    return {
      enabled: true,
      message:
        "Consulta sob demanda. Confirme a correspondência antes de consultar os detalhes.",
      termsUrl: config.termsUrl,
      privacyUrl: config.privacyUrl,
    };
  } catch (error) {
    return {
      enabled: false,
      message:
        error instanceof PlacesError
          ? error.message
          : "Consulta temporariamente indisponível.",
      termsUrl: null,
      privacyUrl: null,
    };
  }
}
