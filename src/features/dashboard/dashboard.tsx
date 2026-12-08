import Link from "next/link";
import {
  ArrowRight,
  ArrowUpRight,
  CalendarDays,
  CircleHelp,
  Clock3,
  FolderKanban,
  Handshake,
  Sparkles,
  Users,
  Wallet,
  Target,
  Layers3,
} from "lucide-react";
import { GlassButton } from "@/components/ui/glass-button";
import { GlassPanel } from "@/components/ui/glass-surface";
import { MetricCard } from "@/components/ui/metric-card";
import { SectionHeader } from "@/components/ui/section-header";
import { StatusBadge } from "@/components/ui/status-badge";
import { DashboardInfo } from "./dashboard-info";
import { metrics, pipeline, projects } from "./demo-data";
const icons = {
  wallet: Wallet,
  users: Users,
  clients: Handshake,
  projects: FolderKanban,
};
const stageColors = ["#82b8ff", "#5597f6", "#3479e3", "#2456ad"];
export function Dashboard() {
  return (
    <div className="dashboard-content">
      <SectionHeader
        level={1}
        eyebrow="WORKSPACE / VISÃO ESTRATÉGICA"
        title={
          <>
            Visão geral<span className="heading-dot">.</span>
          </>
        }
        description="Todos os caminhos da sua agência, em uma só direção."
        actions={
          <span className="date-label">
            <CalendarDays size={15} /> Visão mensal{" "}
            <span className="date-label-separator" /> Novembro · Exemplo
          </span>
        }
      />
      <div className="demo-banner">
        <span className="demo-banner-icon">
          <CircleHelp size={16} />
        </span>
        <p>
          <strong>Uma prévia do que vem pela frente.</strong>
          <span>
            {" "}
            Todos os indicadores, gráficos e registros abaixo são
            demonstrativos.
          </span>
        </p>
        <DashboardInfo />
      </div>
      <GlassPanel variant="accent" className="welcome-banner">
        <div className="welcome-content">
          <span className="banner-kicker">
            <span className="eyebrow-line" /> SUA PRÓXIMA CONQUISTA COMEÇA AQUI
          </span>
          <h2>
            Mais visão para decidir.
            <br />
            <span>Mais espaço para crescer.</span>
          </h2>
          <p>
            Transforme oportunidades em relacionamentos.
            <br />E boas ideias em grandes resultados.
          </p>
          <div className="welcome-actions">
            <GlassButton asChild>
              <Link href="/leads">
                Explorar leads <ArrowUpRight size={16} />
              </Link>
            </GlassButton>
            <Link href="/agenda" className="quiet-link">
              Organizar minha agenda <ArrowRight size={14} />
            </Link>
          </div>
        </div>
        <div className="growth-art" aria-hidden="true">
          <div className="orbit orbit-one" />
          <div className="orbit orbit-two" />
          <div className="hero-glass-card">
            <span className="hero-glass-icon">
              <Layers3 size={25} />
            </span>
            <span>ESTRATÉGIA EM MOVIMENTO</span>
            <div className="art-bars">
              {[25, 42, 34, 62, 55, 78, 100].map((h, i) => (
                <i key={i} style={{ height: `${h}%` }} />
              ))}
            </div>
            <ArrowUpRight className="art-arrow" size={62} />
          </div>
          <div className="hero-chip">
            <Sparkles size={14} /> Seu próximo nível.
          </div>
        </div>
      </GlassPanel>
      <section className="metrics-grid" aria-label="Indicadores demonstrativos">
        {metrics.map((m, i) => (
          <MetricCard
            key={m.label}
            {...m}
            icon={icons[m.icon as keyof typeof icons]}
            index={i}
          />
        ))}
      </section>
      <div className="dashboard-grid">
        <GlassPanel className="revenue-panel" aria-labelledby="revenue-title">
          <SectionHeader
            id="revenue-title"
            title="Evolução da receita"
            description="Uma perspectiva de crescimento"
            actions={<StatusBadge>Últimos 6 meses · Exemplo</StatusBadge>}
          />
          <div className="revenue-summary">
            <strong>
              R$ 48.250<span>,00</span>
            </strong>
            <StatusBadge tone="success" size="small">
              <ArrowUpRight size={12} /> 12,8%
            </StatusBadge>
            <span className="revenue-period">em relação ao mês anterior</span>
          </div>
          <div className="chart-legend">
            <span>
              <i /> Receita recorrente
            </span>
            <span>
              <i className="muted-dot" /> Meta ilustrativa
            </span>
          </div>
          <div
            className="revenue-chart"
            role="img"
            aria-label="Gráfico demonstrativo: receita cresce de R$ 24 mil para R$ 48.250 entre junho e novembro."
          >
            <div className="chart-y">
              <span>R$ 60 mil</span>
              <span>R$ 40 mil</span>
              <span>R$ 20 mil</span>
              <span>R$ 0</span>
            </div>
            <div className="chart-body">
              <div className="chart-lines">
                <i />
                <i />
                <i />
                <i />
              </div>
              <svg
                viewBox="0 0 600 180"
                preserveAspectRatio="none"
                aria-hidden="true"
              >
                <defs>
                  <linearGradient id="revenue-area" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#4d92ff" stopOpacity=".3" />
                    <stop offset="100%" stopColor="#4d92ff" stopOpacity="0" />
                  </linearGradient>
                  <linearGradient id="revenue-line" x1="0" y1="0" x2="1" y2="0">
                    <stop offset="0%" stopColor="#356dcc" />
                    <stop offset="100%" stopColor="#87beff" />
                  </linearGradient>
                </defs>
                <path
                  d="M0 116 C45 116 70 90 120 97 S200 137 240 91 S310 83 360 61 S430 91 480 44 S550 49 600 22 L600 180 L0 180Z"
                  fill="url(#revenue-area)"
                />
                <path
                  d="M0 100 L120 88 L240 77 L360 65 L480 53 L600 40"
                  stroke="#7388a9"
                  strokeWidth="1.4"
                  strokeDasharray="5 6"
                  fill="none"
                />
                <path
                  className="chart-main-line"
                  d="M0 116 C45 116 70 90 120 97 S200 137 240 91 S310 83 360 61 S430 91 480 44 S550 49 600 22"
                  stroke="url(#revenue-line)"
                  strokeWidth="3"
                  fill="none"
                />
                <circle
                  cx="600"
                  cy="22"
                  r="5"
                  fill="#b8d9ff"
                  stroke="#29589b"
                  strokeWidth="4"
                />
              </svg>
              <div className="chart-x">
                {["Jun", "Jul", "Ago", "Set", "Out", "Nov"].map((m) => (
                  <span key={m}>{m}</span>
                ))}
              </div>
            </div>
          </div>
          <div className="chart-note">
            <span className="status-dot" /> Valores ilustrativos para
            apresentação do dashboard.
          </div>
        </GlassPanel>
        <GlassPanel className="pipeline-panel" aria-labelledby="pipeline-title">
          <SectionHeader
            id="pipeline-title"
            title="Oportunidades"
            description="Seu potencial comercial em perspectiva"
            actions={
              <span className="panel-title-icon">
                <Target size={18} />
              </span>
            }
          />
          <div className="pipeline-total">
            <strong>R$ 202.400</strong>
            <span>110 oportunidades · Dados demonstrativos</span>
          </div>
          <div className="pipeline-stages">
            {pipeline.map((s, i) => (
              <div key={s.name}>
                <div className="stage-label">
                  <span>
                    <i style={{ background: stageColors[i] }} />
                    {s.name}
                    <small>{s.count}</small>
                  </span>
                  <strong>{s.value}</strong>
                </div>
                <div className="stage-track">
                  <div
                    style={{ width: `${s.width}%`, background: stageColors[i] }}
                  />
                </div>
              </div>
            ))}
          </div>
          <Link className="panel-bottom-link" href="/pipeline">
            Explorar pipeline <ArrowRight size={15} />
          </Link>
        </GlassPanel>
        <GlassPanel
          variant="solid"
          className="projects-panel"
          aria-labelledby="projects-title"
        >
          <SectionHeader
            id="projects-title"
            title="Projetos em destaque"
            description="As próximas grandes entregas · Exemplos"
            actions={
              <Link className="text-link" href="/projetos">
                Ver projetos <ArrowUpRight size={15} />
              </Link>
            }
          />
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th scope="col">Cliente / Projeto</th>
                  <th scope="col">Progresso</th>
                  <th scope="col">Status</th>
                </tr>
              </thead>
              <tbody>
                {projects.map((p, i) => (
                  <tr key={p.name}>
                    <td>
                      <div className="project-name">
                        <span className={`project-avatar avatar-tone-${i}`}>
                          {p.initials}
                        </span>
                        <div>
                          <strong>{p.name}</strong>
                          <small>{p.service}</small>
                        </div>
                      </div>
                    </td>
                    <td>
                      <div className="project-progress">
                        <progress
                          value={p.progress}
                          max={100}
                          aria-label={`Progresso de ${p.name}`}
                        />
                        <span>{p.progress}%</span>
                      </div>
                    </td>
                    <td>
                      <StatusBadge
                        tone={p.status === "Em revisão" ? "warning" : "blue"}
                        size="small"
                      >
                        {p.status}
                      </StatusBadge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </GlassPanel>
        <GlassPanel className="agenda-panel" aria-labelledby="agenda-title">
          <SectionHeader
            id="agenda-title"
            title="Atividades e follow-ups"
            description="Seu próximo movimento · Agenda ilustrativa"
            actions={
              <span className="panel-title-icon">
                <CalendarDays size={18} />
              </span>
            }
          />
          <div className="agenda-item">
            <span className="agenda-time">
              09:00<small>09:45</small>
            </span>
            <div>
              <StatusBadge tone="blue" size="small">
                ALINHAMENTO
              </StatusBadge>
              <strong>Alinhamento de campanha</strong>
              <p>Aurora Varejo · Reunião online</p>
              <span>
                <Clock3 size={12} /> 45 minutos
              </span>
            </div>
          </div>
          <div className="agenda-item">
            <span className="agenda-time">
              14:30<small>15:00</small>
            </span>
            <div>
              <StatusBadge size="small">COMERCIAL</StatusBadge>
              <strong>Apresentação de proposta</strong>
              <p>Equipe comercial · Reunião online</p>
              <span>
                <Clock3 size={12} /> 30 minutos
              </span>
            </div>
          </div>
          <Link className="panel-bottom-link" href="/agenda">
            Abrir minha agenda <ArrowRight size={15} />
          </Link>
        </GlassPanel>
      </div>
      <GlassPanel className="insight-banner">
        <div className="insight-icon">
          <Sparkles size={23} />
        </div>
        <div>
          <p className="eyebrow">INTELIGÊNCIA A FAVOR DO SEU CRESCIMENTO</p>
          <h3>Boas decisões começam com boas conexões.</h3>
          <p>
            O espaço de IA está preparado. Seus recursos serão desenvolvidos nas
            próximas etapas.
          </p>
        </div>
        <GlassButton asChild variant="outline">
          <Link href="/inteligencia-artificial">
            Conhecer o módulo <ArrowUpRight size={15} />
          </Link>
        </GlassButton>
      </GlassPanel>
    </div>
  );
}
