"use client";
import { GlassButton } from "@/components/ui/glass-button";
import { StatusBadge } from "@/components/ui/status-badge";
import { DiagnosticField } from "./fields";
import {
  allowsNA,
  categoryLabels,
  channelLabels,
  type Draft,
  type ObservationValue,
} from "./view-model";
import type { Catalogue, Category } from "./types";

type Source = {
  evidence: string;
  source_url: string | null;
  observed_at: string | null;
};
function Sources({
  prefix,
  value,
  change,
  errors,
  required = false,
}: {
  prefix: string;
  value: Source;
  change: (patch: Partial<Source>) => void;
  errors: Record<string, string[]>;
  required?: boolean;
}) {
  return (
    <>
      <DiagnosticField
        name={`${prefix}.evidence`}
        label="Evidência observada"
        type="textarea"
        value={value.evidence}
        onChange={(v) => change({ evidence: v })}
        required={required}
        maxLength={5000}
        errors={errors}
        hint="Descreva o que foi verificado. Evite dados de pacientes e informações pessoais desnecessárias."
      />
      <div className="dd-form-grid">
        <DiagnosticField
          name={`${prefix}.source_url`}
          label="URL da fonte"
          type="url"
          value={value.source_url}
          onChange={(v) => change({ source_url: v || null })}
          maxLength={2048}
          errors={errors}
        />
        <DiagnosticField
          name={`${prefix}.observed_at`}
          label="Data e horário da observação"
          type="datetime-local"
          value={value.observed_at}
          onChange={(v) => change({ observed_at: v || null })}
          required={required}
          errors={errors}
        />
      </div>
    </>
  );
}
export function AssessmentEditor({
  draft,
  catalogue,
  selected,
  select,
  change,
  errors,
  onAbsence,
}: {
  draft: Draft;
  catalogue: Catalogue;
  selected: Category | "ads";
  select: (value: Category | "ads") => void;
  change: (patch: Partial<Draft>) => void;
  errors: Record<string, string[]>;
  onAbsence: (channel: "google" | "social" | "web") => void;
}) {
  const channelIndex = draft.channels.findIndex((c) => c.channel === selected);
  const channel = draft.channels[channelIndex];
  return (
    <>
      <nav className="dd-category-nav" aria-label="Categorias da avaliação">
        {Object.entries(categoryLabels).map(([key, label]) => (
          <button
            key={key}
            type="button"
            aria-pressed={selected === key}
            onClick={() => select(key as Category)}
          >
            {label}
          </button>
        ))}
        <button
          type="button"
          aria-pressed={selected === "ads"}
          onClick={() => select("ads")}
        >
          Publicidade <span>sem nota</span>
        </button>
      </nav>
      {selected === "ads" ? (
        <div className="dd-section-stack">
          <p className="dd-notice">
            As consultas de anúncios são observações complementares. Não
            localizar anúncios no escopo não comprova sua ausência e não afeta a
            nota digital.
          </p>
          {draft.ads.map((ad, index) => {
            const changeAd = (patch: Partial<Draft["ads"][number]>) =>
              change({
                ads: draft.ads.map((a, i) =>
                  i === index ? { ...a, ...patch } : a,
                ),
              });
            return (
              <section
                className="dd-editor-card"
                key={ad.platform}
                aria-labelledby={`ads-${ad.platform}`}
              >
                <div className="dd-card-heading">
                  <div>
                    <p className="eyebrow">OBSERVAÇÃO COMPLEMENTAR</p>
                    <h3 id={`ads-${ad.platform}`}>
                      {ad.platform === "meta" ? "Meta Ads" : "Google Ads"}
                    </h3>
                  </div>
                  <StatusBadge>Sem pontuação</StatusBadge>
                </div>
                <DiagnosticField
                  name={`ads.${index}.status`}
                  label="Resultado da consulta"
                  type="select"
                  value={ad.status}
                  onChange={(v) => changeAd({ status: v as typeof ad.status })}
                  options={[
                    { value: "not_evaluated", label: "Não avaliado" },
                    { value: "observed", label: "Observado" },
                    {
                      value: "not_found_in_scope",
                      label: "Não localizado no escopo",
                    },
                    { value: "inconclusive", label: "Inconclusivo" },
                  ]}
                  errors={errors}
                />
                <div className="dd-form-grid">
                  <DiagnosticField
                    name={`ads.${index}.advertiser_query`}
                    label="Anunciante ou termo consultado"
                    value={ad.advertiser_query}
                    onChange={(v) => changeAd({ advertiser_query: v })}
                    maxLength={500}
                    required={ad.status !== "not_evaluated"}
                    errors={errors}
                  />
                  <DiagnosticField
                    name={`ads.${index}.region`}
                    label="Região da consulta"
                    value={ad.region}
                    onChange={(v) => changeAd({ region: v })}
                    maxLength={160}
                    required={ad.status !== "not_evaluated"}
                    errors={errors}
                  />
                </div>
                <DiagnosticField
                  name={`ads.${index}.filters`}
                  label="Filtros e escopo utilizado"
                  type="textarea"
                  value={ad.filters}
                  onChange={(v) => changeAd({ filters: v })}
                  maxLength={2000}
                  required={ad.status !== "not_evaluated"}
                  errors={errors}
                />
                <div className="dd-form-grid">
                  <DiagnosticField
                    name={`ads.${index}.period_start`}
                    label="Início do período consultado"
                    type="date"
                    value={ad.period_start}
                    onChange={(v) => changeAd({ period_start: v || null })}
                    errors={errors}
                  />
                  <DiagnosticField
                    name={`ads.${index}.period_end`}
                    label="Fim do período consultado"
                    type="date"
                    value={ad.period_end}
                    onChange={(v) => changeAd({ period_end: v || null })}
                    errors={errors}
                  />
                </div>
                <Sources
                  prefix={`ads.${index}`}
                  value={ad}
                  change={changeAd}
                  required={ad.status !== "not_evaluated"}
                  errors={errors}
                />
                <DiagnosticField
                  name={`ads.${index}.limitation`}
                  label="Limitação ou motivo da evidência inconclusiva"
                  type="textarea"
                  value={ad.limitation}
                  onChange={(v) => changeAd({ limitation: v })}
                  maxLength={2000}
                  required={ad.status === "inconclusive"}
                  errors={errors}
                />
                <p className="dd-muted">
                  {
                    catalogue.criteria.find(
                      (c) =>
                        c.code ===
                        (ad.platform === "meta"
                          ? "ADS-META-01"
                          : "ADS-GOOGLE-01"),
                    )?.evidence_guidance
                  }
                </p>
              </section>
            );
          })}
        </div>
      ) : (
        <div className="dd-section-stack">
          {channel && (
            <section className="dd-editor-card dd-channel-card">
              <div className="dd-card-heading">
                <div>
                  <p className="eyebrow">CONTEXTO DO CANAL</p>
                  <h3>{channelLabels[channel.channel]}</h3>
                </div>
                <StatusBadge tone="blue">Observação manual</StatusBadge>
              </div>
              <DiagnosticField
                label="Presença do canal"
                name={`channels.${channelIndex}.presence`}
                type="select"
                value={channel.presence}
                onChange={(v) =>
                  change({
                    channels: draft.channels.map((c, i) =>
                      i === channelIndex
                        ? { ...c, presence: v as typeof c.presence }
                        : c,
                    ),
                  })
                }
                options={[
                  { value: "unknown", label: "Ainda não confirmado" },
                  { value: "present", label: "Presente" },
                  { value: "absent", label: "Ausência confirmada" },
                  ...(channel.channel !== "web"
                    ? [
                        {
                          value: "not_applicable",
                          label: "Não aplicável — exige fundamentação",
                        },
                      ]
                    : []),
                ]}
                errors={errors}
              />
              <Sources
                prefix={`channels.${channelIndex}`}
                value={channel}
                change={(patch) =>
                  change({
                    channels: draft.channels.map((c, i) =>
                      i === channelIndex ? { ...c, ...patch } : c,
                    ),
                  })
                }
                required={channel.presence !== "unknown"}
                errors={errors}
              />
              {channel.presence === "absent" && (
                <div className="dd-notice">
                  <p>
                    Ausência confirmada mantém zero no critério inicial e NA nos
                    dependentes. Buscar e não encontrar, isoladamente, não
                    confirma ausência.
                  </p>
                  <GlassButton
                    type="button"
                    variant="outline"
                    onClick={() => onAbsence(channel.channel)}
                  >
                    Aplicar ausência confirmada aos critérios
                  </GlassButton>
                  <small>
                    Altera somente o rascunho local, copiando esta evidência e
                    data. Salve para registrar.
                  </small>
                </div>
              )}
            </section>
          )}
          {catalogue.criteria
            .filter((c) => c.kind === "score" && c.category === selected)
            .map((criterion) => {
              const index = draft.observations.findIndex(
                (o) => o.code === criterion.code,
              );
              const observation = draft.observations[index];
              if (!observation) return null;
              const update = (patch: Partial<ObservationValue>) =>
                change({
                  observations: draft.observations.map((o, i) =>
                    i === index ? { ...o, ...patch } : o,
                  ),
                });
              const selectedValue =
                observation.evaluation === "scored"
                  ? String(observation.score)
                  : observation.evaluation;
              return (
                <section
                  className="dd-editor-card"
                  key={criterion.code}
                  aria-labelledby={`question-${criterion.code}`}
                >
                  <div className="dd-card-heading">
                    <span className="dd-criterion-code">{criterion.code}</span>
                    <StatusBadge
                      tone={
                        observation.evaluation === "scored" ? "blue" : "neutral"
                      }
                    >
                      {observation.evaluation === "scored"
                        ? `Nota ${observation.score}`
                        : observation.evaluation === "not_applicable"
                          ? "Não aplicável"
                          : "Não avaliado"}
                    </StatusBadge>
                  </div>
                  <h3 id={`question-${criterion.code}`}>
                    {criterion.question}
                  </h3>
                  <DiagnosticField
                    name={`observations.${index}.evaluation`}
                    label="Avaliação do critério"
                    type="select"
                    value={selectedValue}
                    onChange={(v) =>
                      update(
                        v === "not_evaluated" || v === "not_applicable"
                          ? { evaluation: v, score: null }
                          : {
                              evaluation: "scored",
                              score: Number(v) as 0 | 1 | 2,
                            },
                      )
                    }
                    options={[
                      { value: "not_evaluated", label: "NE · Não avaliado" },
                      { value: "0", label: "0 · Condição inicial" },
                      { value: "1", label: "1 · Condição intermediária" },
                      { value: "2", label: "2 · Condição completa" },
                      ...(criterion.allows_na
                        ? [
                            {
                              value: "not_applicable",
                              label: "NA · Não aplicável",
                              disabled: !allowsNA(
                                criterion.code,
                                catalogue,
                                draft,
                              ),
                            },
                          ]
                        : []),
                    ]}
                    errors={errors}
                  />
                  {errors[`observations.${index}.score`]?.map((message) => (
                    <p className="dd-field-error" key={message}>
                      {message}
                    </p>
                  ))}
                  <div className="dd-score-rules">
                    {[
                      criterion.score_0,
                      criterion.score_1,
                      criterion.score_2,
                    ].map((rule, i) => (
                      <div key={i}>
                        <b>{i}</b>
                        <p>{rule}</p>
                      </div>
                    ))}
                  </div>
                  <details className="dd-guidance">
                    <summary>Orientações e aplicabilidade</summary>
                    <p>
                      <strong>Não avaliado:</strong>{" "}
                      {criterion.not_evaluated_when}
                    </p>
                    <p>
                      <strong>Não aplicável:</strong>{" "}
                      {criterion.not_applicable_when}
                    </p>
                    <p>
                      <strong>Evidência recomendada:</strong>{" "}
                      {criterion.evidence_guidance}
                    </p>
                    {!allowsNA(criterion.code, catalogue, draft) && (
                      <p>
                        NA não está disponível na condição atual deste canal.
                      </p>
                    )}
                  </details>
                  <DiagnosticField
                    name={`observations.${index}.observed_value`}
                    label="Dados observados"
                    type="textarea"
                    value={observation.observed_value}
                    onChange={(v) => update({ observed_value: v })}
                    maxLength={5000}
                    errors={errors}
                  />
                  <Sources
                    prefix={`observations.${index}`}
                    value={observation}
                    change={update}
                    required={observation.evaluation !== "not_evaluated"}
                    errors={errors}
                  />
                  <DiagnosticField
                    name={`observations.${index}.justification`}
                    label="Justificativa da não aplicabilidade"
                    type="textarea"
                    value={observation.justification}
                    onChange={(v) => update({ justification: v })}
                    maxLength={2000}
                    required={observation.evaluation === "not_applicable"}
                    errors={errors}
                  />
                </section>
              );
            })}
        </div>
      )}
    </>
  );
}
