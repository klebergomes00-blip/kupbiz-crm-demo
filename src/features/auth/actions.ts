"use server";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { authenticate, endSession } from "./credentials";
import { cookies } from "next/headers";
export type LoginState = { error: string };
export async function signIn(
  _previous: LoginState,
  form: FormData,
): Promise<LoginState> {
  if (!isSupabaseConfigured())
    return { error: "O Supabase ainda não foi configurado." };
  try {
    const supabase = await createClient();
    const error = await authenticate(
      supabase.auth,
      form.get("email"),
      form.get("password"),
    );
    if (error) return { error };
  } catch {
    return { error: "Não foi possível conectar. Tente novamente mais tarde." };
  }
  redirect("/dashboard");
}
export async function signOut() {
  const supabase = await createClient();
  await endSession(supabase.auth);
  (await cookies()).delete("organization_id");
  redirect("/login");
}
