import Link from "next/link";
import { GlassPanel } from "@/components/ui/glass-surface";
import { GlassButton } from "@/components/ui/glass-button";
export default function DiagnosticNotFound() {
  return (
    <GlassPanel className="dd-empty">
      <h1>Diagnóstico indisponível</h1>
      <p>
        O registro não foi encontrado para esta empresa ou você não tem acesso a
        ele.
      </p>
      <GlassButton asChild variant="outline">
        <Link href="/diagnostico-digital">Voltar aos diagnósticos</Link>
      </GlassButton>
    </GlassPanel>
  );
}
