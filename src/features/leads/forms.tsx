"use client";
import Link from "next/link";
import { useActionState, useState } from "react";
import { GlassButton } from "@/components/ui/glass-button";
import { GlassInput } from "@/components/ui/glass-input";
import { saveLead } from "./actions";
import {
  activitySchema,
  companySchema,
  contactSchema,
  interactionSchema,
  priorities,
  statuses,
  states,
  kinds,
} from "./schemas";
import type { LeadState } from "./types";
import { localDateInput, localDateToInstant } from "./activity-dates";

export type Option = { value: string; label: string };
export type Field = {
  name: string;
  label: string;
  type?: string;
  max?: number;
  required?: boolean;
  options?: Option[];
  wide?: boolean;
  help?: string;
};
const options = (values: Record<string, string>): Option[] =>
  Object.entries(values).map(([value, label]) => ({ value, label }));
const contactFields: Field[] = [
  { name: "full_name", label: "Nome do contato", required: true, max: 160 },
  { name: "position", label: "Cargo", max: 120 },
  { name: "email", label: "E-mail", type: "email", max: 254 },
  { name: "phone", label: "Telefone", type: "tel", max: 40 },
  { name: "whatsapp", label: "WhatsApp", type: "tel", max: 40 },
  {
    name: "notes",
    label: "Observações do contato",
    type: "textarea",
    max: 5000,
    wide: true,
  },
];
export function LeadForm({
  intent,
  defaults = {},
  hidden = {},
  assignees = [],
  contacts = [],
  label,
  compact = false,
}: {
  intent: string;
  defaults?: Record<string, string | number | null>;
  hidden?: Record<string, string | number>;
  assignees?: Option[];
  contacts?: Option[];
  label?: string;
  compact?: boolean;
}) {
  let fields: Field[] = [];
  if (intent.startsWith("company-"))
    fields = [
      {
        name: "name",
        label: "Nome da empresa",
        required: true,
        max: 200,
        wide: true,
      },
      { name: "industry", label: "Segmento", max: 120 },
      { name: "city", label: "Cidade", max: 120 },
      {
        name: "state",
        label: "Estado",
        options: states.map((value) => ({ value, label: value })),
      },
      { name: "owner_id", label: "Responsável comercial", options: assignees },
      { name: "phone", label: "Telefone", type: "tel", max: 40 },
      { name: "whatsapp", label: "WhatsApp", type: "tel", max: 40 },
      { name: "email", label: "E-mail", type: "email", max: 254 },
      {
        name: "instagram",
        label: "Instagram",
        max: 200,
        help: "@perfil ou URL do Instagram",
      },
      {
        name: "website",
        label: "Site",
        type: "url",
        max: 500,
        help: "https://suaempresa.com.br",
      },
      {
        name: "priority",
        label: "Prioridade",
        options: options(priorities),
        required: true,
      },
      {
        name: "commercial_status",
        label: "Situação comercial",
        options: options(statuses),
        required: true,
      },
      {
        name: "notes",
        label: "Observações da empresa",
        type: "textarea",
        max: 10000,
        wide: true,
      },
    ];
  else if (intent === "contact") fields = contactFields;
  else if (intent === "interaction")
    fields = [
      {
        name: "kind",
        label: "Tipo de interação",
        options: options(kinds),
        required: true,
      },
      {
        name: "contact_id",
        label: "Contato relacionado (opcional)",
        options: contacts,
      },
      {
        name: "summary",
        label: "O que aconteceu?",
        type: "textarea",
        required: true,
        max: 5000,
        wide: true,
      },
    ];
  else if (intent === "activity")
    fields = [
      {
        name: "title",
        label: "Título da atividade",
        max: 200,
        required: true,
        wide: true,
      },
      {
        name: "due_at",
        label: "Prazo (horário do seu dispositivo)",
        type: "datetime-local",
      },
      { name: "assigned_to", label: "Responsável", options: assignees },
      {
        name: "description",
        label: "Descrição",
        type: "textarea",
        max: 5000,
        wide: true,
      },
    ];
  if (intent === "company-create")
    fields = [
      ...fields,
      ...contactFields.map((f) => ({
        ...f,
        name: `contact_${f.name}`,
        label: `Contato inicial · ${f.label}`,
        required: false,
        help:
          f.name === "full_name"
            ? "Opcional. Preencha o nome se informar outros dados do contato."
            : f.help,
      })),
    ];
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      fields.map((f) => [
        f.name,
        String(
          defaults[f.name] ??
            (f.name === "priority"
              ? "media"
              : f.name === "commercial_status"
                ? "novo"
                : f.name === "kind"
                  ? "nota"
                  : ""),
        ),
      ]),
    ),
  );
  const [nativeValidationFailed, setNativeValidationFailed] = useState(false);
  const [state, action, pending] = useActionState<LeadState, FormData>(
    async (prev, form) => {
      if (intent === "activity") {
        try {
          form.set(
            "due_at",
            localDateToInstant(
              String(form.get("due_at") ?? ""),
              String(form.get("original_due_at") ?? ""),
            ),
          );
        } catch {
          return {
            message: "Revise o prazo da atividade.",
            fields: {
              due_at: [
                "Informe uma data e horário válidos no fuso do seu dispositivo.",
              ],
            },
          };
        }
      }
      const schema = intent.startsWith("company-")
        ? companySchema
        : intent === "contact"
          ? contactSchema
          : intent === "interaction"
            ? interactionSchema
            : intent === "activity"
              ? activitySchema
              : null;
      if (schema) {
        const parsed = schema.safeParse(Object.fromEntries(form));
        if (!parsed.success)
          return {
            message: "Revise os campos indicados.",
            fields: parsed.error.flatten().fieldErrors,
          };
      }
      const result = await saveLead(prev, form);
      if (result.success && !hidden.id && fields.length)
        setValues(
          Object.fromEntries(
            fields.map((f) => [f.name, f.name === "kind" ? "nota" : ""]),
          ),
        );
      return result;
    },
    { message: "" },
  );
  const [confirm, setConfirm] = useState(false);
  return (
    <form
      action={action}
      onInvalidCapture={
        intent === "activity"
          ? () => setNativeValidationFailed(true)
          : undefined
      }
      className={compact ? "lead-inline-form" : "lead-form"}
    >
      <input type="hidden" name="intent" value={intent} />
      {Object.entries(hidden).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      {fields.length > 0 && (
        <div className="lead-form-grid">
          {fields.map((f) => {
            const error = state.fields?.[f.name]?.[0];
            const id = `${intent}-${hidden.id ?? hidden.company_id ?? "new"}-${f.name}`;
            const shared = {
              id,
              name: f.name,
              value: values[f.name] ?? "",
              required: f.required,
              disabled: pending,
              "aria-invalid": !!error,
              "aria-describedby": error
                ? `${id}-error`
                : f.help
                  ? `${id}-help`
                  : undefined,
              onChange: (
                e: React.ChangeEvent<
                  HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement
                >,
              ) => {
                setValues((v) => ({ ...v, [f.name]: e.target.value }));
                setConfirm(false);
                setNativeValidationFailed(false);
              },
            };
            return (
              <div
                key={f.name}
                className={`lead-field ${f.wide ? "lead-field-wide" : ""}`}
              >
                <label htmlFor={id}>
                  {f.label}
                  {f.required && <span aria-hidden="true"> *</span>}
                </label>
                {f.options ? (
                  <select {...shared} className="glass-input">
                    {!f.required && (
                      <option value="">
                        {f.name === "owner_id" || f.name === "assigned_to"
                          ? "Sem responsável"
                          : "Não informado"}
                      </option>
                    )}
                    {f.options.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                ) : f.type === "textarea" ? (
                  <textarea
                    {...shared}
                    maxLength={f.max}
                    rows={4}
                    className="glass-input"
                  />
                ) : (
                  <GlassInput
                    {...shared}
                    type={f.type ?? "text"}
                    step={f.type === "datetime-local" ? "any" : undefined}
                    maxLength={f.max}
                  />
                )}{" "}
                {f.help && <small id={`${id}-help`}>{f.help}</small>}
                {error && (
                  <span id={`${id}-error`} className="lead-field-error">
                    {error}
                  </span>
                )}
              </div>
            );
          })}
        </div>
      )}
      {state.duplicates?.length ? (
        <div className="lead-duplicate">
          <strong>Possíveis duplicidades</strong>
          <p>
            Nome, e-mail, site ou telefone coincidem com registros existentes,
            inclusive arquivados.
          </p>
          <ul>
            {state.duplicates.map((d) => (
              <li key={d.id}>
                <Link
                  href={`/leads/${d.id}`}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {d.name}
                </Link>
              </li>
            ))}
          </ul>
          <label>
            <input
              type="checkbox"
              name="confirm_duplicates"
              value="yes"
              checked={confirm}
              onChange={(e) => setConfirm(e.target.checked)}
            />{" "}
            Conferi os registros e desejo salvar separadamente.
          </label>
        </div>
      ) : null}
      {nativeValidationFailed && (
        <p role="alert" className="form-error">
          Revise os campos: preencha o título e, se informar um prazo, complete
          a data e o horário.
        </p>
      )}
      {state.message && (
        <p
          role={state.success ? "status" : "alert"}
          className={state.success ? "lead-success" : "form-error"}
        >
          {state.message}
        </p>
      )}
      <div className="lead-form-actions">
        <GlassButton disabled={pending} type="submit">
          {pending ? "Salvando…" : (label ?? "Salvar")}
        </GlassButton>
        {intent.startsWith("company-") && (
          <Link
            href={hidden.id ? `/leads/${hidden.id}` : "/leads"}
            className="text-link"
          >
            Cancelar
          </Link>
        )}
      </div>
    </form>
  );
}
export function ActivityForm({
  defaults,
  ...props
}: Omit<React.ComponentProps<typeof LeadForm>, "intent">) {
  // Renderiza o valor UTC sem convertê-lo no servidor, que pode ter outro fuso.
  const [mountedDate, setMountedDate] = useState(false);
  return defaults?.due_at && !mountedDate ? (
    <GlassButton
      variant="outline"
      type="button"
      onClick={() => setMountedDate(true)}
    >
      Editar atividade
    </GlassButton>
  ) : (
    <LeadForm
      key={`${props.hidden?.id ?? "new"}:${props.hidden?.row_version ?? 0}`}
      {...props}
      intent="activity"
      hidden={{
        ...props.hidden,
        original_due_at: String(defaults?.due_at ?? ""),
      }}
      defaults={{
        ...defaults,
        due_at: localDateInput(defaults?.due_at as string | null | undefined),
      }}
    />
  );
}
