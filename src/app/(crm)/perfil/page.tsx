import Link from "next/link";
import { requireUser } from "@/features/auth/access";
import { ProfileNameForm } from "@/features/profile/profile-name-form";
import { GlassPanel } from "@/components/ui/glass-surface";
import { SectionHeader } from "@/components/ui/section-header";
export const metadata = { title: "Meu perfil | K. Up Biz CRM" };
export default async function ProfilePage() {
  const { supabase, user } = await requireUser();
  const { data, error } = await supabase
    .from("profiles")
    .select("full_name")
    .eq("id", user.id)
    .maybeSingle();
  return (
    <>
      <SectionHeader
        level={1}
        title="Meu perfil"
        description="O nome usado para identificar você na equipe e nos leads."
      />
      <GlassPanel className="lead-form-panel">
        <Link href="/leads/novo" className="text-link">
          Voltar ao cadastro de empresa
        </Link>
        {error || !data ? (
          <p className="form-error" role="alert">
            Não foi possível consultar seu perfil. Atualize a página e confirme
            sua sessão.
          </p>
        ) : (
          <>
            {!data.full_name?.trim() && (
              <p className="setup-notice" role="status">
                Seu nome de exibição ainda não foi preenchido. Até você salvar
                um nome, será exibido “Usuário sem nome”.
              </p>
            )}
            <ProfileNameForm fullName={data.full_name ?? ""} />
          </>
        )}
      </GlassPanel>
    </>
  );
}
