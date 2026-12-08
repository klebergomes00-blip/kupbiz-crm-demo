import Link from "next/link";
import { notFound } from "next/navigation";
import { GlassPanel } from "@/components/ui/glass-surface";
import { GlassButton } from "@/components/ui/glass-button";
import { StatusBadge } from "@/components/ui/status-badge";
import {
  ExternalLink,
  LeadsHeading,
  PageLinks,
  Unavailable,
} from "@/features/leads/components";
import { LeadForm, ActivityForm } from "@/features/leads/forms";
import { leadContext } from "@/features/leads/queries";
import {
  idSchema,
  kinds,
  LeadError,
  priorities,
  statuses,
} from "@/features/leads/schemas";
import type { Activity, Contact, Interaction } from "@/features/leads/types";
import { assigneeLabel, assigneeOptions } from "@/features/leads/assignees";
import { GooglePlacesPanel } from "@/features/google-places/panel";
import { publicPlacesAvailability } from "@/features/google-places/config";
const date = (value: string | null) =>
  value
    ? new Date(value).toLocaleString("pt-BR", {
        timeZone: "America/Sao_Paulo",
        dateStyle: "short",
        timeStyle: "short",
      })
    : "Sem prazo";
export default async function LeadDetail({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { repo } = await leadContext();
  const { id } = await params;
  if (!idSchema.safeParse(id).success) notFound();
  const query = await searchParams;
  const section =
    query.section === "interactions" || query.section === "activities"
      ? query.section
      : "contacts";
  const page =
    typeof query.page === "string" && /^\d+$/.test(query.page)
      ? Math.min(10000, Math.max(1, Number(query.page)))
      : 1;
  let company, owners, detail, contactOptions;
  try {
    [company, owners, detail, contactOptions] = await Promise.all([
      repo.company(id),
      repo.assignees(),
      repo.detail(id, section, page),
      section === "interactions"
        ? repo.detail(id, "contacts", 1)
        : Promise.resolve(null),
    ]);
  } catch (error) {
    return (
      <>
        <LeadsHeading title="Detalhes da empresa" back />
        <Unavailable
          message={error instanceof LeadError ? error.message : undefined}
        />
      </>
    );
  }
  if (!company) notFound();
  const ownerOptions = assigneeOptions(owners);
  const name = (userId: string | null) =>
    userId
      ? assigneeLabel(owners.find((m) => m.user_id === userId))
      : "Sem responsável";
  const hidden = { company_id: id };
  return (
    <div className="leads-page">
      <LeadsHeading
        title={company.name}
        description={`Cadastrada em ${date(company.created_at)} · Horários de Brasília`}
        back
      />
      {query.saved === "1" && (
        <p className="lead-success" role="status">
          Empresa salva com sucesso.
        </p>
      )}
      <div className="lead-detail-actions">
        <div className="lead-badges">
          <StatusBadge tone="blue">
            {statuses[company.commercial_status]}
          </StatusBadge>
          <StatusBadge
            tone={
              company.priority === "urgente"
                ? "danger"
                : company.priority === "alta"
                  ? "warning"
                  : "neutral"
            }
          >
            {priorities[company.priority]}
          </StatusBadge>
          {company.archived_at && <StatusBadge>Arquivada</StatusBadge>}
        </div>
        <GlassButton asChild variant="outline">
          <Link href={`/diagnostico-digital?empresa=${id}`}>
            Diagnósticos digitais
          </Link>
        </GlassButton>
        <GlassButton asChild variant="outline">
          <Link href={`/leads/${id}/editar`}>Editar empresa</Link>
        </GlassButton>
      </div>
      <GlassPanel variant="solid" className="lead-overview">
        <h2>Informações comerciais</h2>
        <dl className="lead-data-grid">
          {Object.entries({
            Segmento: company.industry,
            Cidade: company.city,
            Estado: company.state,
            Telefone: company.phone,
            WhatsApp: company.whatsapp,
            "E-mail": company.email,
            Responsável: name(company.owner_id),
          }).map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value || "Não informado"}</dd>
            </div>
          ))}
          <div>
            <dt>Site</dt>
            <dd>
              <ExternalLink value={company.website} />
            </dd>
          </div>
          <div>
            <dt>Instagram</dt>
            <dd>
              <ExternalLink
                value={
                  company.instagram && !company.instagram.startsWith("http")
                    ? `https://www.instagram.com/${company.instagram.replace(/^@/, "")}`
                    : company.instagram
                }
              />
            </dd>
          </div>
        </dl>
        <h3>Observações</h3>
        <p className="lead-preserve">
          {company.notes || "Nenhuma observação registrada."}
        </p>
        <p className="lead-meta">
          Última atualização: {date(company.updated_at)} · Versão{" "}
          {company.row_version}
        </p>
        <details className="lead-details">
          <summary>Organizar registro</summary>
          <p>
            O arquivamento é reversível e preserva contatos, atividades e
            histórico.
          </p>
          <LeadForm
            compact
            intent={company.archived_at ? "restore" : "archive"}
            hidden={{ ...hidden, row_version: company.row_version }}
            label={
              company.archived_at ? "Restaurar empresa" : "Arquivar empresa"
            }
          />
        </details>
      </GlassPanel>
      <GooglePlacesPanel
        company={{
          id: company.id,
          name: company.name,
          city: company.city,
          state: company.state,
          archived: !!company.archived_at,
        }}
        availability={publicPlacesAvailability()}
      />
      <nav className="lead-tabs" aria-label="Dados da empresa">
        {[
          ["contacts", "Contatos"],
          ["interactions", "Histórico e interações"],
          ["activities", "Atividades"],
        ].map(([key, label]) => (
          <Link
            key={key}
            href={`/leads/${id}?section=${key}`}
            aria-current={section === key ? "page" : undefined}
          >
            {label}
          </Link>
        ))}
      </nav>
      <GlassPanel variant="solid" className="lead-section">
        <h2>
          {section === "contacts"
            ? "Pessoas e contatos"
            : section === "interactions"
              ? "Histórico de interações"
              : "Próximas ações e atividades"}
        </h2>
        <p className="lead-meta">
          Somente registros reais desta empresa e organização.{" "}
          {section === "interactions" &&
            "Registros do histórico não podem ser alterados."}
        </p>
        {!detail.rows.length && (
          <p className="lead-section-empty">Nenhum registro nesta página.</p>
        )}
        {section === "contacts" &&
          (detail.rows as Contact[]).map((c) => (
            <article className="lead-record" key={c.id}>
              <h3>
                {c.full_name}{" "}
                {c.archived_at && <StatusBadge>Arquivado</StatusBadge>}
              </h3>
              <p>
                {[c.position, c.email, c.phone, c.whatsapp]
                  .filter(Boolean)
                  .join(" · ") || "Sem dados adicionais."}
              </p>
              {c.notes && <p className="lead-preserve">{c.notes}</p>}
              <details className="lead-details">
                <summary>Editar contato</summary>
                <LeadForm
                  intent="contact"
                  defaults={c}
                  hidden={{ ...hidden, id: c.id, row_version: c.row_version }}
                  label="Salvar contato"
                />
              </details>
            </article>
          ))}
        {section === "interactions" &&
          (detail.rows as Interaction[]).map((i) => (
            <article className="lead-record" key={i.id}>
              <div className="lead-record-heading">
                <StatusBadge tone="blue">
                  {kinds[i.kind as keyof typeof kinds] || "Interação"}
                </StatusBadge>
                <small>{date(i.occurred_at)}</small>
              </div>
              <p className="lead-preserve">{i.summary}</p>
              <small>
                Registrado por {name(i.created_by)}
                {i.contact_id ? " · Contato vinculado" : ""}
              </small>
            </article>
          ))}
        {section === "activities" &&
          (detail.rows as Activity[]).map((a) => (
            <article className="lead-record" key={a.id}>
              <div className="lead-record-heading">
                <h3>{a.title}</h3>
                <StatusBadge tone={a.completed_at ? "success" : "blue"}>
                  {a.completed_at ? "Concluída" : "Aberta"}
                </StatusBadge>
              </div>
              <p>
                Prazo: {date(a.due_at)} · {name(a.assigned_to)}
              </p>
              {a.description && (
                <p className="lead-preserve">{a.description}</p>
              )}
              {a.completed_at && <p>Conclusão: {date(a.completed_at)}</p>}
              <LeadForm
                compact
                intent={a.completed_at ? "reopen" : "complete"}
                hidden={{ ...hidden, id: a.id, row_version: a.row_version }}
                label={
                  a.completed_at ? "Reabrir atividade" : "Marcar como concluída"
                }
              />
              <details className="lead-details">
                <summary>Alterar atividade</summary>
                <ActivityForm
                  defaults={a}
                  hidden={{ ...hidden, id: a.id, row_version: a.row_version }}
                  assignees={ownerOptions}
                  label="Salvar atividade"
                />
              </details>
            </article>
          ))}
        <PageLinks
          page={page}
          size={20}
          count={detail.count}
          href={(p) => `/leads/${id}?section=${section}&page=${p}`}
        />
      </GlassPanel>
      <GlassPanel className="lead-form-panel">
        <h2>
          {section === "contacts"
            ? "Adicionar contato"
            : section === "interactions"
              ? "Registrar interação"
              : "Adicionar atividade"}
        </h2>
        {section === "contacts" ? (
          <LeadForm
            intent="contact"
            hidden={hidden}
            label="Adicionar contato"
          />
        ) : section === "activities" ? (
          <ActivityForm
            hidden={hidden}
            assignees={ownerOptions}
            label="Adicionar atividade"
          />
        ) : (
          <>
            <p className="lead-meta">
              O vínculo é opcional. O seletor mostra até 20 contatos mais
              recentes.
            </p>
            <LeadForm
              intent="interaction"
              hidden={hidden}
              contacts={((contactOptions?.rows as Contact[]) ?? []).map(
                (c) => ({ value: c.id, label: c.full_name }),
              )}
              label="Registrar no histórico"
            />
          </>
        )}
      </GlassPanel>
    </div>
  );
}
