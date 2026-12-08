import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile, mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
import ts from "typescript";
import { JSDOM } from "jsdom";
import {
  scoreCodes,
  mutationSchema,
  diagnosticValidationMessage,
} from "../src/features/digital-diagnostics/schemas.ts";

const root = new URL("../", import.meta.url);
const dataURL = (code) =>
  `data:text/javascript;base64,${Buffer.from(code).toString("base64")}`;
const alias = {};
for (const name of [
  "react",
  "react/jsx-runtime",
  "zod",
  "lucide-react",
  "class-variance-authority",
  "@radix-ui/react-slot",
])
  alias[name] = import.meta.resolve(name);
alias["@/lib/utils"] = new URL("src/lib/utils.ts", root).href;
alias["@/features/leads/activity-dates"] = new URL(
  "src/features/leads/activity-dates.ts",
  root,
).href;
alias["@/features/leads/schemas"] = new URL(
  "src/features/leads/schemas.ts",
  root,
).href;
alias["next/link"] = dataURL(
  `import {createElement} from ${JSON.stringify(alias.react)};export default function Link(p){return createElement('a',p);}`,
);
alias["next/navigation"] = dataURL(
  "export const useRouter=()=>({replace:p=>globalThis.__ddUI.navigation.push(p),refresh:()=>globalThis.__ddUI.refreshes++});",
);
const actionURL = dataURL(
  "export async function mutateDiagnostic(input){globalThis.__ddUI.calls.push(structuredClone(input));return globalThis.__ddUI.respond(input);}",
);
async function load(file, extra = {}) {
  let source = await readFile(new URL(file, root), "utf8");
  for (const [name, url] of Object.entries({ ...alias, ...extra }))
    source = source.replaceAll(JSON.stringify(name), JSON.stringify(url));
  const code = ts
    .transpileModule(source, {
      compilerOptions: {
        module: ts.ModuleKind.ESNext,
        jsx: ts.JsxEmit.ReactJSX,
        target: ts.ScriptTarget.ES2022,
      },
    })
    .outputText.replaceAll(
      '"react/jsx-runtime"',
      JSON.stringify(alias["react/jsx-runtime"]),
    );
  const url = dataURL(code);
  return { url, module: await import(url) };
}
const button = await load("src/components/ui/button.tsx");
for (const [name, file] of [
  ["glass-button", "glass-button.tsx"],
  ["glass-surface", "glass-surface.tsx"],
  ["glass-input", "glass-input.tsx"],
  ["glass-modal", "glass-modal.tsx"],
  ["section-header", "section-header.tsx"],
  ["status-badge", "status-badge.tsx"],
])
  alias[`@/components/ui/${name}`] = (
    await load(`src/components/ui/${file}`, { "./button": button.url })
  ).url;
const schemaURL = new URL("src/features/digital-diagnostics/schemas.ts", root)
  .href;
