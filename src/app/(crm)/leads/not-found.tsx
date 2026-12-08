import Link from "next/link";
export default function LeadNotFound() {
  return (
    <section className="panel leads-notice">
      <h1>Empresa indisponível</h1>
      <p>O registro não foi encontrado ou você não possui acesso.</p>
      <Link className="text-link" href="/leads">
        Voltar para Empresas e Leads
      </Link>
    </section>
  );
}
