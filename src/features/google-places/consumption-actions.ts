"use server";
import { requireMembership } from "@/features/auth/access";
import { placesConfig } from "./config";
import { sharedPlacesControl } from "./consumption-repository";
import {
  reconciliationSchema,
  usageConfigurationSchema,
} from "./consumption-schemas";
import { PlacesError } from "./schemas";
import { revalidatePath } from "next/cache";
export async function updatePlacesLimits(raw: unknown) {
  const access = await requireMembership("configuracoes");
  const parsed = usageConfigurationSchema.safeParse(raw);
  if (!parsed.success)
    return {
      success: false,
      message:
        "Revise os limites: use números inteiros não negativos e um mês válido.",
    };
  try {
    await sharedPlacesControl(
      access.supabase,
      access.organizationId,
      placesConfig().controlSecret,
    ).configure(parsed.data);
    revalidatePath("/configuracoes/google-places");
    return {
      success: true,
      message: "Limites atualizados. A configuração não ativa a integração.",
    };
  } catch (error) {
    return {
      success: false,
      message:
        error instanceof PlacesError
          ? error.message
          : "Não foi possível confirmar a alteração. Recarregue antes de tentar novamente.",
    };
  }
}

export async function reconcilePlacesConsumption(raw: unknown) {
  const access = await requireMembership("configuracoes");
  const parsed = reconciliationSchema.safeParse(raw);
  if (!parsed.success)
    return {
      success: false,
      message:
        "Revise a cobertura, os contadores externos e a data de conferência.",
    };
  try {
    await sharedPlacesControl(
      access.supabase,
      access.organizationId,
      placesConfig().controlSecret,
    ).reconcile(parsed.data);
    revalidatePath("/configuracoes/google-places");
    return {
      success: true,
      message: "Reconciliação registrada. Esta ação não ativa a integração.",
    };
  } catch (error) {
    return {
      success: false,
      message:
        error instanceof PlacesError
          ? error.message
          : "Não foi possível confirmar a reconciliação. Recarregue a página.",
    };
  }
}
