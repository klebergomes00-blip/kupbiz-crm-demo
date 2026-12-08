import { roleLabels, type Role } from "../auth/permissions";
import type { Assignee } from "./types";

export function assigneeLabel(
  member?: Pick<Assignee, "full_name" | "role"> | null,
) {
  const name = member?.full_name?.trim() || "Usuário sem nome";
  const role = roleLabels[member?.role as Role] || "Perfil não informado";
  return `${name} (${role})`;
}
export function assigneeOptions(
  members: Assignee[],
  preservedOwner?: string | null,
) {
  return members
    .filter((m) => m.active || m.user_id === preservedOwner)
    .map((m) => ({
      value: m.user_id,
      label: `${assigneeLabel(m)}${m.active ? "" : " · Inativo (atribuição anterior)"}`,
    }));
}
export function defaultAssignee(members: Assignee[], currentUserId: string) {
  return members.some(
    (m) =>
      m.user_id === currentUserId &&
      m.active &&
      ["administrador", "gestor", "comercial"].includes(m.role),
  )
    ? currentUserId
    : "";
}
