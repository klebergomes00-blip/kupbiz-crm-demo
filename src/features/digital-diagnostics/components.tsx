import Link from "next/link";
import {
  ArrowLeft,
  ArrowUpRight,
  ScanLine,
  Plus,
  FileSearch,
  ShieldCheck,
} from "lucide-react";
import { GlassPanel, GlassCard } from "@/components/ui/glass-surface";
import { GlassButton } from "@/components/ui/glass-button";
import { SectionHeader } from "@/components/ui/section-header";
import { StatusBadge } from "@/components/ui/status-badge";
import { PageLinks } from "@/features/leads/components";
import { assigneeLabel } from "@/features/leads/assignees";
import { safeWebUrl } from "@/features/leads/schemas";
import type { Assignee, Company } from "@/features/leads/types";
import type { Diagnostic, DiagnosticDetail } from "./types";
import { categoryLabels } from "./view-model";

export const diagnosticDate = (value: string | null) =>
  value
    ? new Intl.DateTimeFormat("pt-BR", {
        timeZone: "America/Sao_Paulo",
        dateStyle: "short",
        timeStyle: "short",
      }).format(new Date(value))
    : "Não informado";
export const formatScore = (value: number | null | undefined) =>
  value == null
    ? "Não aplicável"
    : new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 2 }).format(
        value,
      );
