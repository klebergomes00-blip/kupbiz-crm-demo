"use server";
import { revalidatePath } from "next/cache";
import { requireUser } from "@/features/auth/access";
import { updateOwnName, type ProfileState } from "./profile";
export async function saveProfileName(
  _previous: ProfileState,
  form: FormData,
): Promise<ProfileState> {
  const { supabase, user } = await requireUser();
  const result = await updateOwnName(
    supabase,
    user.id,
    Object.fromEntries(form),
  );
  if (result.success) {
    revalidatePath("/perfil");
    revalidatePath("/leads");
    revalidatePath("/leads/novo");
    revalidatePath("/leads/[id]", "page");
    revalidatePath("/leads/[id]/editar", "page");
  }
  return result;
}
