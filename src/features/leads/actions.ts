"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { leadContext } from "./queries";
import { executeLeadMutation } from "./mutations";
import { idSchema } from "./schemas";
import type { LeadState } from "./types";
export async function saveLead(
  _previous: LeadState,
  form: FormData,
): Promise<LeadState> {
  const result = await executeLeadMutation(leadContext, form);
  if (result.success) {
    revalidatePath("/leads");
    const companyId = idSchema.safeParse(
      form.get("company_id") || form.get("id"),
    );
    if (companyId.success) {
      revalidatePath(`/leads/${companyId.data}`);
      revalidatePath(`/leads/${companyId.data}/editar`);
    }
    if (result.destination) redirect(result.destination);
  }
  return result;
}