const model = await load("src/features/digital-diagnostics/view-model.ts", {
  "./schemas": schemaURL,
});
const {
  draftFromDetail,
  progress,
  validationIssues,
  applyConfirmedAbsence,
  allowsNA,
  mutationForDraft,
  emptyFinding,
  canEditDiagnostic,
  groupReadinessIssues,
  criterionCompletion,
  issueForField,
} = model.module;
const fields = await load("src/features/digital-diagnostics/fields.tsx");
const childAliases = {
  "./fields": fields.url,
  "./view-model": model.url,
  "./actions": actionURL,
};
const assessment = await load(
  "src/features/digital-diagnostics/assessment-editor.tsx",
  childAliases,
);
const opportunities = await load(
  "src/features/digital-diagnostics/opportunities-editor.tsx",
  childAliases,
);
const editor = await load("src/features/digital-diagnostics/editor.tsx", {
  ...childAliases,
  "./assessment-editor": assessment.url,
  "./opportunities-editor": opportunities.url,
});
const archive = await load(
  "src/features/digital-diagnostics/archive-button.tsx",
  childAliases,
);
const assignees = await load("src/features/leads/assignees.ts", {
  "../auth/permissions": new URL("src/features/auth/permissions.ts", root).href,
});
alias["@/features/leads/assignees"] = assignees.url;
const leadComponents = await load("src/features/leads/components.tsx", {
  "./schemas": alias["@/features/leads/schemas"],
  "./assignees": assignees.url,
});
alias["@/features/leads/components"] = leadComponents.url;
const components = await load(
  "src/features/digital-diagnostics/components.tsx",
  { "./view-model": model.url },
);
const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const company = { id: id(1), name: "Empresa de exemplo · prévia local" };
const at = "2026-11-12T13:00:00.000Z";
const catalogue = {
  version: "1.0",
  title: "Catálogo de teste",
  published: true,
  rules: "Critérios manuais",
  created_at: at,
  criteria: [
    ...scoreCodes.map((code, i) => ({
      rubric_version: "1.0",
      code,
      kind: "score",
      category: {
        GBP: "google",
        SOC: "social",
        WEB: "web",
        POS: "positioning",
      }[code.slice(0, 3)],
      question: `Critério de teste ${code}: a informação pública foi confirmada?`,
      score_0: "Ausência confirmada do requisito",
      score_1: "Parte do requisito foi confirmada",
      score_2: "Requisito integralmente confirmado",
      not_evaluated_when: "Acesso insuficiente",
      not_applicable_when: "Canal ausente ou exceção justificada",
      evidence_guidance: "Fonte pública e data da observação",
      weight: 1,
      allows_na: !["WEB-01", "POS-05"].includes(code),
      position: i + 1,
    })),
    ...[
      ["ADS-META-01", "social"],
      ["ADS-GOOGLE-01", "positioning"],
    ].map(([code, category], i) => ({
      rubric_version: "1.0",
      code,
      category,
      kind: "advertising",
      question: "Observação de publicidade",
      weight: 0,
      allows_na: false,
      position: 21 + i,
      evidence_guidance: "Registrar escopo e limitações",
    })),
  ],
};
function completeDraft() {
  const draft = draftFromDetail(catalogue, at);
  draft.commercial_summary = "Resumo comercial com evidências verificadas.";
  draft.channels = draft.channels.map((c) => ({
    ...c,
    presence: "present",
    evidence: "Canal verificado",
    observed_at: at,
  }));
  draft.observations = draft.observations.map((o) => ({
    ...o,
    evaluation: "scored",
    score: 2,
    evidence: "Condição confirmada publicamente",
    observed_at: at,
  }));
  draft.ads = draft.ads.map((a) => ({
    ...a,
    status: "inconclusive",
    advertiser_query: "Empresa de exemplo",
    region: "Brasil",
    filters: "Consulta pública",
    evidence: "Atribuição não confirmada",
    limitation: "Informação insuficiente",
    observed_at: at,
  }));
  return draft;
}
const official = {
  categories: Object.fromEntries(
    ["google", "social", "web", "positioning"].map((k) => [
      k,
      { score: 63.33, evaluated: 5, excluded: 0, total: 5 },
    ]),
  ),
  overall: 63.33,
  evaluated: 20,
  excluded: 0,
  total: 20,
};
function detailFixture(finalized = false) {
  const draft = completeDraft();
  return {
    diagnostic: {
      id: id(2),
      organization_id: id(3),
      company_id: company.id,
      title: draft.title,
      rubric_version: "1.0",
      previous_diagnostic_id: null,
      reference_at: at,
      status: finalized ? "finalized" : "draft",
      commercial_summary: draft.commercial_summary,
      company_snapshot: {
        name: company.name,
        industry: null,
        city: null,
        state: null,
        website: null,
      },
      score_snapshot: finalized ? official : null,
      created_by: id(4),
      updated_by: id(4),
      created_at: at,
      updated_at: at,
      row_version: 1,
      archived_at: null,
      archived_by: null,
      archive_reason: null,
      finalized_at: finalized ? at : null,
      finalized_by: finalized ? id(4) : null,
    },
    catalogue,
    channels: draft.channels,
    observations: draft.observations.map(({ code, ...o }) => ({
      ...o,
      criterion_code: code,
      rubric_version: "1.0",
    })),
    ads: draft.ads.map(({ status, ...a }) => ({
      ...a,
      observation_status: status,
      rubric_version: "1.0",
    })),
    findings: [],
    basis: [],
  };
}

