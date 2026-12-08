"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { GlassPanel } from "@/components/ui/glass-surface";
import { GlassButton } from "@/components/ui/glass-button";
import { GlassInput } from "@/components/ui/glass-input";
import {
  reconcilePlacesConsumption,
  updatePlacesLimits,
} from "./consumption-actions";
import type { UsageReport } from "./consumption-schemas";
const labels: Record<string, string> = {
  daily_cycles: "Ciclos por dia",
  daily_search: "Text Search por dia",
  daily_details: "Place Details por dia",
  monthly_search: "Text Search por mês",
  monthly_details: "Place Details por mês",
};
const pct = (used: number, total: number) =>
  total === 0 ? 100 : Math.min(100, (100 * used) / total);
export function ConsumptionPanel({ report }: { report: UsageReport }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = useState("");
  function save(
    event: React.FormEvent<HTMLFormElement>,
    scope: "organization" | "account",
  ) {
    event.preventDefault();
    if (pending) return;
    const values = Object.fromEntries(
      [...new FormData(event.currentTarget).entries()].map(([key, value]) => [
        key,
        key === "external_month" ? String(value) || null : Number(value),
      ]),
    );
    startTransition(async () => {
      try {
        const result = await updatePlacesLimits({
          scope,
          row_version:
            scope === "account"
              ? report.account_limits!.row_version
              : report.limits.row_version,
          limits: values,
        });
        setMessage(result.message);
        if (result.success) router.refresh();
      } catch {
        setMessage(
          "Não foi possível confirmar a alteração. Recarregue antes de tentar novamente.",
        );
      }
    });
  }
  function reconcile(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || !report.account_limits) return;
    const data = new FormData(event.currentTarget);
    const observed = String(data.get("external_observed_at") || "");
    startTransition(async () => {
      try {
        const result = await reconcilePlacesConsumption({
          row_version: report.account_limits!.row_version,
          mode: "outside_crm_only",
          external_month: report.month,
          external_search: Number(data.get("external_search")),
          external_details: Number(data.get("external_details")),
          external_observed_at: observed
            ? new Date(observed).toISOString()
            : null,
          external_complete: data.get("external_complete") === "on",
        });
        setMessage(result.message);
        if (result.success) router.refresh();
      } catch {
        setMessage(
          "Não foi possível confirmar a reconciliação. Recarregue antes de tentar novamente.",
        );
      }
    });
  }
  const stats = report.organization,
    account = report.account,
    limits = report.account_limits;
  const ratios = [
    pct(stats.day_cycles, report.limits.daily_cycles),
    pct(stats.day_search, report.limits.daily_search),
    pct(stats.day_details, report.limits.daily_details),
    pct(stats.month_reserved_pairs, report.limits.monthly_search),
    pct(stats.month_reserved_pairs, report.limits.monthly_details),
  ];
  if (account && limits)
    ratios.push(
      pct(account.day_cycles, limits.daily_cycles),
      pct(account.day_search, limits.daily_search),
      pct(account.day_details, limits.daily_details),
      pct(
        account.month_reserved_pairs +
          limits.external_search +
          limits.external_guard_search,
        Math.min(limits.monthly_search, limits.free_search),
      ),
      pct(
        account.month_reserved_pairs +
          limits.external_details +
          limits.external_guard_details,
        Math.min(limits.monthly_details, limits.free_details),
      ),
    );
  return (
    <div className="gp-panel">
      <GlassPanel variant="solid">
        <h2>Consumo da organização</h2>
        <p>
          Dia {report.day} · mês {report.month.slice(0, 7)} · limites e períodos
          em UTC.
        </p>
        <p>
          {report.enabled
            ? "Controle do banco autorizado; chave e flags do servidor continuam necessárias."
            : "Controle do banco desativado. Alterar limites não ativa a integração."}
        </p>
        <dl className="gp-data">
          {Object.entries({
            "Ciclos reservados hoje": stats.day_cycles,
            "Ciclos completos hoje": stats.completed_cycles,
            "Text Search Pro hoje": stats.day_search,
            "Place Details Enterprise hoje": stats.day_details,
            "Text Search Pro no mês": stats.month_search,
            "Place Details Enterprise no mês": stats.month_details,
            "Pares provisionados no mês": stats.month_reserved_pairs,
            "Limite diário de ciclos": report.limits.daily_cycles,
            "Reservas sem desfecho confirmado": stats.pending,
            "Falhas registradas": stats.failed,
            "Última reserva / consulta": stats.last_query
              ? new Date(stats.last_query).toLocaleString("pt-BR", {
                  timeZone: "UTC",
                })
              : "Nenhuma",
          }).map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
        <p className="gp-notice" role="status">
          {Math.max(...ratios) >= 100
            ? "Limite atingido: novas reservas serão bloqueadas. Detalhes já provisionados seguem as regras do banco."
            : Math.max(...ratios) >= 80
              ? "Atenção: utilização em 80% ou mais de pelo menos um limite."
              : "Consumo abaixo de 80% dos limites informados."}
        </p>
        <p className="gp-hint">
          Tentativas autorizadas são contadas antes do HTTP e podem incluir
          falhas ou chamadas não confirmadas. Reservar não comprova faturamento
          nem sucesso no Google. O par reserva ambos os SKUs, mesmo que o
          detalhe não seja utilizado.
        </p>
      </GlassPanel>
      {account && limits ? (
        <GlassPanel variant="solid">
          <h2>Conta compartilhada Google</h2>
          <p>
            Totais agregados de todas as organizações desta integração; sem
            dados de empresas.
          </p>
          <dl className="gp-data">
            <div>
              <dt>Text Search hoje / mês</dt>
              <dd>
                {account.day_search} / {account.month_search}
              </dd>
            </div>
            <div>
              <dt>Place Details hoje / mês</dt>
              <dd>
                {account.day_details} / {account.month_details}
              </dd>
            </div>
            <div>
              <dt>Ciclos hoje / limite</dt>
              <dd>
                {account.day_cycles} / {limits.daily_cycles}
              </dd>
            </div>
          </dl>
          {[
            {
              label: "Text Search Pro",
              external: limits.external_search + limits.external_guard_search,
              cap: limits.free_search,
            },
            {
              label: "Place Details Enterprise",
              external: limits.external_details + limits.external_guard_details,
              cap: limits.free_details,
            },
          ].map((item) => (
            <div key={item.label}>
              <h3>{item.label}</h3>
              <p>
                Estimativa conservadora:{" "}
                {account.month_reserved_pairs + item.external} / {item.cap}{" "}
                eventos (
                {pct(
                  account.month_reserved_pairs + item.external,
                  item.cap,
                ).toFixed(1)}
                %).
              </p>
              <progress
                max={100}
                value={pct(
                  account.month_reserved_pairs + item.external,
                  item.cap,
                )}
                aria-label={`Utilização estimada da franquia ${item.label}`}
              />
            </div>
          ))}
          <p className="gp-notice" role="status">
            {report.external_fresh && report.safety_approved
              ? "Cobertura externa declarada completa e recente. A estimativa inclui a margem de segurança aprovada."
              : "Aprovação ou reconciliação completa e recente pendente: novas consultas estão bloqueadas."}
          </p>
          <p className="gp-hint">
            Estimativa, sem sincronização com Google Cloud. Franquias podem ser
            compartilhadas com outros projetos. Não representa crédito garantido
            nem teto financeiro contratado.
          </p>
        </GlassPanel>
      ) : (
        <p className="gp-notice">
          A estimativa global de franquia é restrita ao administrador da
          organização responsável pela conta. Limites globais também podem
          bloquear sua organização.
        </p>
      )}
      {(
        ["organization", ...(report.owner_admin ? ["account"] : [])] as (
          "organization" | "account"
        )[]
      ).map((scope) => {
        const source =
          scope === "account" ? report.account_limits! : report.limits;
        return (
          <GlassPanel variant="solid" key={scope}>
            <h2>
              {scope === "account"
                ? "Ajustar limites da conta compartilhada"
                : "Ajustar limites da organização"}
            </h2>
            <form method="post" onSubmit={(event) => save(event, scope)}>
              <fieldset
                disabled={pending}
                className="gp-data"
                style={{ border: 0, padding: 0 }}
              >
                {Object.entries(source)
                  .filter(([key]) => key in labels)
                  .map(([key, value]) => (
                    <label key={key} htmlFor={`usage-${scope}-${key}`}>
                      {labels[key]}
                      <GlassInput
                        id={`usage-${scope}-${key}`}
                        name={key}
                        type={key === "external_month" ? "date" : "number"}
                        min={key === "external_month" ? undefined : 0}
                        max={key.startsWith("daily_") ? 100000 : 10000000}
                        step={1}
                        required={key !== "external_month"}
                        defaultValue={value ?? ""}
                      />
                    </label>
                  ))}
              </fieldset>
              <GlassButton type="submit" disabled={pending}>
                {pending ? "Salvando…" : "Salvar limites"}
              </GlassButton>
            </form>
          </GlassPanel>
        );
      })}
      {report.owner_admin && limits && (
        <GlassPanel variant="solid">
          <h2>Reconciliação: consumo somente fora do CRM</h2>
          <p>
            Inclua todos os outros aplicativos e projetos da mesma conta de
            faturamento, por SKU. Não informe o TOTAL do Google: ele já inclui o
            CRM e causaria dupla contagem.
          </p>
          <p>
            Tetos aprovados (somente leitura): {limits.hard_daily_cycles}{" "}
            ciclos/dia; {limits.hard_daily_search} buscas/dia;{" "}
            {limits.hard_daily_details} detalhes/dia;{" "}
            {limits.hard_monthly_search} buscas/mês;{" "}
            {limits.hard_monthly_details} detalhes/mês.
          </p>
          <p>
            Referência aprovada: {limits.free_search} Text Search /{" "}
            {limits.free_details} Place Details por mês. Margens:{" "}
            {limits.external_guard_search} / {limits.external_guard_details}.
            Validade máxima: {limits.external_max_age_seconds} segundos. Não
            representa saldo oficial do Google.
          </p>
          <p>
            Última cobertura informada:{" "}
            {limits.external_observed_at || "Não informada"}.
          </p>
          <form method="post" onSubmit={reconcile}>
            <fieldset disabled={pending} className="gp-data">
              <legend>
                Cobertura externa no mês {report.month.slice(0, 7)} (UTC)
              </legend>
              <label>
                Text Search fora do CRM
                <GlassInput
                  name="external_search"
                  type="number"
                  min={0}
                  max={10000000}
                  required
                  defaultValue={
                    limits.external_month === report.month
                      ? limits.external_search
                      : 0
                  }
                />
              </label>
              <label>
                Place Details fora do CRM
                <GlassInput
                  name="external_details"
                  type="number"
                  min={0}
                  max={10000000}
                  required
                  defaultValue={
                    limits.external_month === report.month
                      ? limits.external_details
                      : 0
                  }
                />
              </label>
              <label>
                Dados conferidos até (horário local)
                <GlassInput name="external_observed_at" type="datetime-local" />
              </label>
              <label>
                <input name="external_complete" type="checkbox" />
                Confirmo a cobertura completa de todos os outros aplicativos e
                projetos, excluindo o CRM. Sem esta confirmação, as consultas
                ficam bloqueadas.
              </label>
            </fieldset>
            <GlassButton type="submit" disabled={pending}>
              Registrar reconciliação
            </GlassButton>
          </form>
        </GlassPanel>
      )}
      {message && (
        <p role="status" className="gp-notice">
          {message}
        </p>
      )}
    </div>
  );
}
