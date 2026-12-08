"use client";
import { Plus, Trash2 } from "lucide-react";
import { GlassButton } from "@/components/ui/glass-button";
import { DiagnosticField, fieldId, type Choice } from "./fields";
import { emptyFinding, type Draft, type FindingValue } from "./view-model";
import type { Catalogue } from "./types";

export function OpportunitiesEditor({
  draft,
  catalogue,
  change,
  owners,
  errors,
  defaultOwner,
}: {
  draft: Draft;
  catalogue: Catalogue;
  change: (findings: Draft["findings"]) => void;
  owners: Choice[];
  errors: Record<string, string[]>;
  defaultOwner: string | null;
}) {
  return (
    <div className="dd-section-stack">
      <div className="dd-notice">
        <strong>Oportunidades fundamentadas, sem promessas.</strong>
        <p>
          A prioridade comercial não altera a nota digital. As sugestões ficam
          neste diagnóstico; não há envio automático ao Pipeline.
        </p>
      </div>
      {draft.findings.length === 0 && (
        <div className="dd-empty">
          <h3>Nenhuma recomendação por enquanto</h3>
          <p>
            Registre um problema observado e vincule os critérios que sustentam
            a melhoria sugerida. Recomendações não são obrigatórias para salvar
            um rascunho.
          </p>
        </div>
      )}
      {draft.findings.map(({ key, value }, index) => {
        const patch = (p: Partial<FindingValue>) =>
          change(
            draft.findings.map((f) =>
              f.key === key ? { ...f, value: { ...f.value, ...p } } : f,
            ),
          );
        const prefix = `findings.${index}`;
        const ownerOptions = [
          { value: "", label: "Sem responsável proposto" },
          ...owners,
        ];
        if (
          value.proposed_owner_id &&
          !owners.some((o) => o.value === value.proposed_owner_id)
        )
          ownerOptions.push({
            value: value.proposed_owner_id,
            label: "Responsável anterior indisponível — revise a atribuição",
          });
        return (
          <section className="dd-editor-card" key={key}>
            <div className="dd-card-heading">
              <div>
                <p className="eyebrow">RECOMENDAÇÃO {index + 1}</p>
                <h3>
                  {value.proposed_title || "Uma oportunidade para melhorar"}
                </h3>
              </div>
              <GlassButton
                type="button"
                variant="ghost"
                onClick={() =>
                  change(draft.findings.filter((f) => f.key !== key))
                }
                aria-label={`Remover recomendação ${index + 1}`}
              >
                <Trash2 size={16} /> Remover
              </GlassButton>
            </div>
            {(
              [
                { key: "problem", label: "Problema identificado", max: 5000 },
                { key: "recommendation", label: "Recomendação", max: 5000 },
                {
                  key: "basis_note",
                  label: "Fundamentação da recomendação",
                  max: 5000,
                },
                {
                  key: "expected_benefit",
                  label: "Benefício esperado, sem garantia de resultado",
                  max: 2000,
                },
              ] as const
            ).map((f) => (
              <DiagnosticField
                key={f.key}
                name={`${prefix}.${f.key}`}
                label={f.label}
                type="textarea"
                value={value[f.key]}
                onChange={(v) => patch({ [f.key]: v })}
                maxLength={f.max}
                required={f.key !== "expected_benefit"}
                errors={errors}
              />
            ))}
            <div className="dd-form-grid">
              <DiagnosticField
                name={`${prefix}.service_kind`}
                label="Serviço indicado"
                type="select"
                value={value.service_kind}
                onChange={(v) =>
                  patch({ service_kind: v as FindingValue["service_kind"] })
                }
                options={[
                  { value: "site", label: "Criação de site" },
                  { value: "landing_page", label: "Landing page" },
                  { value: "paid_traffic", label: "Tráfego pago" },
                  {
                    value: "google_profile",
                    label: "Otimização do Perfil da Empresa no Google",
                  },
                  { value: "other", label: "Outro" },
                ]}
                errors={errors}
              />
              <DiagnosticField
                name={`${prefix}.commercial_priority`}
                label="Prioridade comercial"
                type="select"
                value={value.commercial_priority}
                onChange={(v) =>
                  patch({
                    commercial_priority:
                      v as FindingValue["commercial_priority"],
                  })
                }
                options={[
                  { value: "low", label: "Baixa" },
                  { value: "medium", label: "Média" },
                  {
                    value: "high",
                    label: "Alta — exige interesse ou prazo confirmado",
                  },
                ]}
                errors={errors}
              />
            </div>
            <DiagnosticField
              name={`${prefix}.priority_reason`}
              label="Motivo da prioridade"
              type="textarea"
              value={value.priority_reason}
              onChange={(v) => patch({ priority_reason: v })}
              maxLength={2000}
              required
              errors={errors}
            />
            <fieldset
              className="dd-basis"
              id={fieldId(`${prefix}.basis_codes`)}
              tabIndex={-1}
              aria-invalid={!!errors[`${prefix}.basis_codes`]}
              aria-describedby={
                errors[`${prefix}.basis_codes`]
                  ? `${fieldId(`${prefix}.basis_codes`)}-error`
                  : undefined
              }
            >
              <legend>
                Critérios que fundamentam a recomendação · obrigatório
              </legend>
              <p>
                Selecione somente critérios avaliados com nota 0, 1 ou 2.
                Anúncios, NE e NA não substituem essa fundamentação.
              </p>
              <details>
                <summary>
                  {value.basis_codes.length} critérios selecionados · escolher
                  fundamentos
                </summary>
                <div className="dd-basis-grid">
                  {catalogue.criteria
                    .filter((c) => c.kind === "score")
                    .map((c) => {
                      const checked = value.basis_codes.includes(
                        c.code as FindingValue["basis_codes"][number],
                      );
                      const evaluated = draft.observations.some(
                        (o) => o.code === c.code && o.evaluation === "scored",
                      );
                      return (
                        <label key={c.code}>
                          <input
                            type="checkbox"
                            checked={checked}
                            disabled={!evaluated && !checked}
                            onChange={(e) =>
                              patch({
                                basis_codes: e.target.checked
                                  ? [
                                      ...value.basis_codes,
                                      c.code as FindingValue["basis_codes"][number],
                                    ]
                                  : value.basis_codes.filter(
                                      (code) => code !== c.code,
                                    ),
                              })
                            }
                          />
                          <span>
                            <b>{c.code}</b> {c.question}
                            {!evaluated && (
                              <small> Critério não avaliado com nota</small>
                            )}
                          </span>
                        </label>
                      );
                    })}
                </div>
              </details>
              {errors[`${prefix}.basis_codes`] && (
                <p
                  id={`${fieldId(`${prefix}.basis_codes`)}-error`}
                  className="dd-field-error"
                >
                  {errors[`${prefix}.basis_codes`].join(" ")}
                </p>
              )}
            </fieldset>
            <div className="dd-form-grid">
              <DiagnosticField
                name={`${prefix}.proposed_title`}
                label="Título de uma futura oportunidade"
                value={value.proposed_title}
                onChange={(v) => patch({ proposed_title: v })}
                maxLength={200}
                errors={errors}
              />
              <DiagnosticField
                name={`${prefix}.proposed_owner_id`}
                label="Responsável proposto"
                type="select"
                value={value.proposed_owner_id}
                onChange={(v) => patch({ proposed_owner_id: v || null })}
                options={ownerOptions}
                errors={errors}
              />
            </div>
            <DiagnosticField
              name={`${prefix}.next_action`}
              label="Próxima ação"
              type="textarea"
              value={value.next_action}
              onChange={(v) => patch({ next_action: v })}
              maxLength={2000}
              errors={errors}
            />
            <DiagnosticField
              name={`${prefix}.next_action_at`}
              label="Prazo da próxima ação"
              type="datetime-local"
              value={value.next_action_at}
              onChange={(v) => patch({ next_action_at: v || null })}
              errors={errors}
            />
            <details className="dd-guidance">
              <summary>Qualificação comercial e informações opcionais</summary>
              <div className="dd-form-grid">
                <DiagnosticField
                  name={`${prefix}.interest`}
                  label="Interesse comercial"
                  type="select"
                  value={value.interest}
                  onChange={(v) =>
                    patch({ interest: v as FindingValue["interest"] })
                  }
                  options={[
                    { value: "unknown", label: "Desconhecido" },
                    { value: "yes", label: "Confirmado" },
                    { value: "no", label: "Não confirmado" },
                  ]}
                  errors={errors}
                />
                <DiagnosticField
                  name={`${prefix}.effort`}
                  label="Esforço estimado"
                  type="select"
                  value={value.effort}
                  onChange={(v) =>
                    patch({ effort: v as FindingValue["effort"] })
                  }
                  options={[
                    { value: "unknown", label: "Desconhecido" },
                    { value: "low", label: "Baixo" },
                    { value: "medium", label: "Médio" },
                    { value: "high", label: "Alto" },
                  ]}
                  errors={errors}
                />
                <DiagnosticField
                  name={`${prefix}.confirmed_deadline`}
                  label="Prazo comercial confirmado"
                  type="date"
                  value={value.confirmed_deadline}
                  onChange={(v) => patch({ confirmed_deadline: v || null })}
                  errors={errors}
                />
                <DiagnosticField
                  name={`${prefix}.interlocutor_note`}
                  label="Interlocutor ou referência comercial"
                  value={value.interlocutor_note}
                  onChange={(v) => patch({ interlocutor_note: v })}
                  maxLength={500}
                  errors={errors}
                />
              </div>
              <DiagnosticField
                name={`${prefix}.qualification_source`}
                label="Origem da qualificação comercial"
                type="textarea"
                value={value.qualification_source}
                onChange={(v) => patch({ qualification_source: v })}
                maxLength={2000}
                errors={errors}
                hint="Obrigatória para prioridade alta ou informações comerciais conhecidas. Registre a fonte sem dados pessoais desnecessários."
              />
              <div className="dd-form-grid">
                <DiagnosticField
                  name={`${prefix}.budget_status`}
                  label="Orçamento"
                  type="select"
                  value={value.budget_status}
                  onChange={(v) =>
                    patch({
                      budget_status: v as FindingValue["budget_status"],
                      budget_amount:
                        v === "unknown" ? null : value.budget_amount,
                    })
                  }
                  options={[
                    { value: "unknown", label: "Desconhecido" },
                    { value: "known", label: "Conhecido" },
                  ]}
                  errors={errors}
                />
                {value.budget_status === "known" && (
                  <DiagnosticField
                    name={`${prefix}.budget_amount`}
                    label="Orçamento conhecido (R$)"
                    type="number"
                    value={value.budget_amount}
                    onChange={(v) =>
                      patch({ budget_amount: v === "" ? null : Number(v) })
                    }
                    required
                    errors={errors}
                  />
                )}
                <DiagnosticField
                  name={`${prefix}.estimated_value`}
                  label="Valor estimado de uma futura oportunidade (R$)"
                  type="number"
                  value={value.estimated_value}
                  onChange={(v) =>
                    patch({ estimated_value: v === "" ? null : Number(v) })
                  }
                  errors={errors}
                />
              </div>
            </details>
          </section>
        );
      })}
      <GlassButton
        type="button"
        variant="outline"
        disabled={draft.findings.length >= 50}
        onClick={() =>
          change([
            ...draft.findings,
            emptyFinding(crypto.randomUUID(), defaultOwner),
          ])
        }
      >
        <Plus size={16} /> Adicionar recomendação
      </GlassButton>
      <p className="dd-muted">
        Até 50 recomendações. Remoções e alterações são gravadas somente ao
        salvar ou finalizar.
      </p>
    </div>
  );
}
