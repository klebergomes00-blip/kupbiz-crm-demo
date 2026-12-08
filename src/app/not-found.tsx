import Link from "next/link";
export default function NotFound() {
  return (
    <main className="auth-page">
      <section className="panel auth-card">
        <p className="eyebrow">ERRO 404</p>
        <h1>Página não encontrada</h1>
        <p>O endereço solicitado não existe.</p>
        <Link className="text-blue-600" href="/dashboard">
          Voltar ao dashboard
        </Link>
      </section>
    </main>
  );
}
