"use server";
import { requireMembership } from "@/features/auth/access";
import { leadRepository } from "@/features/leads/repository";
import { placesConfig } from "./config";
import { sharedPlacesControl } from "./consumption-repository";
import { googlePlacesProvider } from "./provider";
import { executePlacesQuery } from "./service";

async function context() {
  // Redirects de login/permissão mantêm o comportamento SSR existente.
  const access = await requireMembership("leads");
  return {
    userId: access.user.id,
    organizationId: access.organizationId,
    role: access.role,
    company: leadRepository(access.supabase, access.organizationId).company,
    supabase: access.supabase,
  };
}
export async function searchGooglePlaces(input: unknown) {
  const access = await context();
  const config = placesConfig();
  return executePlacesQuery(access, input, "search", {
    config,
    control: sharedPlacesControl(
      access.supabase,
      access.organizationId,
      config.controlSecret,
    ),
    provider: googlePlacesProvider(config),
  });
}
export async function getGooglePlaceDetails(input: unknown) {
  const access = await context();
  const config = placesConfig();
  return executePlacesQuery(access, input, "details", {
    config,
    control: sharedPlacesControl(
      access.supabase,
      access.organizationId,
      config.controlSecret,
    ),
    provider: googlePlacesProvider(config),
  });
}
