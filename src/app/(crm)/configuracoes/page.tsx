import Link from "next/link";
import { requireMembership } from "@/features/auth/access";
import { GlassPanel } from "@/components/ui/glass-surface";
import { GlassButton } from "@/components/ui/glass-button";
import { LeadsHeading } from "@/features/leads/components";
export default async function SettingsPage() {
  await requireMembership("configuracoes");
  return (
    <div className="leads-page">
      <LeadsHeading
        title="Configurações"
        description="Administração da organização"
      />
      <GlassPanel variant="solid">
        <h2>Google Places</h2>
        <p>Consumo compartilhado, limites e estimativa de franquia gratuita.</p>
        <GlassButton asChild>
          <Link href="/configuracoes/google-places">Administrar consumo</Link>
        </GlassButton>
      </GlassPanel>
      <p className="gp-hint">
        As demais configurações planejadas ainda não foram implementadas.
      </p>
    </div>
  );
}
