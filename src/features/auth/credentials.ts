type PasswordAuth = {
  signInWithPassword(input: {
    email: string;
    password: string;
  }): Promise<{ error: unknown }>;
  signOut(input: { scope: "local" }): Promise<{ error: unknown }>;
};
export async function authenticate(
  auth: PasswordAuth,
  email: unknown,
  password: unknown,
) {
  if (
    typeof email !== "string" ||
    typeof password !== "string" ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) ||
    email.length > 254 ||
    password.length < 1 ||
    password.length > 4096
  )
    return "Informe um e-mail e uma senha válidos.";
  try {
    const { error } = await auth.signInWithPassword({
      email: email.trim(),
      password,
    });
    return error
      ? "Não foi possível entrar. Verifique suas credenciais e tente novamente."
      : null;
  } catch {
    return "Não foi possível conectar. Tente novamente mais tarde.";
  }
}
export async function endSession(auth: PasswordAuth) {
  const { error } = await auth.signOut({ scope: "local" });
  if (error)
    throw new Error("Não foi possível encerrar a sessão. Tente novamente.");
}
