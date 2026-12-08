"use client";
import { GlassButton } from "@/components/ui/glass-button";
export default function LeadsError({ reset }: { reset: () => void }) {
  return (
    <section className="panel leads-notice" role="alert">
      <h2>Não foi possível carregar os leads</h2>
      <p>
        Sua sessão pode ter expirado ou os dados estão temporariamente
        indisponíveis.
      </p>
      <GlassButton onClick={reset}>Tentar novamente</GlassButton>
    </section>
  );
}
