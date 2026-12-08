"use server";
import { revalidatePath } from "next/cache";
import { diagnosticContext } from "./queries";
import { executeDiagnosticMutation } from "./mutations";
import type { DiagnosticMutation } from "./schemas";
import type { DiagnosticState } from "./types";

export async function mutateDiagnostic(
  input: DiagnosticMutation,
): Promise<DiagnosticState> {
  const result = await executeDiagnosticMutation(diagnosticContext, input);
  if (result.success) {
    revalidatePath("/diagnostico-digital");
    revalidatePath(`/leads/${result.company_id}`);
    revalidatePath(`/diagnostico-digital/${result.result.id}`);
  }
  return result;
}
