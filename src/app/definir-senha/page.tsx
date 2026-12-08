import { requireUser } from "@/features/auth/access";
import { OnboardingForm } from "@/features/auth/onboarding-form";
import { confirmedInvite } from "@/features/auth/invite-session";
import { redirect } from "next/navigation";
export const dynamic = "force-dynamic";
export default async function PasswordPage() {
  const { user } = await requireUser();
  if (!confirmedInvite(user)) redirect("/acesso");
  return (
    <main className="auth-page">
      <section className="panel auth-card">
        <h1>Definir senha</h1>
        <p>Use uma senha exclusiva com pelo menos 12 caracteres.</p>
        <OnboardingForm />
      </section>
    </main>
  );
}
