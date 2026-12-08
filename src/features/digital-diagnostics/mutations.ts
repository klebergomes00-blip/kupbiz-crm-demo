import { z } from "zod";
import { mutationSchema, diagnosticValidationMessage } from "./schemas";
import { safeDiagnosticError } from "./errors";
import type { DiagnosticRepository } from "./repository";
import type { DiagnosticState } from "./types";

type Context = { role: string; repo: DiagnosticRepository };
export async function executeDiagnosticMutation(
  provideContext: () => Promise<Context>,
  raw: unknown,
): Promise<DiagnosticState> {
  // A identidade é renovada a cada chamada. Redirects de autenticação permanecem intactos.
  const { role, repo } = await provideContext();
  if (!["administrador", "gestor", "comercial"].includes(role))
    return {
      success: false,
      code: "FORBIDDEN",
      message: "Você não tem acesso ao Diagnóstico Digital.",
    };
  try {
    const input = mutationSchema.parse(raw);
    if (input.action === "archive" && role === "comercial")
      return {
        success: false,
        code: "FORBIDDEN",
        message: "Somente Administrador e Gestor podem arquivar diagnósticos.",
      };
    const result =
      input.action === "create"
        ? await repo.create(input.company_id, input.payload)
        : input.action === "save"
          ? await repo.save(
              input.company_id,
              input.id,
              input.row_version,
              input.payload,
            )
          : input.action === "finalize"
            ? await repo.finalize(
                input.company_id,
                input.id,
                input.row_version,
                input.payload,
              )
            : await repo.archive(
                input.company_id,
                input.id,
                input.row_version,
                input.payload,
              );
    const messages = {
      create: "Diagnóstico criado como rascunho.",
      save: "Rascunho salvo com sucesso.",
      finalize: "Diagnóstico finalizado com a pontuação oficial do banco.",
      archive: "Diagnóstico arquivado com sucesso.",
    };
    return {
      success: true,
      company_id: input.company_id,
      result,
      message: messages[input.action],
    };
  } catch (error) {
    if (error instanceof z.ZodError) {
      const fields: Record<string, string[]> = {};
      for (const issue of error.issues) {
        const key = issue.path.join(".") || "payload";
        (fields[key] ??= []).push(diagnosticValidationMessage(issue));
      }
      return {
        success: false,
        code: "VALIDATION",
        message: "Revise os campos indicados.",
        fields,
      };
    }
    const safe = safeDiagnosticError(error);
    return { success: false, code: safe.code, message: safe.message };
  }
}
