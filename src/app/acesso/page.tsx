import Link from "next/link";
import { requireUser } from "@/features/auth/access";
import { InvitationForm } from "@/features/auth/invitation-form";
import { signOut } from "@/features/auth/actions";
import { Button } from "@/components/ui/button";
export const dynamic = "force-dynamic";
export default async function AccessPage() {
  await requireUser();
  return (
    <main className="auth-page">
      <section className="panel auth-card">
        <h1>Acesso à organização</h1>
        <p>
          O acesso solicitado exige associação ativa e um perfil autorizado.
          Peça ajuda ao administrador ou aceite um convite destinado ao seu
          e-mail confirmado.
        </p>
        <InvitationForm />
        <Link href="/dashboard" className="demo-link">
          Voltar ao workspace
        </Link>
        <form action={signOut}>
          <Button variant="outline">Sair</Button>
        </form>
      </section>
    </main>
  );
}
