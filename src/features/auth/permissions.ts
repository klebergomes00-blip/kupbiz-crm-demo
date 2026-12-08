export const roles = [
  "administrador",
  "gestor",
  "comercial",
  "operacional",
] as const;
export type Role = (typeof roles)[number];
export const roleLabels: Record<Role, string> = {
  administrador: "Administrador",
  gestor: "Gestor",
  comercial: "Comercial",
  operacional: "Operacional",
};
export function canAccessModule(role: Role, module: string) {
  if (module === "configuracoes") return role === "administrador";
  if (["financeiro", "equipe", "relatorios", "automacoes"].includes(module))
    return ["administrador", "gestor"].includes(role);
  if (
    [
      "leads",
      "diagnostico-digital",
      "pipeline",
      "comunicacao",
      "propostas",
      "clientes-contratos",
    ].includes(module)
  )
    return role !== "operacional";
  return [
    "dashboard",
    "agenda",
    "projetos",
    "inteligencia-artificial",
  ].includes(module);
}
