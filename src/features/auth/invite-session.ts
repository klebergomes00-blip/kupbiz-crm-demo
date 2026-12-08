export type InviteTokens = { access_token: string; refresh_token: string };
type InviteUser = {
  id: string;
  email?: string;
  email_confirmed_at?: string;
  invited_at?: string;
};
export type InviteAuth = {
  getUser(
    jwt?: string,
  ): Promise<{ data: { user: InviteUser | null }; error: unknown }>;
  refreshSession(tokens: {
    refresh_token: string;
  }): Promise<{ data: { user: InviteUser | null }; error: unknown }>;
};
export const invalidInvite =
  "Convite inválido ou expirado. Solicite um novo convite ao administrador.";

export function validTokens(value: unknown): value is InviteTokens {
  if (!value || typeof value !== "object") return false;
  const tokens = value as Partial<InviteTokens>;
  return (
    typeof tokens.access_token === "string" &&
    tokens.access_token.length > 0 &&
    tokens.access_token.length <= 16384 &&
    typeof tokens.refresh_token === "string" &&
    tokens.refresh_token.length > 0 &&
    tokens.refresh_token.length <= 4096
  );
}

export function confirmedInvite(
  user: InviteUser | null,
): user is InviteUser & { email: string } {
  // São campos retornados pelo Auth, nunca user_metadata ou claims decodificados localmente.
  return Boolean(
    user?.id && user.email && user.email_confirmed_at && user.invited_at,
  );
}

export function parseInviteFragment(
  hash: string,
):
  | { kind: "empty" }
  | { kind: "error" }
  | { kind: "invite"; tokens: InviteTokens } {
  if (!hash || hash === "#") return { kind: "empty" };
  const params = new URLSearchParams(hash.replace(/^#/, ""));
  if (
    params.has("error") ||
    params.has("error_code") ||
    params.has("error_description")
  )
    return { kind: "error" };
  if (
    params.getAll("type").length !== 1 ||
    params.get("type") !== "invite" ||
    params.getAll("access_token").length !== 1 ||
    params.getAll("refresh_token").length !== 1
  )
    return { kind: "error" };
  const tokens = {
    access_token: params.get("access_token"),
    refresh_token: params.get("refresh_token"),
  };
  return validTokens(tokens) ? { kind: "invite", tokens } : { kind: "error" };
}

export async function inspectInvite(auth: InviteAuth, tokens: unknown) {
  if (!validTokens(tokens)) return null;
  try {
    const { data, error } = await auth.getUser(tokens.access_token);
    return !error && confirmedInvite(data.user) ? data.user : null;
  } catch {
    return null;
  }
}

export async function establishInviteSession(
  auth: InviteAuth,
  tokens: unknown,
  expectedEmail: string,
) {
  const identity = await inspectInvite(auth, tokens);
  if (!identity || identity.email !== expectedEmail || !validTokens(tokens))
    return false;
  // getUser(access_token) não modifica cookies. Só estabelecer sessão após confirmar identidade.
  try {
    // Validar também o refresh token, impedindo combinar access A com refresh B.
    // O cliente chamador mantém Set-Cookie em buffer até terminar a verificação.
    const installed = await auth.refreshSession({
      refresh_token: tokens.refresh_token,
    });
    if (installed.error || installed.data.user?.id !== identity.id)
      return false;
    // Revalidar no Auth após eventual refresh: não confiar no user do storage/setSession.
    const checked = await auth.getUser();
    return (
      !checked.error &&
      confirmedInvite(checked.data.user) &&
      checked.data.user.id === identity.id
    );
  } catch {
    return false;
  }
}
