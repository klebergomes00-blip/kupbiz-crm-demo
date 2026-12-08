"use client";
import { useActionState, useState } from "react";
import { GlassInput } from "@/components/ui/glass-input";
import { GlassButton } from "@/components/ui/glass-button";
import { saveProfileName } from "./actions";
import type { ProfileState } from "./profile";
export function ProfileNameForm({ fullName }: { fullName: string }) {
  const [name, setName] = useState(fullName);
  const [state, action, pending] = useActionState<ProfileState, FormData>(
    saveProfileName,
    { message: "" },
  );
  return (
    <form action={action} className="login-form">
      <input type="hidden" name="expected_full_name" value={fullName} />
      <label htmlFor="profile-full-name">Seu nome completo</label>
      <GlassInput
        id="profile-full-name"
        name="full_name"
        value={name}
        onChange={(e) => setName(e.target.value)}
        required
        maxLength={160}
        autoComplete="name"
        disabled={pending}
      />
      <p className="lead-meta">
        Ao salvar, apenas seu nome de exibição será atualizado. Seu acesso,
        e-mail e perfil de permissão permanecem os mesmos.
      </p>
      {state.message && (
        <p
          role={state.success ? "status" : "alert"}
          className={state.success ? "lead-success" : "form-error"}
        >
          {state.message}
        </p>
      )}
      <GlassButton type="submit" disabled={pending}>
        {pending ? "Salvando…" : "Salvar meu nome"}
      </GlassButton>
    </form>
  );
}
