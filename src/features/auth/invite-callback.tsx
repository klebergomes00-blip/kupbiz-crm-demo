"use client";
import Link from "next/link";
import { useActionState, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { transferInvite } from "./invite-session-actions";
import { invalidInvite, parseInviteFragment } from "./invite-session";

export function InviteCallback({
  fallbackToDashboard = false,
}: {
  fallbackToDashboard?: boolean;
}) {
  const captured = useRef(false);
  const [fragment, setFragment] = useState<ReturnType<
    typeof parseInviteFragment
  > | null>(null);
  const [state, action, pending] = useActionState(transferInvite, {
    error: "",
  });
  useEffect(() => {
    if (captured.current) return;
    captured.current = true;
    const result = parseInviteFragment(window.location.hash);
    // Remover tokens e erros da barra/histórico antes de qualquer chamada ao Auth.
    window.history.replaceState(null, "", window.location.pathname);
    if (result.kind === "empty" && fallbackToDashboard) {
      window.location.replace("/dashboard");
      return;
    }
    queueMicrotask(() => setFragment(result));
  }, [fallbackToDashboard]);
  return (
    <main className="auth-page">
      <section className="panel auth-card">
        <h1>Aceitar convite</h1>
        {!fragment ? (
          <p role="status">Preparando acesso…</p>
        ) : fragment.kind === "invite" ? (
          <>
            <p>
              Verifique a conta do convite antes de continuar. A confirmação
              substituirá a sessão deste navegador.
            </p>
            <form action={action} className="login-form">
              <input
                type="hidden"
                name="access_token"
                value={fragment.tokens.access_token}
              />
              <input
                type="hidden"
                name="refresh_token"
                value={fragment.tokens.refresh_token}
              />
              {state.email && (
                <>
                  <p>
                    Continuar como <strong>{state.email}</strong>?
                  </p>
                  <input type="hidden" name="email" value={state.email} />
                </>
              )}
              <p role="alert">{state.error}</p>
              <Button
                name="stage"
                value={state.email ? "confirm" : "inspect"}
                disabled={pending}
              >
                {pending
                  ? "Verificando…"
                  : state.email
                    ? "Confirmar esta conta"
                    : "Verificar convite"}
              </Button>
            </form>
            <p>
              Confirmar sua identidade não concede acesso aos dados da agência.
            </p>
          </>
        ) : (
          <p role="alert">
            {fragment.kind === "error"
              ? invalidInvite
              : "Abra o link completo recebido por e-mail para continuar."}
          </p>
        )}
        <Link href="/login" prefetch={false} className="demo-link">
          Cancelar e ir para o login
        </Link>
        <noscript>
          Ative o JavaScript para concluir o convite padrão do Supabase.
        </noscript>
      </section>
    </main>
  );
}
