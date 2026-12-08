"use server";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { requireMembership, requireUser } from "./access";
import { roles, type Role } from "./permissions";

export type TeamState = { message: string; token?: string };
export async function createInvitation(
  _state: TeamState,
  form: FormData,
): Promise<TeamState> {
  const { supabase, organizationId, role } = await requireMembership();
  if (role !== "administrador")
    return { message: "Somente administradores podem convidar." };
  const email = String(form.get("email") ?? "")
    .trim()
    .toLowerCase();
  const invitedRole = String(form.get("role") ?? "") as Role;
  if (
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
    email.length > 254 ||
    !roles.includes(invitedRole)
  )
    return { message: "Informe e-mail e perfil válidos." };
  const { data, error } = await supabase.rpc("create_invitation", {
    org: organizationId,
    invited_email: email,
    invited_role: invitedRole,
  });
  if (error)
    return {
      message: "Não foi possível gerar o convite. Verifique seu acesso.",
    };
  return {
    message:
      "Convite válido por 48 horas. Compartilhe o código em canal privado. Nenhum e-mail foi enviado.",
    token: data as string,
  };
}
export async function acceptInvitation(
  _state: TeamState,
  form: FormData,
): Promise<TeamState> {
  const { supabase } = await requireUser();
  const token = String(form.get("token") ?? "").trim();
  if (!/^[a-f0-9]{64}$/.test(token)) return { message: "Código inválido." };
  const { data, error } = await supabase.rpc("accept_invitation", { token });
  if (error)
    return {
      message:
        "Convite inválido, expirado, já usado ou destinado a outro e-mail. Membros existentes devem solicitar alteração ao administrador.",
    };
  (await cookies()).set("organization_id", data as string, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
  });
  redirect("/dashboard");
}
export async function changeMember(
  org: string,
  userId: string,
  newRole: Role,
  active: boolean,
) {
  const { supabase, organizationId, role } = await requireMembership();
  if (
    organizationId !== org ||
    role !== "administrador" ||
    !roles.includes(newRole) ||
    typeof active !== "boolean"
  )
    throw new Error("Acesso negado.");
  const { error } = await supabase.rpc("change_member", {
    org,
    target_user: userId,
    new_role: newRole,
    is_active: active,
  });
  if (error)
    throw new Error(
      "Não foi possível alterar o membro. Verifique o último administrador.",
    );
}
export async function revokeInvitation(invitation: string) {
  const { supabase, organizationId, role } = await requireMembership();
  if (role !== "administrador") throw new Error("Acesso negado.");
  const { error } = await supabase.rpc("revoke_invitation", {
    org: organizationId,
    invitation,
  });
  if (error) throw new Error("Não foi possível revogar o convite.");
}
