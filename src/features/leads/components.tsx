import Link from "next/link";
import {
  ArrowLeft,
  Building2,
  ChevronLeft,
  ChevronRight,
  Plus,
} from "lucide-react";
import { GlassPanel } from "@/components/ui/glass-surface";
import { GlassButton } from "@/components/ui/glass-button";
import { SectionHeader } from "@/components/ui/section-header";
import { StatusBadge } from "@/components/ui/status-badge";
import {
  filterSchema,
  priorities,
  statuses,
  states,
  safeWebUrl,
  type Filters,
} from "./schemas";
import type { Assignee, Company } from "./types";
import { assigneeLabel } from "./assignees";
export function LeadsHeading({
  title = "Empresas e Leads",
  description = "Relacionamentos reais. Oportunidades para crescer.",
  back = false,
}: {
  title?: string;
  description?: string;
  back?: boolean;
}) {
  return (
    <>
      <div className="leads-breadcrumb">
        {back ? (
          <Link href="/leads">
            <ArrowLeft size={14} /> Empresas e Leads
          </Link>
        ) : (
          <span>
            <Building2 size={15} /> COMERCIAL / PROSPECÇÃO
          </span>
        )}
      </div>
      <SectionHeader
        level={1}
        title={title}
        description={description}
        actions={
          !back ? (
            <GlassButton asChild>
              <Link href="/leads/novo">
                <Plus size={16} /> Novo lead
              </Link>
            </GlassButton>
          ) : undefined
        }
      />
    </>
  );
}
export function Unavailable({ message }: { message?: string }) {
  return (
    <GlassPanel className="leads-notice" role="status">
      <Building2 size={28} />
      <h2>
        {message?.startsWith("Ativação pendente")
          ? "Módulo aguardando configuração"
          : "Dados indisponíveis"}
      </h2>
      <p>
        {message ??
          "Não foi possível consultar os dados. Tente novamente em alguns instantes."}
      </p>
      {message?.startsWith("Ativação pendente") && (
        <p>
          Nenhum registro demonstrativo será exibido. A migração local está
          disponível para revisão pelo administrador; sua aplicação no Supabase
          requer autorização.
        </p>
      )}
      <GlassButton asChild variant="outline">
        <Link href="/leads">Tentar novamente</Link>
      </GlassButton>
    </GlassPanel>
  );
}
export function PageLinks({
  page,
  size,
  count,
  href,
}: {
  page: number;
  size: number;
  count: number;
  href: (page: number) => string;
}) {
  const pages = Math.max(1, Math.ceil(count / size));
  return (
    <nav className="lead-pagination" aria-label="Paginação">
      <span>
        {count} {count === 1 ? "registro" : "registros"} · Página {page} de{" "}
        {pages}
      </span>
      <div>
        {page > 1 && (
          <Link href={href(page - 1)}>
            <ChevronLeft size={15} /> Anterior
          </Link>
        )}
        {page < pages && (
          <Link href={href(page + 1)}>
            Próxima <ChevronRight size={15} />
          </Link>
        )}
        {page > pages && <Link href={href(1)}>Voltar à primeira página</Link>}
      </div>
    </nav>
  );
}
export function filterHref(f: Filters, page: number) {
  const params = new URLSearchParams(
    Object.entries({ ...f, page }).map(([k, v]) => [k, String(v)]),
  );
  return `/leads?${params}`;
}
export function LeadFilters({
  filters: f,
  owners,
}: {
  filters: Filters;
  owners: Assignee[];
}) {
  return (
    <form className="leads-filters" action="/leads">
      <label className="lead-search">
        Pesquisar
        <input
          className="glass-input"
          type="search"
          name="q"
          defaultValue={f.q}
          maxLength={120}
          placeholder="Nome, segmento, cidade, e-mail…"
        />
      </label>
      {[
        {
          name: "status",
          label: "Situação",
          value: f.status,
          options: Object.entries(statuses),
        },
        {
          name: "priority",
          label: "Prioridade",
          value: f.priority,
          options: Object.entries(priorities),
        },
        {
          name: "owner",
          label: "Responsável",
          value: f.owner,
          options: [
            ["none", "Sem responsável"],
            ...owners.map((o) => [
              o.user_id,
              `${assigneeLabel(o)}${o.active ? "" : " · Inativo"}`,
            ]),
          ],
        },
        {
          name: "state",
          label: "UF",
          value: f.state,
          options: states.map((s) => [s, s]),
        },
        {
          name: "archived",
          label: "Exibição",
          value: f.archived,
          options: [
            ["active", "Ativos"],
            ["archived", "Arquivados"],
            ["all", "Todos"],
          ],
        },
        {
          name: "sort",
          label: "Ordenar",
          value: f.sort,
          options: [
            ["recent", "Mais recentes"],
            ["oldest", "Mais antigos"],
            ["name", "Nome A–Z"],
            ["updated", "Última atualização"],
          ],
        },
        {
          name: "size",
          label: "Por página",
          value: String(f.size),
          options: [
            ["10", "10"],
            ["25", "25"],
            ["50", "50"],
          ],
        },
      ].map((s) => (
        <label key={s.name}>
          {s.label}
          <select className="glass-input" name={s.name} defaultValue={s.value}>
            {!["archived", "sort", "size"].includes(s.name) && (
              <option value="">Todos</option>
            )}
            {s.options.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
      ))}
      <label>
        Cidade
        <input
          name="city"
          className="glass-input"
          defaultValue={f.city}
          maxLength={120}
        />
      </label>
      <label>
        Segmento
        <input
          name="industry"
          className="glass-input"
          defaultValue={f.industry}
          maxLength={120}
        />
      </label>
      <div className="lead-filter-actions">
        <GlassButton type="submit">Aplicar filtros</GlassButton>
        <Link className="text-link" href="/leads">
          Limpar
        </Link>
      </div>
    </form>
  );
}
export function CompaniesTable({
  rows,
  owners,
}: {
  rows: Company[];
  owners: Assignee[];
}) {
  return (
    <div className="table-scroll lead-table">
      <table>
        <thead>
          <tr>
            {[
              "Empresa / Segmento",
              "Localização",
              "Contato",
              "Classificação",
              "Responsável",
              "Cadastro",
              "Ações",
            ].map((h) => (
              <th scope="col" key={h}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id}>
              <td>
                <Link className="lead-name" href={`/leads/${row.id}`}>
                  {row.name}
                </Link>
                <small>{row.industry || "Segmento não informado"}</small>
                {row.archived_at && <StatusBadge>Arquivado</StatusBadge>}
              </td>
              <td>
                {[row.city, row.state].filter(Boolean).join(" / ") ||
                  "Não informada"}
              </td>
              <td>
                {row.email || row.whatsapp || row.phone || "Não informado"}
              </td>
              <td>
                <div className="lead-badges">
                  <StatusBadge
                    tone={
                      row.priority === "urgente"
                        ? "danger"
                        : row.priority === "alta"
                          ? "warning"
                          : "neutral"
                    }
                  >
                    {priorities[row.priority]}
                  </StatusBadge>
                  <StatusBadge tone="blue">
                    {statuses[row.commercial_status]}
                  </StatusBadge>
                </div>
              </td>
              <td>
                {row.owner_id
                  ? assigneeLabel(
                      owners.find((o) => o.user_id === row.owner_id),
                    )
                  : "Sem responsável"}
              </td>
              <td>
                {new Date(row.created_at).toLocaleDateString("pt-BR", {
                  timeZone: "America/Sao_Paulo",
                })}
              </td>
              <td>
                <Link
                  href={`/leads/${row.id}`}
                  className="text-link"
                  aria-label={`Ver detalhes de ${row.name}`}
                >
                  Ver detalhes
                </Link>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
export function EmptyLeads({ filtered = false }: { filtered?: boolean }) {
  return (
    <div className="leads-notice">
      <Building2 size={36} />
      <h2>
        {filtered
          ? "Nenhum resultado encontrado"
          : "Sua prospecção começa aqui"}
      </h2>
      <p>
        {filtered
          ? "Ajuste a pesquisa ou os filtros para encontrar outras empresas."
          : "Cadastre a primeira empresa da organização e acompanhe seus contatos e próximas ações."}
      </p>
      <GlassButton asChild variant="outline">
        <Link href={filtered ? "/leads" : "/leads/novo"}>
          {filtered ? "Limpar filtros" : "Cadastrar primeira empresa"}
        </Link>
      </GlassButton>
    </div>
  );
}
export function ExternalLink({ value }: { value: string | null }) {
  const url = safeWebUrl(value);
  return url ? (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      className="text-link"
    >
      {value}
    </a>
  ) : (
    <span>{value || "Não informado"}</span>
  );
}
export function defaultFilters() {
  return filterSchema.parse({});
}
