"use server";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { requireUser } from "./access";
import { confirmedInvite } from "./invite-session";
export async function confirmIdentity(
  _state: { error: string },
  form: FormData,
) {
  const token = String(form.get("token_hash") ?? "");
  if (!isSupabaseConfigured() || !/^[a-f0-9]{64}$/.test(token))
    return { error: "Link inválido ou integração não configurada." };
  const supabase = await createClient();
  const { error } = await supabase.auth.verifyOtp({
    token_hash: token,
    type: "invite",
  });
  if (error)
    return {
      error: "Convite de identidade inválido, expirado ou já utilizado.",
    };
  redirect("/definir-senha");
}
export async function setInitialPassword(
  _state: { error: string },
  form: FormData,
) {
  const { supabase, user } = await requireUser();
  if (!confirmedInvite(user))
    return {
      error:
        "É necessária uma identidade convidada e confirmada para definir a senha inicial.",
    };
  const password = String(form.get("password") ?? "");
  if (
    password.length < 12 ||
    password.length > 128 ||
    password !== form.get("confirmation")
  )
    return {
      error: "As senhas devem coincidir e conter de 12 a 128 caracteres.",
    };
  const { error } = await supabase.auth.updateUser({ password });
  if (error)
    return {
      error:
        "Não foi possível definir a senha. Verifique as regras do projeto.",
    };
  redirect("/acesso");
}
