"use client";
import { useActionState } from "react";
import {
  acceptInvitation,
  createInvitation,
  type TeamState,
} from "./team-actions";
import { roles, roleLabels } from "./permissions";
import { Button } from "@/components/ui/button";
export function InvitationForm({ create = false }: { create?: boolean }) {
  const [state, action, pending] = useActionState<TeamState, FormData>(
    create ? createInvitation : acceptInvitation,
    { message: "" },
  );
  return (
    <form action={action} className="login-form">
      {create ? (
        <>
          <label htmlFor="invite-email">E-mail do colaborador</label>
          <input
            id="invite-email"
            name="email"
            type="email"
            maxLength={254}
            required
          />
          <label htmlFor="invite-role">Perfil</label>
          <select id="invite-role" name="role" defaultValue="operacional">
            {roles.map((r) => (
              <option key={r} value={r}>
                {roleLabels[r]}
              </option>
            ))}
          </select>
        </>
      ) : (
        <>
          <label htmlFor="invite-token">Código do convite</label>
          <input
            id="invite-token"
            name="token"
            minLength={64}
            maxLength={64}
            autoComplete="off"
            required
          />
        </>
      )}
      <Button disabled={pending}>
        {pending
          ? "Processando…"
          : create
            ? "Gerar convite"
            : "Aceitar convite"}
      </Button>
      <p role="status">{state.message}</p>
      {state.token && (
        <output
          className="break-all rounded border p-3"
          aria-label="Código gerado"
        >
          {state.token}
        </output>
      )}
    </form>
  );
}
