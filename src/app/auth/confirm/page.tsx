import { OnboardingForm } from "@/features/auth/onboarding-form";
import { InviteCallback } from "@/features/auth/invite-callback";
export const dynamic = "force-dynamic";
export default async function ConfirmPage({
  searchParams,
}: {
  searchParams: Promise<{ token_hash?: string }>;
}) {
  const { token_hash } = await searchParams;
  if (token_hash === undefined) return <InviteCallback />;
  return (
    <main className="auth-page">
      <section className="panel auth-card">
        <h1>Confirmar identidade</h1>
        <p>
          Confirme o convite enviado pelo administrador do Supabase. Essa
          confirmação não concede acesso a uma organização.
        </p>
        <OnboardingForm
          token={typeof token_hash === "string" ? token_hash : ""}
        />
      </section>
    </main>
  );
}
