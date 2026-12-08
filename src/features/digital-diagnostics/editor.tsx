"use client";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  LockKeyhole,
  Save,
  ShieldCheck,
} from "lucide-react";
import { GlassPanel } from "@/components/ui/glass-surface";
import { GlassButton } from "@/components/ui/glass-button";
import { GlassModal } from "@/components/ui/glass-modal";
import { StatusBadge } from "@/components/ui/status-badge";
import { DiagnosticField, fieldId, type Choice } from "./fields";
import { AssessmentEditor } from "./assessment-editor";
import { OpportunitiesEditor } from "./opportunities-editor";
import { mutateDiagnostic } from "./actions";
import {
  applyConfirmedAbsence,
  groupReadinessIssues,
  issueForField,
  criterionCompletion,
  draftFromDetail,
  mutationForDraft,
  progress,
  validationIssues,
  type Draft,
  type ReadinessIssue,
} from "./view-model";
import type {
  Catalogue,
  Category,
  Diagnostic,
  DiagnosticDetail,
} from "./types";

const steps = [
  { title: "Informações iniciais", description: "Contexto e referência" },
  { title: "Avaliação digital", description: "Critérios e publicidade" },
  { title: "Oportunidades", description: "Melhorias fundamentadas" },
  { title: "Revisão e finalização", description: "Pendências e resumo" },
];
function PendingIssues({
  issues,
  visit,
}: {
  issues: ReadinessIssue[];
  visit: (issue: ReadinessIssue) => void;
}) {
  return (
    <section className="dd-pending-list" aria-label="Pendências para finalizar">
      <h3>O que falta revisar</h3>
      <p>Expanda um grupo e use Corrigir para ir ao campo indicado.</p>
      {groupReadinessIssues(issues).map((group) => (
        <details className="dd-pending-group" key={group.id}>
          <summary>
            <strong>{group.label}</strong>
            <span>
              {group.issues.length}{" "}
              {group.issues.length === 1 ? "pendência" : "pendências"}
            </span>
          </summary>
          {group.issues.length ? (
            <ul>
              {group.issues.map((issue, index) => (
                <li key={`${issue.field}-${index}`}>
                  <p>{issue.message}</p>
                  <button
                    type="button"
                    onClick={() => visit(issue)}
                    aria-label={`Corrigir: ${issue.message}`}
                  >
                    Corrigir <ArrowRight size={14} aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="dd-muted">Sem pendências neste grupo.</p>
          )}
        </details>
      ))}
    </section>
  );
}
export function DiagnosticEditor({
  company,
  catalogue,
  reference,
  detail,
  owners,
  previous,
  defaultOwner,
}: {
  company: { id: string; name: string };
  catalogue: Catalogue;
  reference: string;
  detail?: DiagnosticDetail;
  owners: Choice[];
  previous: Pick<Diagnostic, "id" | "title" | "status">[];
  defaultOwner: string | null;
}) {
  const router = useRouter();
  const [draft, setDraft] = useState(() =>
    draftFromDetail(catalogue, reference, detail),
  );
  const [version, setVersion] = useState(detail?.diagnostic.row_version ?? 0);
  const [step, setStep] = useState(0);
  const [category, setCategory] = useState<Category | "ads">("google");
  const [dirty, setDirty] = useState(false);
  const [findingsChanged, setFindingsChanged] = useState(false);
  const [attemptIssues, setAttemptIssues] = useState<ReadinessIssue[]>([]);
  const [feedback, setFeedback] = useState<{
    message: string;
    error: boolean;
    session?: boolean;
  } | null>(null);
  const [locked, setLocked] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [pending, startTransition] = useTransition();
  const busy = useRef(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const [focusTarget, setFocusTarget] = useState<{ field?: string } | null>(
    null,
  );
  const readiness = useMemo(
    () => validationIssues(draft, catalogue, company.id, true),
    [draft, catalogue, company.id],
  );
  const completed = progress(draft);
  const completion = criterionCompletion(draft, readiness);
  const errors = Object.fromEntries(
    attemptIssues
      .filter((i) => i.field)
      .map((i) => [
        i.field!,
        attemptIssues.filter((x) => x.field === i.field).map((x) => x.message),
      ]),
  );
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  useEffect(() => {
    heading.current?.focus();
  }, [step]);
  useEffect(() => {
    if (!focusTarget) return;
    const target = focusTarget.field
      ? document.getElementById(
          fieldId(focusTarget.field.replace(/\.score$/, ".evaluation")),
        )
      : null;
    if (target) {
      for (
        let parent = target.parentElement;
        parent;
        parent = parent.parentElement
      )
        if (parent.tagName === "DETAILS")
          (parent as HTMLDetailsElement).open = true;
      target.querySelectorAll("details").forEach((details) => {
        details.open = true;
      });
      target.scrollIntoView?.({ block: "center" });
    }
    (target ?? heading.current)?.focus();
  }, [focusTarget]);
  const change = (patch: Partial<Draft>) => {
    setDraft((current) => ({ ...current, ...patch }));
    setDirty(true);
    setFeedback(null);
    setAttemptIssues([]);
  };
  function visit(issue: ReadinessIssue) {
    setStep(issue.step);
    if (issue.category) setCategory(issue.category);
    setFocusTarget({ field: issue.field });
  }
  function save(finalize = false) {
    if (busy.current || locked) return;
    const issues = validationIssues(draft, catalogue, company.id, finalize);
    if (issues.length) {
      setAttemptIssues(issues);
      setFeedback({
        message:
          "Revise as pendências indicadas. Rascunhos aceitam NE; avaliações preenchidas precisam de evidência.",
        error: true,
      });
      visit(issues[0]);
      return;
    }
    if (finalize && !detail) {
      setFeedback({
        message:
          "Crie o rascunho antes de finalizar para obter a versão validada pelo servidor.",
        error: true,
      });
      return;
    }
    busy.current = true;
    startTransition(async () => {
      try {
        const request = mutationForDraft(
          draft,
          company.id,
          detail ? { id: detail.diagnostic.id, version } : undefined,
          finalize ? "finalize" : "save",
          findingsChanged,
        );
        const result = await mutateDiagnostic(request);
        if (!result.success) {
          setFeedback({
            message: result.message,
            error: true,
            session: result.code === "SESSION_EXPIRED",
          });
          if (result.fields)
            setAttemptIssues(
              Object.entries(result.fields).flatMap(([field, messages]) =>
                messages.map((message) =>
                  issueForField(message, field, draft, catalogue),
                ),
              ),
            );
          if (result.code !== "VALIDATION") setLocked(true);
          return;
        }
        setDirty(false);
        setLocked(true);
        setVersion(result.result.row_version);
        setFeedback({ message: result.message, error: false });
        if (!detail)
          router.replace(
            `/diagnostico-digital/${result.result.id}?empresa=${company.id}`,
          );
        router.refresh();
      } catch {
        setLocked(true);
        setFeedback({
          message:
            "Não foi possível confirmar a resposta. Recarregue para conferir o estado salvo antes de tentar novamente.",
          error: true,
        });
      } finally {
        busy.current = false;
        setConfirm(false);
      }
    });
  }
  return (
    <div className="dd-workspace">
      <aside className="dd-wizard-rail">
        <div className="dd-rail-heading">
          <span className="dd-icon">
            <ShieldCheck size={22} />
          </span>
          <div>
            <strong>Análise com evidências</strong>
            <small>Catálogo {catalogue.version}</small>
          </div>
        </div>
        <nav aria-label="Etapas do diagnóstico">
          {steps.map((item, index) => (
            <button
              type="button"
              key={item.title}
              aria-current={step === index ? "step" : undefined}
              disabled={pending || locked}
              onClick={() => setStep(index)}
            >
              <span>{index + 1}</span>
              <div>
                <strong>{item.title}</strong>
                <small>{item.description}</small>
              </div>
            </button>
          ))}
        </nav>
        <div className="dd-rail-progress">
          <div>
            <strong>
              {completed.decided}/{completed.total}
            </strong>
            <span>decisões selecionadas</span>
          </div>
          <progress
            value={completed.decided}
            max={completed.total}
            aria-label="Critérios com decisão, incluindo não aplicáveis"
          />
          <p>
            {completed.scored} com nota · {completed.excluded} não aplicáveis
          </p>
          <p>
            {completion.complete} critérios completos com evidências válidas ·{" "}
            {completion.pending} critérios ainda pendentes
          </p>
          <small>Progresso de preenchimento. Não é pontuação digital.</small>
        </div>
        <div className="dd-rail-note">
          <LockKeyhole size={16} />
          <p>
            Salve no seu ritmo. A finalização preserva uma análise imutável.
          </p>
        </div>
      </aside>
      <div className="dd-editor-main">
        <GlassPanel variant="solid">
          <div className="dd-editor-heading">
            <div>
              <p className="eyebrow">ETAPA {step + 1} DE 4</p>
              <h2 tabIndex={-1} ref={heading}>
                {steps[step].title}
              </h2>
              <p>{company.name}</p>
            </div>
            <StatusBadge tone={dirty ? "warning" : "blue"}>
              {dirty
                ? "Alterações não salvas"
                : detail
                  ? `Rascunho · revisão ${version}`
                  : "Novo rascunho"}
            </StatusBadge>
          </div>
          <form
            method="post"
            noValidate
            onSubmit={(event) => {
              event.preventDefault();
              save();
            }}
            aria-label="Editor de diagnóstico digital"
          >
            <fieldset disabled={pending || locked} className="dd-form-body">
              {step === 0 && (
                <div className="dd-section-stack">
                  <div className="dd-notice">
                    <strong>
                      Um diagnóstico rápido também pode ser um rascunho.
                    </strong>
                    <p>
                      Comece pelo contexto. Deixe critérios como Não avaliado
                      enquanto reunir evidências. Nada é gravado até você
                      salvar.
                    </p>
                  </div>
                  <DiagnosticField
                    name="title"
                    label="Título do diagnóstico"
                    value={draft.title}
                    onChange={(v) => change({ title: v })}
                    maxLength={200}
                    required
                    errors={errors}
                  />
                  <DiagnosticField
                    name="reference_at"
                    label="Data e horário de referência"
                    type="datetime-local"
                    value={draft.reference_at}
                    onChange={(v) => change({ reference_at: v })}
                    required
                    errors={errors}
                  />
                  {!detail && (
                    <DiagnosticField
                      name="previous_diagnostic_id"
                      label="Análise anterior finalizada (opcional)"
                      type="select"
                      value={draft.previous_diagnostic_id}
                      onChange={(v) =>
                        change({ previous_diagnostic_id: v || null })
                      }
                      options={[
                        {
                          value: "",
                          label: "Primeira análise ou sem vínculo anterior",
                        },
                        ...previous
                          .filter((d) => d.status === "finalized")
                          .map((d) => ({ value: d.id, label: d.title })),
                      ]}
                      errors={errors}
                      hint="São mostradas as análises finalizadas mais recentes. O histórico completo continua na lista da empresa."
                    />
                  )}
                  <DiagnosticField
                    name="commercial_summary"
                    label="Notas para o resumo comercial"
                    type="textarea"
                    value={draft.commercial_summary}
                    onChange={(v) => change({ commercial_summary: v })}
                    maxLength={10000}
                    rows={5}
                    errors={errors}
                    hint="Opcional no rascunho. Será necessário revisar e preencher antes da finalização."
                  />
                  <div className="dd-info-grid">
                    <div>
                      <span className="eyebrow">ESCOPO</span>
                      <strong>4 categorias</strong>
                      <p>Google, redes sociais, sites e posicionamento.</p>
                    </div>
                    <div>
                      <span className="eyebrow">MÉTODO</span>
                      <strong>20 critérios + 2 anúncios</strong>
                      <p>
                        Observação manual, sem notas automáticas ou promessas.
                      </p>
                    </div>
                  </div>
                </div>
              )}
              {step === 1 && (
                <AssessmentEditor
                  draft={draft}
                  catalogue={catalogue}
                  selected={category}
                  select={setCategory}
                  change={change}
                  errors={errors}
                  onAbsence={(channel) => {
                    try {
                      const updated = applyConfirmedAbsence(
                        draft,
                        catalogue,
                        channel,
                      );
                      change({ observations: updated.observations });
                      setFeedback({
                        message:
                          "Ausência aplicada aos critérios locais. Confira as evidências e salve o rascunho.",
                        error: false,
                      });
                    } catch {
                      setFeedback({
                        message:
                          "Registre a ausência confirmada, a evidência e a data do canal antes de aplicar.",
                        error: true,
                      });
                    }
                  }}
                />
              )}
              {step === 2 && (
                <OpportunitiesEditor
                  draft={draft}
                  catalogue={catalogue}
                  owners={owners}
                  defaultOwner={defaultOwner}
                  errors={errors}
                  change={(findings) => {
                    setFindingsChanged(true);
                    change({ findings });
                  }}
                />
              )}
              {step === 3 && (
                <div className="dd-section-stack">
                  <div className="dd-review-overview">
                    <span className="dd-icon">
                      <ShieldCheck size={26} />
                    </span>
                    <div>
                      <h3>Revisar antes de consolidar</h3>
                      <p>
                        {completed.scored} critérios com nota ·{" "}
                        {completed.excluded} NA ·{" "}
                        {completed.total - completed.decided} NE
                      </p>
                      <p>
                        {completed.decided} decisões selecionadas ·{" "}
                        {completion.complete} critérios completos com evidências
                        válidas · {completion.pending} critérios ainda pendentes
                      </p>
                      <p>
                        Sem nota oficial enquanto este diagnóstico for rascunho.
                      </p>
                    </div>
                  </div>
                  <DiagnosticField
                    name="commercial_summary"
                    label="Resumo comercial do diagnóstico"
                    value={draft.commercial_summary}
                    onChange={(v) => change({ commercial_summary: v })}
                    maxLength={10000}
                    type="textarea"
                    rows={6}
                    required
                    errors={errors}
                    hint="Relacione os problemas e oportunidades observados, com linguagem clara e sem promessas de resultado."
                  />
                  <div className="dd-review-counts">
                    <div>
                      <strong>{draft.findings.length}</strong>
                      <span>recomendações cadastradas a revisar</span>
                    </div>
                    <div>
                      <strong>{readiness.length}</strong>
                      <span>pendências para finalizar</span>
                    </div>
                  </div>
                  {readiness.length ? (
                    <PendingIssues issues={readiness} visit={visit} />
                  ) : (
                    <p className="dd-success" role="status">
                      <Check size={17} /> Preenchimento pronto para a validação
                      final do banco.
                    </p>
                  )}
                  <p className="dd-muted">
                    A pontuação será calculada exclusivamente pelo PostgreSQL. A
                    validação visual não substitui as regras do banco. Finalizar
                    impede novas edições de conteúdo.
                  </p>
                  {!detail && (
                    <p className="dd-notice">
                      Primeiro crie o rascunho para obter o identificador e a
                      versão. Depois confirme a finalização.
                    </p>
                  )}
                </div>
              )}
            </fieldset>
            {attemptIssues.length > 0 && (
              <div className="dd-validation" role="alert">
                <strong>Revise os campos</strong>
                <PendingIssues issues={attemptIssues} visit={visit} />
                {attemptIssues.length > 12 && (
                  <p>Há outras pendências na etapa de revisão.</p>
                )}
              </div>
            )}
            {feedback && (
              <div
                className={feedback.error ? "dd-error" : "dd-success"}
                role={feedback.error ? "alert" : "status"}
              >
                <p>{feedback.message}</p>
                {feedback.session && (
                  <Link href="/login">Entrar novamente</Link>
                )}
                {locked && feedback.error && !detail && (
                  <GlassButton asChild variant="outline">
                    <Link href={`/diagnostico-digital?empresa=${company.id}`}>
                      Conferir diagnósticos salvos da empresa antes de criar
                      outro
                    </Link>
                  </GlassButton>
                )}
                {locked && feedback.error && detail && (
                  <GlassButton
                    type="button"
                    variant="outline"
                    onClick={() => window.location.reload()}
                  >
                    Descartar alterações locais e recarregar
                  </GlassButton>
                )}
              </div>
            )}
            <div className="dd-editor-footer">
              <div>
                <GlassButton
                  type="button"
                  variant="ghost"
                  disabled={step === 0 || pending || locked}
                  onClick={() => setStep((s) => s - 1)}
                >
                  <ArrowLeft size={15} /> Anterior
                </GlassButton>
                {step < 3 && (
                  <GlassButton
                    type="button"
                    variant="outline"
                    disabled={pending || locked}
                    onClick={() => setStep((s) => s + 1)}
                  >
                    Próxima etapa <ArrowRight size={15} />
                  </GlassButton>
                )}
              </div>
              <div>
                <GlassButton
                  type="submit"
                  variant="outline"
                  disabled={pending || locked}
                >
                  <Save size={16} />
                  {pending
                    ? "Salvando…"
                    : detail
                      ? "Salvar rascunho"
                      : "Criar rascunho"}
                </GlassButton>
                {step === 3 && detail && (
                  <GlassButton
                    type="button"
                    disabled={pending || locked || readiness.length > 0}
                    onClick={() => setConfirm(true)}
                  >
                    <ShieldCheck size={16} /> Finalizar diagnóstico
                  </GlassButton>
                )}
              </div>
            </div>
          </form>
        </GlassPanel>
        <p className="dd-footnote">
          Datas exibidas nos campos usam o fuso do seu dispositivo. Os registros
          preservam instantes com fuso. Nenhuma oportunidade é enviada
          automaticamente ao Pipeline.
        </p>
      </div>
      <GlassModal
        open={confirm}
        onOpenChange={(open) => {
          if (!pending) setConfirm(open);
        }}
        title="Finalizar este diagnóstico?"
        description="A nota oficial será calculada pelo banco. O conteúdo finalizado não poderá ser editado."
      >
        <p>
          Confirme que as evidências, o resumo e as recomendações de{" "}
          <strong>{company.name}</strong> foram revisados. As alterações locais
          serão enviadas junto à finalização.
        </p>
        <div className="dd-modal-actions">
          <GlassButton
            type="button"
            variant="outline"
            disabled={pending}
            onClick={() => setConfirm(false)}
          >
            Continuar revisando
          </GlassButton>
          <GlassButton
            type="button"
            disabled={pending || locked || readiness.length > 0}
            onClick={() => save(true)}
          >
            {pending ? "Finalizando…" : "Confirmar finalização"}
          </GlassButton>
        </div>
      </GlassModal>
    </div>
  );
}
