"use client";
import Link from "next/link";
import { GlassPanel } from "@/components/ui/glass-surface";
import { GlassButton } from "@/components/ui/glass-button";
export default function DiagnosticsError({ reset }: { reset: () => void }) {
  return (
    <GlassPanel className="dd-empty" role="alert">
      <h2>Não foi possível carregar o diagnóstico</h2>
      <p>
        Se sua sessão expirou, entre novamente. Nenhuma operação será reenviada
        automaticamente.
      </p>
      <div className="dd-actions">
        <GlassButton type="button" onClick={reset}>
          Recarregar consulta
        </GlassButton>
        <GlassButton asChild variant="outline">
          <Link href="/login">Ir para o login</Link>
        </GlassButton>
      </div>
    </GlassPanel>
  );
}
