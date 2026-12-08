import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
export type ProfileState = { message: string; success?: boolean };
export const profileNameSchema = z.object({
  full_name: z
    .string()
    .trim()
    .min(1, "Informe seu nome.")
    .max(160, "Use até 160 caracteres.")
    .refine(
      (v) => !/[\u0000-\u001f\u007f]/.test(v),
      "Não use caracteres de controle.",
    ),
  expected_full_name: z.string().max(160),
});
// userId vem exclusivamente da identidade autenticada, nunca de FormData.
export async function updateOwnName(
  db: SupabaseClient,
  userId: string,
  input: unknown,
): Promise<ProfileState> {
  const parsed = profileNameSchema.safeParse(input);
  if (!parsed.success)
    return {
      message:
        "Informe um nome válido, de 1 a 160 caracteres, sem caracteres de controle.",
    };
  try {
    const { data, error } = await db
      .from("profiles")
      .update({ full_name: parsed.data.full_name })
      .eq("id", userId)
      .eq("full_name", parsed.data.expected_full_name)
      .select("id")
      .maybeSingle();
    if (error)
      return {
        message:
          "Não foi possível atualizar seu nome. Verifique sua sessão e tente novamente.",
      };
    if (!data)
      return {
        message:
          "Seu perfil está indisponível ou foi atualizado. Recarregue a página antes de tentar novamente.",
      };
    return { message: "Seu nome foi atualizado com sucesso.", success: true };
  } catch {
    return {
      message:
        "Não foi possível atualizar seu nome. Tente novamente mais tarde.",
    };
  }
}