test("Interface digital: rascunho inicial mantém NE nulo e progresso sem nota oficial", () => {
  const draft = draftFromDetail(catalogue, at);
  assert.deepEqual(progress(draft), {
    decided: 0,
    scored: 0,
    excluded: 0,
    total: 20,
  });
  assert.equal(validationIssues(draft, catalogue, company.id).length, 0);
  assert.equal(draft.observations[0].score, null);
  assert.ok(
    validationIssues(draft, catalogue, company.id, true).some(
      (i) => i.category === "google",
    ),
  );
  assert.ok(!Object.hasOwn(draft, "score_snapshot"));
});
test("Revisão: mensagens específicas substituem erros técnicos, inclusive no contrato Zod", () => {
  const draft = draftFromDetail(catalogue, at);
  draft.title = "";
  draft.reference_at = "data inválida";
  draft.findings.push(emptyFinding("local"));
  const issues = validationIssues(draft, catalogue, company.id, true);
  const byField = (field) =>
    issues.find((issue) => issue.field === field)?.message;
  assert.equal(byField("title"), "Informe o título do diagnóstico.");
  assert.match(
    byField("reference_at"),
    /Data e horário de referência.*fuso horário/,
  );
  assert.match(
    byField("findings.0.problem"),
    /Recomendação 1: Descreva o problema/,
  );
  assert.match(byField("findings.0.priority_reason"), /motivo da prioridade/);
  assert.equal(
    byField("findings.0.basis_codes"),
    "Recomendação 1: Selecione pelo menos um critério avaliado que fundamenta esta recomendação.",
  );
  assert.ok(
    issues.every(
      (i) =>
        !/Preencha este campo|Demasiado|vetor|esperava|Invalid input/.test(
          i.message,
        ),
    ),
  );
  draft.title = "x".repeat(201);
  const result = mutationSchema.safeParse(mutationForDraft(draft, company.id));
  assert.equal(result.success, false);
  assert.ok(
    result.error.issues
      .map(diagnosticValidationMessage)
      .includes("Título do diagnóstico: use no máximo 200 caracteres."),
  );
});

test("Revisão: oito grupos ordenados preservam todas as pendências e destinos", () => {
  const draft = draftFromDetail(catalogue, at);
  draft.title = "";
  draft.findings.push(emptyFinding("local"));
  const issues = validationIssues(draft, catalogue, company.id, true);
  const groups = groupReadinessIssues(issues);
  assert.deepEqual(
    groups.map((g) => g.label),
    [
      "Informações iniciais",
      "Perfil da Empresa no Google",
      "Redes sociais",
      "Sites e landing pages",
      "Presença e posicionamento",
      "Meta Ads e Google Ads",
      "Oportunidades comerciais",
      "Resumo e finalização",
    ],
  );
  assert.equal(groups.flatMap((g) => g.issues).length, issues.length);
  assert.deepEqual(
    groups.map((g) => g.issues.length),
    [1, 6, 6, 6, 5, 2, 5, 1],
  );
  assert.ok(issues.every((i) => i.field));
  assert.equal(
    issueForField(
      "Confira a data",
      "payload.ads.1.observed_at",
      draft,
      catalogue,
    ).category,
    "ads",
  );
  assert.equal(
    issueForField(
      "Confira o critério",
      "payload.observations.15.evidence",
      draft,
      catalogue,
    ).category,
    "positioning",
  );
});

test("Revisão: decisão selecionada não significa critério completo com evidência válida", () => {
  const draft = draftFromDetail(catalogue, at);
  draft.observations[0].evaluation = "scored";
  draft.observations[0].score = 0;
  const completion = () =>
    criterionCompletion(
      draft,
      validationIssues(draft, catalogue, company.id, true),
    );
  assert.equal(progress(draft).decided, 1);
  assert.deepEqual(completion(), { complete: 0, pending: 20 });
  draft.observations[0].evidence = "Evidência pública observada";
  draft.observations[0].observed_at = at;
  assert.deepEqual(completion(), { complete: 1, pending: 19 });
  draft.observations[1].evaluation = "not_applicable";
  assert.equal(completion().complete, 1);
  draft.observations[1].evidence = "Ausência confirmada";
  draft.observations[1].observed_at = at;
  draft.observations[1].justification = "Canal ausente";
  assert.equal(completion().complete, 2);
  draft.observations[1].source_url = "URL inválida";
  assert.equal(completion().complete, 1);
});

