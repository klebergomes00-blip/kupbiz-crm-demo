"use client";
import { useState, useSyncExternalStore } from "react";
import { GlassInput } from "@/components/ui/glass-input";
import {
  localDateInput,
  localDateToInstant,
} from "@/features/leads/activity-dates";

const subscribe = () => () => {};
export const fieldId = (name: string) =>
  `dd-${name.replace(/[^a-zA-Z0-9_-]/g, "-")}`;
export type Choice = { value: string; label: string; disabled?: boolean };
export function DiagnosticField({
  label,
  name,
  value,
  onChange,
  type = "text",
  options,
  maxLength,
  required,
  hint,
  errors = {},
  rows = 3,
}: {
  label: string;
  name: string;
  value: string | number | null;
  onChange: (value: string) => void;
  type?:
    | "text"
    | "textarea"
    | "select"
    | "datetime-local"
    | "date"
    | "number"
    | "url";
  options?: Choice[];
  maxLength?: number;
  required?: boolean;
  hint?: string;
  errors?: Record<string, string[]>;
  rows?: number;
}) {
  const hydrated = useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );
  const [dateError, setDateError] = useState("");
  const error = dateError || errors[name]?.join(" ");
  const id = fieldId(name);
  const displayed =
    type === "datetime-local"
      ? hydrated
        ? localDateInput(value ? String(value) : null)
        : ""
      : String(value ?? "");
  const change = (raw: string) => {
    try {
      const next =
        type === "datetime-local"
          ? localDateToInstant(raw, value ? String(value) : null)
          : raw;
      setDateError("");
      onChange(next);
    } catch {
      setDateError(
        "Informe uma data e horário válidos no fuso do dispositivo.",
      );
    }
  };
  const common = {
    id,
    name,
    required,
    value: displayed,
    "aria-invalid": !!error,
    "aria-describedby":
      `${hint || type === "datetime-local" ? `${id}-hint ` : ""}${error ? `${id}-error` : ""}`.trim() ||
      undefined,
    onChange: (
      e: React.ChangeEvent<
        HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement
      >,
    ) => change(e.target.value),
  };
  return (
    <div className="dd-field">
      <label htmlFor={id}>
        {label}
        {required && <span className="dd-required"> · obrigatório</span>}
      </label>
      {type === "textarea" ? (
        <textarea
          {...common}
          rows={rows}
          maxLength={maxLength}
          className="glass-input"
        />
      ) : type === "select" ? (
        <select {...common} className="glass-input">
          {options?.map((option) => (
            <option
              key={option.value}
              value={option.value}
              disabled={option.disabled}
            >
              {option.label}
            </option>
          ))}
        </select>
      ) : (
        <GlassInput
          {...common}
          type={type}
          maxLength={maxLength}
          step={
            type === "number"
              ? "0.01"
              : type === "datetime-local"
                ? "any"
                : undefined
          }
          min={type === "number" ? 0 : undefined}
          disabled={type === "datetime-local" && !hydrated}
        />
      )}
      {(hint || type === "datetime-local") && (
        <small id={`${id}-hint`}>
          {hint ?? "Horário do seu dispositivo; salvo com fuso explícito."}
        </small>
      )}
      {error && (
        <small className="dd-field-error" id={`${id}-error`}>
          {error}
        </small>
      )}
    </div>
  );
}
