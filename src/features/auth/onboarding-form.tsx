"use client";
import { useActionState } from "react";
import { confirmIdentity, setInitialPassword } from "./onboarding-actions";
import { Button } from "@/components/ui/button";
export function OnboardingForm({ token }: { token?: string }) {
  const [state, action, pending] = useActionState(
    token !== undefined ? confirmIdentity : setInitialPassword,
    { error: "" },
  );
  return (
    <form action={action} className="login-form">
      {token !== undefined ? (
        <input type="hidden" name="token_hash" value={token} />
      ) : (
        <>
          <label htmlFor="new-password">Nova senha</label>
          <input
            id="new-password"
            type="password"
            name="password"
            autoComplete="new-password"
            minLength={12}
            maxLength={128}
            required
          />
          <label htmlFor="confirmation">Confirmar senha</label>
          <input
            id="confirmation"
            type="password"
            name="confirmation"
            autoComplete="new-password"
            minLength={12}
            maxLength={128}
            required
          />
        </>
      )}
      <p role="alert">{state.error}</p>
      <Button disabled={pending}>
        {pending
          ? "Processando…"
          : token !== undefined
            ? "Confirmar meu acesso"
            : "Salvar senha"}
      </Button>
    </form>
  );
}
