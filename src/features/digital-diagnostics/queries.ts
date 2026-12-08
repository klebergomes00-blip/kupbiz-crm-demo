import "server-only";
import { requireMembership } from "@/features/auth/access";
import { diagnosticRepository } from "./repository";
import type { ListInput } from "./schemas";

export async function diagnosticContext() {
  // Mantém os redirects existentes para login/acesso. Não capturar esses sinais como falha de negócio.
  const context = await requireMembership("diagnostico-digital");
  return {
    ...context,
    repo: diagnosticRepository(context.supabase, {
      organizationId: context.organizationId,
      userId: context.user.id,
      role: context.role,
    }),
  };
}
export async function listCompanyDiagnostics(
  companyId: string,
  filters: ListInput = {},
) {
  return (await diagnosticContext()).repo.list(companyId, filters);
}
export async function getDiagnostic(companyId: string, id: string) {
  return (await diagnosticContext()).repo.detail(companyId, id);
}
export async function getDiagnosticCatalogue() {
  return (await diagnosticContext()).repo.catalogue();
}
export async function getDiagnosticHistory(companyId: string, page = 1) {
  return (await diagnosticContext()).repo.history(companyId, page);
}
export async function getPreviousDiagnostic(companyId: string, id: string) {
  return (await diagnosticContext()).repo.previous(companyId, id);
}
