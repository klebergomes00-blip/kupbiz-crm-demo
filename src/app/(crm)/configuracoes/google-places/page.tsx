import { requireMembership } from "@/features/auth/access";
import { placesConfig } from "@/features/google-places/config";
import { sharedPlacesControl } from "@/features/google-places/consumption-repository";
import { ConsumptionPanel } from "@/features/google-places/consumption-panel";
import { PlacesError } from "@/features/google-places/schemas";
import { LeadsHeading } from "@/features/leads/components";
import Link from "next/link";
export default async function PlacesConsumptionPage() {
  const access = await requireMembership("configuracoes");
  const config = placesConfig();
  let report, message;
  let pendingConfiguration = false;
  if (config.controlSecret.length < 32) {
    pendingConfiguration = true;
    message =
      "A inicialização da conta e a configuração do servidor precisam ser concluídas pelo responsável autorizado. Nenhuma consulta Google é realizada nesta página.";
  } else {
    try {
      report = await sharedPlacesControl(
        access.supabase,
        access.organizationId,
        config.controlSecret,
      ).report();
    } catch (error) {
      pendingConfiguration =
        error instanceof PlacesError &&
        (error.code === "FORBIDDEN" || error.code === "LIMITER_REQUIRED");
      message = pendingConfiguration
        ? "Não foi possível autorizar o controle de consumo. Verifique a inicialização da conta e a configuração do servidor. Nenhuma consulta Google foi realizada."
        : error instanceof PlacesError
          ? error.message
          : "Não foi possível ler o consumo.";
    }
  }
  return (
    <div className="leads-page">
      <LeadsHeading
        title="Consumo Google Places"
        description="Reservas preventivas, franquias estimadas e limites administrativos."
      />
      <Link href="/configuracoes">Voltar às configurações</Link>
      {report ? (
        <ConsumptionPanel report={report} />
      ) : (
        <section className="gp-notice" role="status">
          <h2>
            {pendingConfiguration
              ? "Configuração pendente"
              : "Consumo indisponível"}
          </h2>
          <p>{message}</p>
        </section>
      )}
    </div>
  );
}