test("Interface digital: ausência exige evidência explícita e transforma somente a categoria escolhida", () => {
  let draft = completeDraft();
  assert.throws(() => applyConfirmedAbsence(draft, catalogue, "google"));
  draft.channels[0] = {
    ...draft.channels[0],
    presence: "absent",
    evidence: "Ausência confirmada pela empresa",
  };
  const applied = applyConfirmedAbsence(draft, catalogue, "google");
  assert.equal(draft.observations[0].score, 2);
  assert.equal(applied.observations[0].score, 0);
  assert.equal(applied.observations[1].evaluation, "not_applicable");
  assert.equal(applied.observations[1].score, null);
  assert.equal(applied.observations[5].score, 2);
  assert.equal(
    validationIssues(applied, catalogue, company.id, true).length,
    0,
  );
  assert.equal(allowsNA("WEB-01", catalogue, applied), false);
  assert.equal(allowsNA("SOC-02", catalogue, applied), false);
});
test("Interface digital: finalização exige resumo, anúncios, presença, notas/evidências e justificativas", () => {
  const draft = completeDraft();
  assert.equal(validationIssues(draft, catalogue, company.id, true).length, 0);
  draft.observations[0].score = 0;
  assert.ok(
    validationIssues(draft, catalogue, company.id, true).some((i) =>
      i.message.includes("ausência confirmada"),
    ),
  );
  draft.observations[0].score = 2;
  draft.ads[0].status = "not_evaluated";
  draft.commercial_summary = "";
  draft.observations[1].evidence = "";
  const issues = validationIssues(draft, catalogue, company.id, true);
  assert.ok(issues.some((i) => i.step === 3));
  assert.ok(issues.some((i) => i.field === "observations.1.evidence"));
  assert.ok(issues.some((i) => i.message.includes("Meta Ads")));
});
test("Interface digital: notas, NE e NA preservam fundamento e prioridade independente", () => {
  const draft = completeDraft();
  const finding = emptyFinding("local-key", id(4));
  finding.value = {
    ...finding.value,
    problem: "Problema observado",
    recommendation: "Recomendação fundamentada",
    basis_note: "Base do diagnóstico",
    priority_reason: "Necessidade comercial",
    basis_codes: ["WEB-02"],
  };
  draft.findings = [finding];
  assert.equal(validationIssues(draft, catalogue, company.id, true).length, 0);
  draft.observations.find((o) => o.code === "WEB-02").evaluation =
    "not_evaluated";
  assert.ok(
    validationIssues(draft, catalogue, company.id).some(
      (i) => i.field === "findings.0.basis_codes",
    ),
  );
  finding.value.commercial_priority = "high";
  assert.ok(
    validationIssues(draft, catalogue, company.id).some(
      (i) => i.field === "findings.0.commercial_priority",
    ),
  );
});
test("Interface digital: DTO completo preserva dados, omite campos gerados e só substitui recomendações editadas", () => {
  const detail = detailFixture();
  const draft = draftFromDetail(catalogue, at, detail);
  assert.equal(draft.observations.length, 20);
  assert.equal(draft.ads.length, 2);
  const saved = mutationForDraft(draft, company.id, { id: id(2), version: 1 });
  assert.equal(saved.row_version, 1);
  assert.equal(Object.hasOwn(saved.payload, "findings"), false);
  const edited = mutationForDraft(
    draft,
    company.id,
    { id: id(2), version: 1 },
    "save",
    true,
  );
  assert.deepEqual(edited.payload.findings, []);
  assert.equal(Object.hasOwn(edited, "organization_id"), false);
  assert.equal(
    Object.hasOwn(edited.payload.observations[0], "criterion_code"),
    false,
  );
  assert.equal(
    Object.hasOwn(edited.payload.observations[0], "rubric_version"),
    false,
  );
  assert.equal(
    Object.hasOwn(edited.payload.ads[0], "observation_status"),
    false,
  );
});
test("Interface digital: rascunho só é editável por proprietário Comercial ou gestão; finalizado/arquivado não", () => {
  const d = detailFixture().diagnostic;
  assert.equal(canEditDiagnostic("comercial", id(4), d), true);
  assert.equal(canEditDiagnostic("comercial", id(5), d), false);
  assert.equal(canEditDiagnostic("gestor", id(5), d), true);
  assert.equal(canEditDiagnostic("operacional", id(4), d), false);
  assert.equal(
    canEditDiagnostic("administrador", id(4), { ...d, status: "finalized" }),
    false,
  );
  assert.equal(
    canEditDiagnostic("gestor", id(4), { ...d, archived_at: at }),
    false,
  );
});

