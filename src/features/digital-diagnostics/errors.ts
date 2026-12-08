export type DiagnosticErrorCode =
  | "VALIDATION"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "COMPANY_ARCHIVED"
  | "FINALIZED"
  | "ARCHIVED"
  | "CONFLICT"
  | "SESSION_EXPIRED"
  | "UNAVAILABLE"
  | "CONNECTION"
  | "UNEXPECTED";
export class DiagnosticError extends Error {
  constructor(
    public readonly code: DiagnosticErrorCode,
    message: string,
  ) {
    super(message);
  }
}
export function diagnosticDatabaseError(
  error: { code?: string; status?: number },
  operation: string,
): never {
  const code = /^(?:[0-9A-Z]{5}|PGRST\d{3})$/.test(error.code ?? "")
    ? error.code!
    : "UNKNOWN";
  // Somente código e nome fixo de operação. Nunca message/details/hint/payload/JWT.
  console.error("[digital-diagnostics] database_error", { operation, code });
  if (
    ["PGRST301", "PGRST302", "PGRST303", "28000", "28P01"].includes(code) ||
    error.status === 401
  )
    throw new DiagnosticError(
      "SESSION_EXPIRED",
      "Sua sessão expirou. Entre novamente para continuar.",
    );
  if (code === "42501" || error.status === 403)
    throw new DiagnosticError(
      "FORBIDDEN",
      "Você não tem permissão para esta operação.",
    );
  if (["40001", "40P01"].includes(code))
    throw new DiagnosticError(
      "CONFLICT",
      "O diagnóstico foi atualizado por outra requisição. Recarregue antes de tentar novamente.",
    );
  if (
    [
      "23502",
      "23503",
      "23505",
      "23514",
      "22023",
      "22007",
      "22008",
      "22P02",
      "22003",
    ].includes(code)
  )
    throw new DiagnosticError(
      "VALIDATION",
      "Revise as evidências, justificativas, vínculos e pendências do diagnóstico antes de salvar ou finalizar.",
    );
  if (
    ["42P01", "42703", "42883", "PGRST202", "PGRST204", "PGRST205"].includes(
      code,
    )
  )
    throw new DiagnosticError(
      "UNAVAILABLE",
      "O serviço de diagnósticos está indisponível. Solicite a verificação ao administrador.",
    );
  throw new DiagnosticError(
    "CONNECTION",
    "Não foi possível confirmar a operação. Verifique sua conexão e recarregue os dados antes de tentar novamente.",
  );
}
export function safeDiagnosticError(error: unknown): DiagnosticError {
  return error instanceof DiagnosticError
    ? error
    : new DiagnosticError(
        "UNEXPECTED",
        "Não foi possível confirmar a operação. Recarregue os dados antes de tentar novamente.",
      );
}
