"use server";
import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { getSupabaseConfig } from "@/lib/supabase/config";
import {
  establishInviteSession,
  inspectInvite,
  invalidInvite,
} from "./invite-session";

export type InviteState = { error: string; email?: string };
export async function transferInvite(
  _state: InviteState,
  form: FormData,
): Promise<InviteState> {
  const config = getSupabaseConfig();
  if (!config)
    return { error: "A integração com Supabase ainda não está configurada." };
  const tokens = {
    access_token: form.get("access_token"),
    refresh_token: form.get("refresh_token"),
  };
  const store = await cookies();
  const pending = new Map<string, { value: string; options: CookieOptions }>();
  const supabase = createServerClient(config.url, config.key, {
    cookies: {
      getAll: () => store.getAll(),
      setAll(values) {
        for (const { name, value, options } of values)
          pending.set(name, { value, options });
      },
    },
  });
  if (form.get("stage") !== "confirm") {
    const identity = await inspectInvite(supabase.auth, tokens);
    return identity
      ? { error: "", email: identity.email }
      : { error: invalidInvite };
  }
  const email = String(form.get("email") ?? "");
  if (!(await establishInviteSession(supabase.auth, tokens, email)))
    return { error: invalidInvite };
  for (const [name, { value, options }] of pending)
    store.set(name, value, options);
  store.delete("organization_id");
  redirect("/definir-senha");
}