async function preview(name, html) {
  if (!process.env.KUPBIZ_UI_PREVIEW_DIR) return;
  // innerHTML não serializa valores editados de selects/textareas; sincronizar somente a cópia.
  if (name === "editor.html" && typeof document !== "undefined") {
    const original = document.getElementById("root");
    const clone = original.cloneNode(true);
    const originals = [...original.querySelectorAll("input,select,textarea")];
    [...clone.querySelectorAll("input,select,textarea")].forEach(
      (field, index) => {
        const value = originals[index];
        if (field.tagName === "SELECT")
          [...field.options].forEach((option, i) => {
            if (value.options[i].selected) option.setAttribute("selected", "");
            else option.removeAttribute("selected");
          });
        else if (field.tagName === "TEXTAREA") field.textContent = value.value;
        else {
          field.setAttribute("value", value.value);
          if (value.checked) field.setAttribute("checked", "");
          else field.removeAttribute("checked");
        }
      },
    );
    html = clone.innerHTML;
  }
  const dir = path.resolve(process.env.KUPBIZ_UI_PREVIEW_DIR);
  const workspace = path.resolve(
    fileURLToPath(new URL("../.next", import.meta.url)),
  );
  assert.ok(dir.toLowerCase().startsWith(workspace.toLowerCase() + path.sep));
  await mkdir(dir, { recursive: true });
  const css = (
    await Promise.all(
      [
        "src/styles/tokens.css",
        "src/styles/design-system.css",
        "src/styles/leads.css",
        "src/styles/digital-diagnostics.css",
        "src/app/globals.css",
      ].map((f) => readFile(new URL(f, root), "utf8")),
    )
  )
    .join("\n")
    .replace(/^@import .*$/gm, "");
  await writeFile(
    path.join(dir, name),
    `<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>${css}:root{--font-sans:Inter,'Segoe UI',Arial,sans-serif}.inline-flex{display:inline-flex}.items-center{align-items:center}.justify-center{justify-content:center}.gap-2{gap:8px}.sr-only{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0,0,0,0)}body{padding:28px}.dd-preview-note{font-size:11px;color:#9aacc6;margin-bottom:20px}</style><body><p class="dd-preview-note">PRÉVIA LOCAL · DADOS SINTÉTICOS DE TESTE · SEM CONEXÃO COM SUPABASE</p><main class="dd-page">${html}</main></body></html>`,
  );
}
test("Interface digital: lista exibe situação, autores amigáveis e pesquisa sem ações de escrita", async () => {
  const { createElement } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const rows = [
    detailFixture().diagnostic,
    { ...detailFixture(true).diagnostic, id: id(6) },
    { ...detailFixture(true).diagnostic, id: id(7), archived_at: at },
  ];
  const html = renderToStaticMarkup(
    createElement(components.module.DiagnosticList, {
      company,
      rows,
      count: 3,
      page: 1,
      q: "",
      status: "all",
      archived: "all",
      authors: [],
    }),
  );
  const doc = new JSDOM(html).window.document;
  assert.equal(doc.querySelectorAll("tbody tr").length, 3);
  assert.match(doc.body.textContent, /Arquivado/);
  assert.match(doc.body.textContent, /Rascunho/);
  assert.match(doc.body.textContent, /Finalizado/);
  assert.match(doc.body.textContent, /Usuário sem nome/);
  assert.ok(!doc.body.textContent.includes(id(4)));
  assert.equal(doc.querySelector('input[name="empresa"]').value, company.id);
  assert.equal(
    doc.querySelector("form").getAttribute("action"),
    "/diagnostico-digital",
  );
  await preview("lista.html", html);
});
test("Interface digital: relatório usa somente nota oficial armazenada e não exibe UUID como nome", async () => {
  const React = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const report = renderToStaticMarkup(
    React.createElement(components.module.DiagnosticReadOnly, {
      detail: detailFixture(true),
      owners: [],
    }),
  );
  const doc = new JSDOM(report).window.document;
  assert.match(doc.body.textContent, /63,33/);
  assert.ok(!doc.body.textContent.includes(id(4)));
  assert.ok(doc.querySelectorAll("meter").length === 4);
  const excluded = detailFixture(true).diagnostic;
  excluded.score_snapshot = structuredClone(official);
  excluded.score_snapshot.categories.google = {
    score: null,
    evaluated: 0,
    excluded: 5,
    total: 5,
  };
  const excludedHTML = renderToStaticMarkup(
    React.createElement(components.module.OfficialSummary, {
      diagnostic: excluded,
    }),
  );
  assert.equal(
    new JSDOM(excludedHTML).window.document.querySelectorAll("meter").length,
    3,
  );
  assert.match(excludedHTML, /Categoria não aplicável/);
  const draft = renderToStaticMarkup(
    React.createElement(components.module.OfficialSummary, {
      diagnostic: detailFixture().diagnostic,
    }),
  );
  assert.match(draft, /sem pontuação oficial/);
  assert.ok(!draft.includes("63,33"));
  await preview("relatorio.html", report);
});

