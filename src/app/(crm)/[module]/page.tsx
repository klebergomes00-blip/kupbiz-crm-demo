import { notFound } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, Construction, Check } from "lucide-react";
import { modules } from "@/config/modules";
import { Button } from "@/components/ui/button";
import { requireMembership } from "@/features/auth/access";
export async function generateMetadata({
  params,
}: {
  params: Promise<{ module: string }>;
}) {
  const { module } = await params;
  return {
    title: `${modules.find((m) => m.slug === module)?.name ?? "Página não encontrada"} | K. Up Biz CRM`,
  };
}
export default async function ModulePage({
  params,
}: {
  params: Promise<{ module: string }>;
}) {
  const { module } = await params;
  const entry = modules.find(
    (m) => m.slug === module && m.slug !== "dashboard",
  );
  if (!entry) notFound();
  await requireMembership(module);
  return (
    <>
      <div className="page-heading">
        <div>
          <p className="eyebrow">WORKSPACE / {entry.group.toUpperCase()}</p>
          <h1>{entry.name}</h1>
          <p>Um espaço para conectar sua operação e impulsionar resultados.</p>
        </div>
        <span className="badge amber">Em desenvolvimento</span>
      </div>
      <section className="panel empty-state">
        <div className="empty-icon">
          <entry.icon size={32} />
        </div>
        <span className="eyebrow">ESTRUTURA PREPARADA</span>
        <h2>O próximo capítulo da sua operação.</h2>
        <p>
          Este módulo ainda não foi implementado. A rota e a navegação estão
          prontas para receber as funcionalidades de{" "}
          {entry.name.toLocaleLowerCase("pt-BR")}.
        </p>
        <div className="implementation-status">
          <span>
            <Check size={16} /> Rota disponível
          </span>
          <span>
            <Construction size={16} /> Funcionalidades pendentes
          </span>
        </div>
        <Button asChild variant="outline">
          <Link href="/dashboard">
            <ArrowLeft size={16} /> Voltar ao dashboard
          </Link>
        </Button>
      </section>
    </>
  );
}
