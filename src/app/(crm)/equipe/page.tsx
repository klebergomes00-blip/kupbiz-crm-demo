import { requireMembership } from "@/features/auth/access";
import { InvitationForm } from "@/features/auth/invitation-form";
import { roleLabels, type Role } from "@/features/auth/permissions";
export default async function TeamPage() {
  const { supabase, organizationId, role } = await requireMembership("equipe");
  const { data, error } = await supabase
    .from("organization_members")
    .select("user_id,role,active")
    .eq("organization_id", organizationId);
  if (error) throw new Error("Não foi possível listar os membros.");
  return (
    <>
      <div className="page-heading">
        <div>
          <p className="eyebrow">CONTROLE DE ACESSO</p>
          <h1>Equipe</h1>
          <p>
            Associações reais da organização. Os demais recursos do módulo estão
            pendentes.
          </p>
        </div>
      </div>
      <section className="panel p-6">
        <h2>Membros</h2>
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Identificador</th>
                <th>Perfil</th>
                <th>Estado</th>
              </tr>
            </thead>
            <tbody>
              {data.map((m) => (
                <tr key={m.user_id}>
                  <td>{m.user_id}</td>
                  <td>{roleLabels[m.role as Role]}</td>
                  <td>{m.active ? "Ativo" : "Inativo"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {role === "administrador" && (
          <>
            <h2 className="mt-6">Convidar colaborador</h2>
            <p>
              O colaborador precisa de uma conta confirmada no Supabase. O
              código concede associação apenas ao e-mail informado.
            </p>
            <InvitationForm create />
          </>
        )}
      </section>
    </>
  );
}
