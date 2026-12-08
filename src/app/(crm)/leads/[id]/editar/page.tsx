import { notFound } from "next/navigation";
import { GlassPanel } from "@/components/ui/glass-surface";
import { LeadsHeading, Unavailable } from "@/features/leads/components";
import { LeadForm } from "@/features/leads/forms";
import { leadContext } from "@/features/leads/queries";
import { idSchema, LeadError } from "@/features/leads/schemas";
import { assigneeOptions } from "@/features/leads/assignees";
export default async function EditLeadPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { repo } = await leadContext();
  const { id } = await params;
  if (!idSchema.safeParse(id).success) notFound();
  let company, owners;
  try {
    [company, owners] = await Promise.all([repo.company(id), repo.assignees()]);
  } catch (error) {
    return (
      <>
        <LeadsHeading title="Editar empresa" back />
        <Unavailable
          message={error instanceof LeadError ? error.message : undefined}
        />
      </>
    );
  }
  if (!company) notFound();
  return (
    <>
      <LeadsHeading
        title="Editar empresa"
        description="Alterações simultâneas são protegidas por controle de versão."
        back
      />
      <GlassPanel className="lead-form-panel">
        <LeadForm
          intent="company-update"
          defaults={company}
          hidden={{ id, row_version: company.row_version }}
          assignees={assigneeOptions(owners, company.owner_id)}
          label="Salvar alterações"
        />
      </GlassPanel>
    </>
  );
}