export function DiagnosticHeading({
  title = "Diagnóstico Digital",
  description = "Observe a presença digital. Transforme evidências em oportunidades.",
  back,
  actions,
}: {
  title?: string;
  description?: string;
  back?: string;
  actions?: React.ReactNode;
}) {
  return (
    <>
      <div className="leads-breadcrumb">
        {back ? (
          <Link href={back}>
            <ArrowLeft size={14} /> Voltar
          </Link>
        ) : (
          <span>
            <ScanLine size={15} /> COMERCIAL / PRESENÇA DIGITAL
          </span>
        )}
      </div>
      <SectionHeader
        level={1}
        eyebrow="INTELIGÊNCIA PARA PROSPECTAR"
        title={title}
        description={description}
        actions={actions}
      />
    </>
  );
}
export function DiagnosticStatus({
  diagnostic,
}: {
  diagnostic: Pick<Diagnostic, "status" | "archived_at">;
}) {
  return (
    <StatusBadge
      tone={
        diagnostic.archived_at
          ? "neutral"
          : diagnostic.status === "finalized"
            ? "success"
            : "blue"
      }
    >
      {diagnostic.archived_at
        ? "Arquivado"
        : diagnostic.status === "finalized"
          ? "Finalizado"
          : "Rascunho"}
    </StatusBadge>
  );
}
export function DiagnosticEmpty({
  title = "Uma nova perspectiva começa aqui",
  description = "Ainda não há diagnósticos para esta empresa. Crie um rascunho e avalie no seu ritmo.",
  children,
}: {
  title?: string;
  description?: string;
  children?: React.ReactNode;
}) {
  return (
    <div className="dd-empty" role="status">
      <div className="dd-icon">
        <FileSearch size={28} />
      </div>
      <h2>{title}</h2>
      <p>{description}</p>
      {children}
    </div>
  );
}
export function DiagnosticUnavailable({
  message = "Não foi possível carregar os diagnósticos. Tente novamente em instantes.",
  href = "/diagnostico-digital",
}: {
  message?: string;
  href?: string;
}) {
  return (
    <GlassPanel>
      <DiagnosticEmpty title="Dados indisponíveis" description={message}>
        <GlassButton asChild variant="outline">
          <Link href={href}>Recarregar consulta</Link>
        </GlassButton>
      </DiagnosticEmpty>
    </GlassPanel>
  );
}
export function CompanyPicker({
  companies,
  q,
  count,
  page,
}: {
  companies: Company[];
  q: string;
  count: number;
  page: number;
}) {
  return (
    <GlassPanel variant="solid" className="dd-company-picker">
      <SectionHeader
        title="Comece por uma empresa"
        description="Cada diagnóstico pertence a uma empresa e preserva seu histórico de análises."
      />
      <form action="/diagnostico-digital" className="dd-search">
        <label htmlFor="company-search">Pesquisar empresas</label>
        <div>
          <input
            id="company-search"
            className="glass-input"
            name="busca_empresa"
            defaultValue={q}
            maxLength={120}
            placeholder="Nome, segmento ou cidade"
            type="search"
          />
          <GlassButton type="submit">Pesquisar</GlassButton>
        </div>
      </form>
      {companies.length ? (
        <div className="dd-company-grid">
          {companies.map((company) => (
            <Link
              className="dd-company-option"
              key={company.id}
              href={`/diagnostico-digital?empresa=${company.id}`}
            >
              <span className="dd-icon">
                <ScanLine size={19} />
              </span>
              <span>
                <strong>{company.name}</strong>
                <small>
                  {[company.industry, company.city, company.state]
                    .filter(Boolean)
                    .join(" · ") || "Empresa cadastrada"}
                  {company.archived_at ? " · Arquivada" : ""}
                </small>
              </span>
              <ArrowUpRight size={17} />
            </Link>
          ))}
        </div>
      ) : (
        <DiagnosticEmpty
          title="Nenhuma empresa encontrada"
          description="Ajuste a busca ou cadastre uma empresa em Empresas e Leads."
        />
      )}
      <PageLinks
        page={page}
        size={20}
        count={count}
        href={(p) =>
          `/diagnostico-digital?${new URLSearchParams({ busca_empresa: q, pagina_empresa: String(p) })}`
        }
      />
    </GlassPanel>
  );
}
export function DiagnosticList({
  company,
  rows,
  count,
  page,
  q,
  status,
  archived,
  authors,
}: {
  company: Company;
  rows: Diagnostic[];
  count: number;
  page: number;
  q: string;
  status: string;
  archived: string;
  authors: Assignee[];
}) {
  const base = { empresa: company.id, q, status, archived };
  return (
    <>
      <GlassPanel variant="accent" className="dd-company-context">
        <div>
          <p className="eyebrow">EMPRESA EM ANÁLISE</p>
          <h2>{company.name}</h2>
          <p>
            {[company.industry, company.city, company.state]
              .filter(Boolean)
              .join(" · ") || "Presença digital e oportunidades comerciais"}
          </p>
        </div>
        <div className="dd-actions">
          <GlassButton asChild variant="outline">
            <Link href={`/leads/${company.id}`}>
              Abrir empresa <ArrowUpRight size={15} />
            </Link>
          </GlassButton>
          <Link href="/diagnostico-digital" className="dd-text-link">
            Trocar empresa
          </Link>
        </div>
      </GlassPanel>
      <div className="dd-stats">
        <GlassCard>
          <span>Resultados encontrados</span>
          <strong>{count}</strong>
          <small>Com os filtros selecionados</small>
        </GlassCard>
        <GlassCard>
          <span>Catálogo de critérios</span>
          <strong>1.0</strong>
          <small>20 critérios · 4 categorias · 2 anúncios</small>
        </GlassCard>
        <GlassCard>
          <span>Decisões com fundamento</span>
          <strong className="dd-stat-copy">
            <ShieldCheck size={23} /> Evidências
          </strong>
          <small>Nota digital e prioridade comercial separadas</small>
        </GlassCard>
      </div>
      <GlassPanel variant="solid">
        <SectionHeader
          title="Diagnósticos da empresa"
          description="Rascunhos, análises finalizadas e histórico preservado."
          actions={
            !company.archived_at && (
              <GlassButton asChild>
                <Link href={`/diagnostico-digital/novo?empresa=${company.id}`}>
                  <Plus size={16} /> Novo diagnóstico
                </Link>
              </GlassButton>
            )
          }
        />
        {company.archived_at && (
          <p className="dd-notice">
            Empresa arquivada: o histórico permanece disponível e novos
            diagnósticos estão bloqueados.
          </p>
        )}
        <form className="dd-list-filters" action="/diagnostico-digital">
          <input type="hidden" name="empresa" value={company.id} />
          <label>
            Pesquisar título
            <input
              className="glass-input"
              name="q"
              type="search"
              maxLength={120}
              defaultValue={q}
              placeholder="Buscar diagnóstico…"
            />
          </label>
          <label>
            Situação
            <select className="glass-input" name="status" defaultValue={status}>
              <option value="all">Todos os estados</option>
              <option value="draft">Rascunhos</option>
              <option value="finalized">Finalizados</option>
            </select>
          </label>
          <label>
            Histórico
            <select
              className="glass-input"
              name="archived"
              defaultValue={archived}
            >
              <option value="all">Ativos e arquivados</option>
              <option value="active">Somente ativos</option>
              <option value="archived">Somente arquivados</option>
            </select>
          </label>
          <GlassButton type="submit" variant="outline">
            Aplicar filtros
          </GlassButton>
        </form>
        {rows.length ? (
          <div className="dd-table-scroll">
            <table className="dd-table">
              <caption className="sr-only">
                Diagnósticos de {company.name}
              </caption>
              <thead>
                <tr>
                  <th scope="col">Diagnóstico</th>
                  <th scope="col">Situação</th>
                  <th scope="col">Referência</th>
                  <th scope="col">Nota oficial</th>
                  <th scope="col">Autor</th>
                  <th scope="col">
                    <span className="sr-only">Ações</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id}>
                    <th scope="row">
                      <Link
                        href={`/diagnostico-digital/${row.id}?empresa=${company.id}`}
                      >
                        {row.title}
                      </Link>
                      <small>
                        Catálogo {row.rubric_version} · Revisão{" "}
                        {row.row_version}
                      </small>
                    </th>
                    <td>
                      <DiagnosticStatus diagnostic={row} />
                    </td>
                    <td>{diagnosticDate(row.reference_at)}</td>
                    <td>
                      {row.status === "finalized" ? (
                        <strong className="dd-score-inline">
                          {formatScore(row.score_snapshot?.overall)}
                          <small> / 100</small>
                        </strong>
                      ) : (
                        <span className="dd-muted">Ainda sem nota</span>
                      )}
                    </td>
                    <td>
                      {authors.find((a) => a.user_id === row.created_by)
                        ? assigneeLabel(
                            authors.find((a) => a.user_id === row.created_by),
                          )
                        : "Usuário sem nome"}
                    </td>
                    <td>
                      <GlassButton asChild variant="ghost">
                        <Link
                          aria-label={`Abrir ${row.title}`}
                          href={`/diagnostico-digital/${row.id}?empresa=${company.id}`}
                        >
                          Abrir <ArrowUpRight size={15} />
                        </Link>
                      </GlassButton>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <DiagnosticEmpty
            title="Nenhum diagnóstico nesta seleção"
            description="Ajuste os filtros ou comece uma nova análise. Nenhum registro demonstrativo é utilizado."
          />
        )}
        <PageLinks
          page={page}
          size={20}
          count={count}
          href={(p) =>
            `/diagnostico-digital?${new URLSearchParams({ ...base, page: String(p) })}`
          }
        />
      </GlassPanel>
    </>
  );
}
export function OfficialSummary({ diagnostic }: { diagnostic: Diagnostic }) {
  const score =
    diagnostic.status === "finalized" ? diagnostic.score_snapshot : null;
  if (!score)
    return (
      <GlassPanel className="dd-official-pending">
        <ScanLine size={22} />
        <div>
          <h2>Rascunho · sem pontuação oficial</h2>
          <p>
            A nota será calculada pelo banco somente após a finalização. Não
            avaliado não equivale a zero.
          </p>
        </div>
      </GlassPanel>
    );
  return (
    <GlassPanel variant="accent" className="dd-official-summary">
      <div
        className="dd-score-orbit"
        style={
          { "--dd-score": `${score.overall ?? 0}%` } as React.CSSProperties
        }
      >
        <div>
          <strong>{formatScore(score.overall)}</strong>
          <span>de 100 · nota oficial</span>
        </div>
      </div>
      <div className="dd-category-scores">
        <p className="eyebrow">RESULTADO CONSOLIDADO</p>
        <h2>Presença digital, por categoria</h2>
        {Object.entries(categoryLabels).map(([category, label]) => {
          const value =
            score.categories[category as keyof typeof score.categories];
          return (
            <div key={category}>
              <div>
                <span>{label}</span>
                <strong>{formatScore(value.score)}</strong>
              </div>
              {value.score === null ? (
                <p className="dd-muted">
                  Categoria não aplicável · excluída da média
                </p>
              ) : (
                <meter
                  min={0}
                  max={100}
                  value={value.score}
                  aria-label={`${label}: ${formatScore(value.score)}`}
                />
              )}
              <small>
                {value.evaluated} avaliados · {value.excluded} não aplicáveis
              </small>
            </div>
          );
        })}
        <p className="dd-muted">
          Finalizado em {diagnosticDate(diagnostic.finalized_at)} ·{" "}
          {score.evaluated} avaliados · {score.excluded} excluídos
        </p>
      </div>
    </GlassPanel>
  );
}
export function EvidenceLink({ value }: { value: string | null }) {
  const url = safeWebUrl(value);
  return url ? (
    <a
      className="dd-text-link"
      href={url}
      target="_blank"
      rel="noopener noreferrer"
    >
      Abrir fonte <ArrowUpRight size={13} />
    </a>
  ) : null;
}
export function DiagnosticReadOnly({
  detail,
  owners = [],
}: {
  detail: DiagnosticDetail;
  owners?: Assignee[];
}) {
  return (
    <>
      <OfficialSummary diagnostic={detail.diagnostic} />
      <GlassPanel>
        <SectionHeader
          title="Resumo comercial"
          description="Conclusões registradas pelo analista, sem promessa de resultados."
        />
        <p className="dd-preserve">
          {detail.diagnostic.commercial_summary ||
            "Resumo ainda não preenchido."}
        </p>
      </GlassPanel>
      <GlassPanel>
        <SectionHeader
          title="Evidências e critérios"
          description={`Catálogo ${detail.catalogue.version} · conteúdo histórico preservado`}
        />
        {Object.entries(categoryLabels).map(([category, label]) => (
          <details className="dd-report-category" key={category}>
            <summary>{label}</summary>
            {detail.channels
              .filter((c) => c.channel === category)
              .map((c) => (
                <p className="dd-notice" key={c.channel}>
                  Canal:{" "}
                  {
                    {
                      unknown: "não confirmado",
                      present: "presente",
                      absent: "ausência confirmada",
                      not_applicable: "não aplicável",
                    }[c.presence]
                  }{" "}
                  · {c.evidence || "Sem evidência"}
                </p>
              ))}
            {detail.catalogue.criteria
              .filter((c) => c.kind === "score" && c.category === category)
              .map((c) => {
                const o = detail.observations.find(
                  (o) => o.criterion_code === c.code,
                );
                return (
                  <article className="dd-report-item" key={c.code}>
                    <StatusBadge
                      tone={o?.evaluation === "scored" ? "blue" : "neutral"}
                    >
                      {o?.evaluation === "scored"
                        ? `Nota ${o.score}`
                        : o?.evaluation === "not_applicable"
                          ? "NA · Não aplicável"
                          : "NE · Não avaliado"}
                    </StatusBadge>
                    <h3>
                      {c.code} · {c.question}
                    </h3>
                    <p className="dd-preserve">
                      {o?.observed_value || "Sem dado observado."}
                    </p>
                    <p className="dd-preserve">
                      Evidência: {o?.evidence || "Não registrada."}
                    </p>
                    {o?.justification && (
                      <p className="dd-preserve">
                        Justificativa: {o.justification}
                      </p>
                    )}
                    <small>{diagnosticDate(o?.observed_at ?? null)}</small>
                    <EvidenceLink value={o?.source_url ?? null} />
                  </article>
                );
              })}
          </details>
        ))}
      </GlassPanel>
      <GlassPanel>
        <SectionHeader
          title="Observações de publicidade"
          description="Não influenciam a pontuação oficial."
        />
        {detail.ads.map((ad) => (
          <article className="dd-report-item" key={ad.platform}>
            <h3>{ad.platform === "meta" ? "Meta Ads" : "Google Ads"}</h3>
            <StatusBadge>
              {
                {
                  not_evaluated: "Não avaliado",
                  observed: "Observado",
                  not_found_in_scope: "Não localizado no escopo",
                  inconclusive: "Inconclusivo",
                }[ad.observation_status]
              }
            </StatusBadge>
            <p className="dd-preserve">
              {ad.evidence || "Sem evidência registrada."}
            </p>
            <p>
              Anunciante: {ad.advertiser_query || "Não informado"} · Região:{" "}
              {ad.region || "Não informada"}
            </p>
            <p className="dd-preserve">
              Filtros: {ad.filters || "Não informados"}
            </p>
            <p>
              Período: {ad.period_start || "Não informado"} a{" "}
              {ad.period_end || "Não informado"}
            </p>
            {ad.limitation && (
              <p className="dd-preserve">Limitação: {ad.limitation}</p>
            )}
            <small>{diagnosticDate(ad.observed_at)}</small>
            <EvidenceLink value={ad.source_url} />
          </article>
        ))}
      </GlassPanel>
      <GlassPanel>
        <SectionHeader
          title="Problemas e recomendações"
          description="Prioridade comercial independente da nota. Nenhuma oportunidade foi enviada automaticamente ao Pipeline."
        />
        {detail.findings.length ? (
          detail.findings.map((f) => (
            <article className="dd-report-item" key={f.id}>
              <StatusBadge
                tone={f.commercial_priority === "high" ? "warning" : "blue"}
              >
                Prioridade{" "}
                {
                  { low: "baixa", medium: "média", high: "alta" }[
                    f.commercial_priority
                  ]
                }
              </StatusBadge>
              <h3>{f.problem}</h3>
              <p className="dd-preserve">{f.recommendation}</p>
              <p className="dd-preserve">Fundamentação: {f.basis_note}</p>
              <p>
                Critérios:{" "}
                {detail.basis
                  .filter((b) => b.finding_id === f.id)
                  .map((b) => b.criterion_code)
                  .join(", ")}
              </p>
              <p className="dd-preserve">
                Benefício esperado: {f.expected_benefit || "Não informado"}
              </p>
              <p className="dd-preserve">
                Motivo da prioridade: {f.priority_reason}
              </p>
              <p className="dd-preserve">
                Próxima ação: {f.next_action || "Não informada"} ·{" "}
                {diagnosticDate(f.next_action_at)}
              </p>
              <p className="dd-preserve">
                Qualificação: {f.qualification_source || "Não informada"}
              </p>
              <p>
                Responsável proposto:{" "}
                {f.proposed_owner_id
                  ? owners.find((o) => o.user_id === f.proposed_owner_id)
                    ? assigneeLabel(
                        owners.find((o) => o.user_id === f.proposed_owner_id),
                      )
                    : "Usuário sem nome"
                  : "Não definido"}
              </p>
              <details>
                <summary>Informações comerciais preservadas</summary>
                <dl className="dd-definition-grid">
                  {Object.entries({
                    Serviço: {
                      site: "Site",
                      landing_page: "Landing page",
                      paid_traffic: "Tráfego pago",
                      google_profile: "Perfil da Empresa no Google",
                      other: "Outro",
                    }[f.service_kind],
                    Esforço: {
                      unknown: "Desconhecido",
                      low: "Baixo",
                      medium: "Médio",
                      high: "Alto",
                    }[f.effort],
                    Interesse: {
                      unknown: "Desconhecido",
                      yes: "Confirmado",
                      no: "Não confirmado",
                    }[f.interest],
                    Prazo: f.confirmed_deadline ?? "Não informado",
                    Orçamento:
                      f.budget_amount == null
                        ? "Desconhecido"
                        : new Intl.NumberFormat("pt-BR", {
                            style: "currency",
                            currency: "BRL",
                          }).format(f.budget_amount),
                    "Valor estimado":
                      f.estimated_value == null
                        ? "Não informado"
                        : new Intl.NumberFormat("pt-BR", {
                            style: "currency",
                            currency: "BRL",
                          }).format(f.estimated_value),
                    Interlocutor: f.interlocutor_note || "Não informado",
                    "Título proposto": f.proposed_title || "Não informado",
                  }).map(([key, value]) => (
                    <div key={key}>
                      <dt>{key}</dt>
                      <dd>{value}</dd>
                    </div>
                  ))}
                </dl>
              </details>
            </article>
          ))
        ) : (
          <p className="dd-muted">Nenhuma recomendação registrada.</p>
        )}
      </GlassPanel>
    </>
  );
}
