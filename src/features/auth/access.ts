import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { canAccessModule, type Role } from "./permissions";

export async function requireUser() {
  if (!isSupabaseConfigured()) redirect("/login");
  const supabase = await createClient();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();
  if (error || !user) redirect("/login");
  return { supabase, user };
}
export async function requireMembership(module?: string) {
  const { supabase, user } = await requireUser();
  const { data, error } = await supabase
    .from("organization_members")
    .select("organization_id,role")
    .eq("user_id", user.id)
    .eq("active", true)
    .order("created_at");
  if (error)
    throw new Error(
      "Não foi possível verificar seu acesso. Confirme as migrações do banco.",
    );
  const requested = (await cookies()).get("organization_id")?.value;
  const membership =
    data?.find((m) => m.organization_id === requested) ?? data?.[0];
  if (!membership) redirect("/acesso");
  const role = membership.role as Role;
  if (module && !canAccessModule(role, module))
    redirect("/acesso?motivo=permissao");
  return {
    supabase,
    user,
    organizationId: membership.organization_id as string,
    role,
  };
}
