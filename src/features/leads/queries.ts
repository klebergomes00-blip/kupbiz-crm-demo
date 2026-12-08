import "server-only";
import { requireMembership } from "@/features/auth/access";
import { leadRepository } from "./repository";
export async function leadContext() {
  const context = await requireMembership("leads");
  return {
    ...context,
    repo: leadRepository(context.supabase, context.organizationId),
  };
}
