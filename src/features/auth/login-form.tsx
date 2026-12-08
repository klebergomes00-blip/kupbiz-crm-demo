"use client";
import { useActionState, useState } from "react";
import {
  Eye,
  EyeOff,
  ArrowRight,
  LoaderCircle,
  Mail,
  LockKeyhole,
} from "lucide-react";
import { signIn } from "./actions";
import { GlassButton } from "@/components/ui/glass-button";
import { GlassInput } from "@/components/ui/glass-input";
export function LoginForm({ configured }: { configured: boolean }) {
  const [state, action, pending] = useActionState(signIn, { error: "" });
  const [visible, setVisible] = useState(false);
  return (
    <form action={action} className="login-form">
      <label htmlFor="email">E-mail profissional</label>
      <div className="input-with-icon">
        <Mail size={17} aria-hidden="true" />
        <GlassInput
          id="email"
          type="email"
          name="email"
          placeholder="voce@suaagencia.com.br"
          autoComplete="username"
          maxLength={254}
          required
          disabled={!configured}
          aria-invalid={Boolean(state.error)}
          aria-describedby={state.error ? "login-error" : undefined}
        />
      </div>
      <label htmlFor="password">Senha</label>
      <div className="input-with-icon password-field">
        <LockKeyhole size={17} aria-hidden="true" />
        <GlassInput
          id="password"
          name="password"
          type={visible ? "text" : "password"}
          placeholder="Sua senha de acesso"
          autoComplete="current-password"
          required
          maxLength={4096}
          disabled={!configured}
          aria-invalid={Boolean(state.error)}
          aria-describedby={state.error ? "login-error" : undefined}
        />
        <button
          type="button"
          className="password-toggle"
          disabled={!configured}
          aria-label={visible ? "Ocultar senha" : "Mostrar senha"}
          aria-pressed={visible}
          onClick={() => setVisible(!visible)}
        >
          {visible ? <EyeOff size={17} /> : <Eye size={17} />}
        </button>
      </div>
      {state.error && (
        <p id="login-error" role="alert" className="form-error">
          {state.error}
        </p>
      )}
      <GlassButton
        type="submit"
        disabled={!configured || pending}
        className="login-submit"
      >
        {pending ? (
          <>
            <LoaderCircle size={17} className="loading-spinner" /> Entrando…
          </>
        ) : (
          <>
            Entrar no workspace <ArrowRight size={17} />
          </>
        )}
      </GlassButton>
    </form>
  );
}