test("Interface digital: fluxos reais de componentes sem rede ou gravações remotas", async (t) => {
  const dom = new JSDOM('<div id="root"></div>', {
    url: "http://localhost/diagnostico-digital",
    pretendToBeVisual: true,
  });
  const names = [
    "window",
    "document",
    "HTMLElement",
    "HTMLInputElement",
    "HTMLSelectElement",
    "HTMLTextAreaElement",
    "HTMLDialogElement",
    "Event",
    "MouseEvent",
    "SubmitEvent",
    "FormData",
    "requestAnimationFrame",
    "cancelAnimationFrame",
    "IS_REACT_ACT_ENVIRONMENT",
  ];
  const saved = names.map((name) => [
    name,
    Object.getOwnPropertyDescriptor(globalThis, name),
  ]);
  for (const name of names)
    Object.defineProperty(globalThis, name, {
      value:
        name === "IS_REACT_ACT_ENVIRONMENT"
          ? true
          : ["requestAnimationFrame", "cancelAnimationFrame"].includes(name)
            ? dom.window[name].bind(dom.window)
            : dom.window[name],
      writable: true,
      configurable: true,
    });
  dom.window.HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  dom.window.HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
  const { createElement, act } = await import("react");
  const { createRoot } = await import("react-dom/client");
  let rootNode;
  const reset = async (props = {}, respond) => {
    if (rootNode) await act(async () => rootNode.unmount());
    rootNode = createRoot(document.getElementById("root"));
    globalThis.__ddUI = {
      calls: [],
      navigation: [],
      refreshes: 0,
      respond:
        respond ??
        (async (request) => ({
          success: true,
          company_id: company.id,
          message: "Rascunho salvo",
          result: {
            id: id(2),
            row_version: request.action === "create" ? 1 : 2,
            status: request.action === "finalize" ? "finalized" : "draft",
            score: request.action === "finalize" ? official : null,
          },
        })),
    };
    await act(async () =>
      rootNode.render(
        createElement(editor.module.DiagnosticEditor, {
          company,
          catalogue,
          reference: at,
          owners: [],
          previous: [],
          defaultOwner: null,
          ...props,
        }),
      ),
    );
  };
  const buttons = () => [...document.querySelectorAll("button")];
  const click = async (text) => {
    const button = buttons().find((b) => b.textContent.includes(text));
    assert.ok(button, `Botão não encontrado: ${text}`);
    await act(async () => {
      button.click();
      await new Promise((r) => setTimeout(r, 35));
    });
  };
  const change = async (name, value) => {
    const input = document.querySelector(`[name="${name}"]`);
    assert.ok(input, `Campo não encontrado: ${name}`);
    const proto =
      input.tagName === "SELECT"
        ? dom.window.HTMLSelectElement.prototype
        : input.tagName === "TEXTAREA"
          ? dom.window.HTMLTextAreaElement.prototype
          : dom.window.HTMLInputElement.prototype;
    await act(async () => {
      Object.getOwnPropertyDescriptor(proto, "value").set.call(input, value);
      input.dispatchEvent(
        new dom.window.Event(input.tagName === "SELECT" ? "change" : "input", {
          bubbles: true,
        }),
      );
    });
  };
  try {
    await t.test(
      "grupos expandem/recolhem e Corrigir seleciona categoria e foca o campo",
      async () => {
        await reset();
        await click("Revisão e finalização");
        const groups = [...document.querySelectorAll(".dd-pending-group")];
        assert.equal(groups.length, 8);
        assert.equal(groups[4].open, false);
        await act(async () => groups[4].querySelector("summary").click());
        assert.equal(groups[4].open, true);
        assert.match(
          groups[4].querySelector("summary").textContent,
          /5 pendências/,
        );
        await act(async () => groups[4].querySelector("summary").click());
        assert.equal(groups[4].open, false);
        await act(async () => groups[4].querySelector("summary").click());
        const correct = [...document.querySelectorAll("button")].find((b) =>
          b.getAttribute("aria-label")?.startsWith("Corrigir: POS-01:"),
        );
        await act(async () => {
          correct.click();
          await new Promise((r) => setTimeout(r, 45));
        });
        assert.equal(
          document.activeElement?.getAttribute("name"),
          "observations.15.evaluation",
        );
        assert.equal(
          document.querySelector('[name="observations.15.evaluation"]').value,
          "not_evaluated",
        );
        assert.equal(globalThis.__ddUI.calls.length, 0);
        await click("Revisão e finalização");
        const ads = [...document.querySelectorAll("button")].find((b) =>
          b
            .getAttribute("aria-label")
            ?.includes("Conclua a observação de Google Ads"),
        );
        await act(async () => {
          ads.click();
          await new Promise((r) => setTimeout(r, 45));
        });
        assert.equal(
          document.activeElement?.getAttribute("name"),
          "ads.1.status",
        );
        assert.equal(globalThis.__ddUI.calls.length, 0);
      },
    );
    await t.test(
      "Corrigir abre fundamentos e qualificação recolhidos antes de focar",
      async () => {
        await reset();
        await click("Oportunidades");
        await click("Adicionar recomendação");
        await change("findings.0.interest", "yes");
        await click("Revisão e finalização");
        const correct = (fragment) =>
          buttons().find((b) =>
            b.getAttribute("aria-label")?.includes(fragment),
          );
        await act(async () => {
          correct("Selecione pelo menos um critério avaliado").click();
          await new Promise((r) => setTimeout(r, 45));
        });
        assert.equal(document.activeElement?.id, "dd-findings-0-basis_codes");
        assert.equal(document.querySelector(".dd-basis details").open, true);
        await click("Revisão e finalização");
        await act(async () => {
          correct("origem da qualificação").click();
          await new Promise((r) => setTimeout(r, 45));
        });
        assert.equal(
          document.activeElement?.getAttribute("name"),
          "findings.0.qualification_source",
        );
        assert.equal(document.activeElement.closest("details").open, true);
        assert.equal(globalThis.__ddUI.calls.length, 0);
      },
    );
    await t.test(
      "navegação mantém campos e não grava antes de salvar",
      async () => {
        await reset();
        assert.equal(
          document.querySelector(
            'form[aria-label="Editor de diagnóstico digital"]',
          ).method,
          "post",
        );
        await change("title", "Análise manual de teste");
        await click("Avaliação digital");
        assert.equal(document.querySelectorAll(".dd-criterion-code").length, 5);
        await click("Informações iniciais");
        assert.equal(
          document.querySelector('[name="title"]').value,
          "Análise manual de teste",
        );
        assert.equal(globalThis.__ddUI.calls.length, 0);
        await click("Criar rascunho");
        assert.equal(globalThis.__ddUI.calls.length, 1);
        assert.equal(
          globalThis.__ddUI.calls[0].payload.title,
          "Análise manual de teste",
        );
        assert.ok(
          globalThis.__ddUI.calls[0].payload.observations.every(
            (o) => o.evaluation === "not_evaluated" && o.score === null,
          ),
        );
        assert.equal(
          globalThis.__ddUI.navigation[0],
          `/diagnostico-digital/${id(2)}?empresa=${company.id}`,
        );
      },
    );
    await t.test(
      "nota sem evidência bloqueia salvamento e apresenta feedback",
      async () => {
        await reset();
        await click("Avaliação digital");
        await change("observations.0.evaluation", "0");
        await click("Criar rascunho");
        assert.equal(globalThis.__ddUI.calls.length, 0);
        assert.ok(document.querySelector('[role="alert"]'));
        assert.match(document.body.textContent, /Registre a evidência/);
        await preview("editor.html", document.getElementById("root").innerHTML);
      },
    );
    await t.test(
      "finalização incompleta fica bloqueada; etapas e anúncios são acessíveis",
      async () => {
        await reset({
          detail: {
            ...detailFixture(),
            observations: detailFixture().observations.map((o) => ({
              ...o,
              evaluation: "not_evaluated",
              score: null,
            })),
          },
        });
        await click("Revisão e finalização");
        assert.equal(
          buttons().find((b) => b.textContent.includes("Finalizar diagnóstico"))
            .disabled,
          true,
        );
        assert.match(document.body.textContent, /O que falta revisar/);
        assert.equal(globalThis.__ddUI.calls.length, 0);
        await click("Avaliação digital");
        await click("Publicidade");
        assert.ok(document.querySelector('[name="ads.0.status"]'));
        assert.ok(document.querySelector('[name="ads.1.limitation"]'));
        await click("Oportunidades");
        await click("Adicionar recomendação");
        assert.ok(document.querySelector('[name="findings.0.problem"]'));
        assert.match(
          document.body.textContent,
          /não há envio automático ao Pipeline/,
        );
      },
    );
    await t.test(
      "finalização completa exige confirmação explícita e envia uma única mutação",
      async () => {
        await reset({ detail: detailFixture() });
        await click("Revisão e finalização");
        assert.equal(
          buttons().find((b) => b.textContent.includes("Finalizar diagnóstico"))
            .disabled,
          false,
        );
        await click("Finalizar diagnóstico");
        assert.equal(globalThis.__ddUI.calls.length, 0);
        assert.equal(document.querySelector("dialog").open, true);
        await click("Confirmar finalização");
        assert.equal(globalThis.__ddUI.calls.length, 1);
        assert.equal(globalThis.__ddUI.calls[0].action, "finalize");
        assert.equal(globalThis.__ddUI.calls[0].row_version, 1);
        assert.equal(
          Object.hasOwn(globalThis.__ddUI.calls[0].payload, "findings"),
          false,
        );
        assert.equal(globalThis.__ddUI.refreshes, 1);
      },
    );
    await t.test(
      "conflito preserva o formulário, bloqueia reenvio e exige recarga manual",
      async () => {
        await reset({ detail: detailFixture() }, async () => ({
          success: false,
          code: "CONFLICT",
          message: "Versão desatualizada. Recarregue.",
        }));
        await click("Salvar rascunho");
        assert.equal(globalThis.__ddUI.calls.length, 1);
        assert.match(
          document.querySelector('[role="alert"]').textContent,
          /Recarregue/,
        );
        assert.equal(
          buttons().find((b) => b.textContent.includes("Salvar rascunho"))
            .disabled,
          true,
        );
        assert.equal(
          document.querySelector('[name="title"]').value,
          detailFixture().diagnostic.title,
        );
        assert.equal(globalThis.__ddUI.refreshes, 0);
      },
    );
    await t.test(
      "falha de resposta bloqueia repetição e não expõe erro do provedor",
      async () => {
        await reset({ detail: detailFixture() }, async () => {
          throw new Error("provider-private-token");
        });
        await click("Salvar rascunho");
        assert.equal(globalThis.__ddUI.calls.length, 1);
        assert.match(
          document.querySelector('[role="alert"]').textContent,
          /Não foi possível confirmar/,
        );
        assert.ok(
          !document.body.textContent.includes("provider-private-token"),
        );
        assert.equal(
          buttons().find((b) => b.textContent.includes("Salvar rascunho"))
            .disabled,
          true,
        );
        await reset({}, async () => {
          throw new Error("response-lost");
        });
        await click("Criar rascunho");
        assert.equal(globalThis.__ddUI.calls.length, 1);
        assert.ok(
          [...document.querySelectorAll("a")].some(
            (a) =>
              a.textContent.includes("Conferir diagnósticos salvos") &&
              a.getAttribute("href") ===
                `/diagnostico-digital?empresa=${company.id}`,
          ),
        );
      },
    );
    await t.test(
      "arquivamento exige motivo e confirmação, sem repetir requisição",
      async () => {
        await reset();
        await act(async () =>
          rootNode.render(
            createElement(archive.module.ArchiveDiagnostic, {
              companyId: company.id,
              id: id(2),
              version: 1,
            }),
          ),
        );
        await click("Arquivar");
        await click("Confirmar arquivamento");
        assert.equal(globalThis.__ddUI.calls.length, 0);
        assert.match(document.body.textContent, /Informe o motivo/);
        await change("archive_reason", "Histórico preservado");
        await click("Confirmar arquivamento");
        assert.equal(globalThis.__ddUI.calls.length, 1);
        assert.equal(globalThis.__ddUI.calls[0].action, "archive");
        assert.equal(
          globalThis.__ddUI.calls[0].payload.archive_reason,
          "Histórico preservado",
        );
      },
    );
  } finally {
    if (rootNode) await act(async () => rootNode.unmount());
    delete globalThis.__ddUI;
    for (const [name, descriptor] of saved) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else delete globalThis[name];
    }
    dom.window.close();
  }
});
