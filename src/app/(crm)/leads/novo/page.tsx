import { GlassPanel } from "@/components/ui/glass-surface";
import { LeadsHeading, Unavailable } from "@/features/leads/components";
import { LeadForm } from "@/features/leads/forms";
import { leadContext } from "@/features/leads/queries";
import { LeadError } from "@/features/leads/schemas";
import Link from "next/link";
import { assigneeOptions, defaultAssignee } from "@/features/leads/assignees";
export const metadata = { title: "Novo lead | K. Up Biz CRM" };
export default async function NewLeadPage() {
  const { repo, user } = await leadContext();
  let owners;
  try {
    owners = await repo.assignees();
  } catch (error) {
    return (
      <>
        <LeadsHeading title="Cadastrar empresa" back />
        <Unavailable
          message={error instanceof LeadError ? error.message : undefined}
        />
      </>
    );
  }
  return (
    <>
      <LeadsHeading
        title="Cadastrar empresa"
        description="Cadastre uma empresa real. O contato inicial é opcional."
        back
      />
      <GlassPanel className="lead-form-panel">
        {owners.some((m) => m.user_id === user.id && !m.full_name?.trim()) && (
          <p className="setup-notice" role="status">
            Seu perfil ainda não tem um nome.{" "}
            <Link className="text-link" href="/perfil">
              Atualizar meu nome
            </Link>
          </p>
        )}
        <LeadForm
          intent="company-create"
          defaults={{ owner_id: defaultAssignee(owners, user.id) }}
          assignees={assigneeOptions(owners)}
          label="Cadastrar empresa"
        />
      </GlassPanel>
    </>
  );
}
