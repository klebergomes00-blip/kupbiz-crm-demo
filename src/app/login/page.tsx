import Link from "next/link";
import { ArrowUpRight, Layers3, ShieldCheck, Sparkles } from "lucide-react";
import { LoginForm } from "@/features/auth/login-form";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { GlassPanel } from "@/components/ui/glass-surface";
import { StatusBadge } from "@/components/ui/status-badge";
import { SectionHeader } from "@/components/ui/section-header";
export const dynamic = "force-dynamic";
export const metadata = { title: "Entrar | K. Up Biz CRM" };
export default function Login() {
  const configured = isSupabaseConfigured();
  return (
    <main className="auth-page login-page">
      <section className="login-story" aria-label="K. Up Biz CRM">
        <Link href="/" className="brand auth-brand">
          <span className="brand-mark">
            K<span>.</span>
          </span>
          <span>
            K. Up Biz<small>AGENCY WORKSPACE</small>
          </span>
        </Link>
        <div className="login-story-content">
          <p className="eyebrow">
            <span className="eyebrow-line" /> CLAREZA PARA CRESCER
          </p>
          <h2>
            Sua agência.
            <br />
            Uma visão.
            <br />
            <span>Infinitas possibilidades.</span>
          </h2>
          <p>
            Conecte estratégia, pessoas e oportunidades em um workspace feito
            para o próximo nível da sua agência.
          </p>
          <div className="login-art" aria-hidden="true">
            <div className="login-orbit" />
            <div className="login-orbit inner" />
            <div className="art-glass art-back">
              <Layers3 size={27} />
              <span>Estratégia</span>
              <i />
              <i />
            </div>
            <div className="art-glass art-front">
              <span className="art-symbol">
                <ArrowUpRight size={34} />
              </span>
              <span>Crescimento</span>
              <div className="art-mini-bars">
                {[25, 42, 34, 62, 55, 78, 100].map((h, i) => (
                  <i key={i} style={{ height: `${h}%` }} />
                ))}
              </div>
            </div>
            <div className="art-float">
              <Sparkles size={17} /> Tudo conectado.
            </div>
          </div>
        </div>
        <p className="login-story-footer">
          GESTÃO INTELIGENTE. POSSIBILIDADES REAIS.
        </p>
      </section>
      <div className="login-form-area">
        <GlassPanel className="auth-card login-card" variant="accent">
          <StatusBadge tone="blue">
            <ShieldCheck size={13} /> ACESSO AO WORKSPACE
          </StatusBadge>
          <SectionHeader
            level={1}
            title={
              <>
                Bem-vindo
                <br />
                de volta<span className="heading-dot">.</span>
              </>
            }
            description="Sua próxima conquista começa aqui."
          />
          {!configured && (
            <div className="setup-notice" role="status">
              Integração pendente. Configure as variáveis do Supabase para
              habilitar a autenticação.
            </div>
          )}
          <LoginForm configured={configured} />
          <div className="login-security">
            <ShieldCheck size={15} />
            <span>
              Acesso exclusivo para membros autorizados.
              <br />
              <small>Se precisar de acesso, fale com o administrador.</small>
            </span>
          </div>
        </GlassPanel>
        <p className="login-copyright">
          © {new Date().getFullYear()} K. Up Biz CRM <span>·</span> Feito para
          sua agência crescer.
        </p>
      </div>
    </main>
  );
}
