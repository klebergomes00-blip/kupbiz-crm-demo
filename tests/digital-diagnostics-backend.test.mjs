import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import ts from "typescript";
import { PGlite } from "@electric-sql/pglite";
import {
  mutationSchema,
  observationSchema,
  channelSchema,
  adSchema,
  findingSchema,
  listSchema,
  scoreCodes,
  instantSchema,
} from "../src/features/digital-diagnostics/schemas.ts";

const root = new URL("../src/features/digital-diagnostics/", import.meta.url);
async function load(name, replacements = {}) {
  let source = (await readFile(new URL(`${name}.ts`, root), "utf8")).replace(
    'import "server-only";',
    "",
  );
  for (const [from, to] of Object.entries({
    zod: import.meta.resolve("zod"),
    ...replacements,
  }))
    source = source.replaceAll(JSON.stringify(from), JSON.stringify(to));
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.ESNext,
      target: ts.ScriptTarget.ES2022,
    },
  });
  const url = `data:text/javascript;base64,${Buffer.from(outputText).toString("base64")}`;
  return { module: await import(url), url };
}
const errors = await load("errors");
const replacements = {
  "./schemas": new URL("schemas.ts", root).href,
  "./errors": errors.url,
};
const repository = await load("repository", replacements);
const { diagnosticRepository } = repository.module;
const { executeDiagnosticMutation } = (await load("mutations", replacements))
  .module;
const { diagnosticDatabaseError } = errors.module;
const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const org = id(1),
  user = id(2),
  company = id(3),
  diagnostic = id(4),
  other = id(5);
const at = "2026-11-12T10:30:00-03:00";
const officialFixtureScore = {
  categories: Object.fromEntries(
    ["google", "social", "web", "positioning"].map((category) => [
      category,
      { score: 70, evaluated: 5, excluded: 0, total: 5 },
    ]),
  ),
  overall: 70,
  evaluated: 20,
  excluded: 0,
  total: 20,
};
const identity = { organizationId: org, userId: user, role: "administrador" };
const header = (extra = {}) => ({
  id: diagnostic,
  organization_id: org,
  company_id: company,
  rubric_version: "1.0",
  previous_diagnostic_id: null,
  title: "Avaliação",
  reference_at: at,
  company_snapshot: {
    name: "Fixture",
    industry: null,
    city: null,
    state: null,
    website: null,
  },
  status: "draft",
  commercial_summary: "",
  score_snapshot: null,
  created_by: user,
  updated_by: user,
  created_at: at,
  updated_at: at,
  finalized_at: null,
  finalized_by: null,
  archived_at: null,
  archived_by: null,
  archive_reason: null,
  row_version: 1,
  ...extra,
});
const catalogue = () => [
  ...scoreCodes.map((code, i) => ({
    rubric_version: "1.0",
    code,
    kind: "score",
    category: { GBP: "google", SOC: "social", WEB: "web", POS: "positioning" }[
      code.slice(0, 3)
    ],
    position: i + 1,
    weight: 1,
  })),
  {
    rubric_version: "1.0",
    code: "ADS-META-01",
    kind: "advertising",
    category: "social",
    position: 21,
    weight: 0,
  },
  {
    rubric_version: "1.0",
    code: "ADS-GOOGLE-01",
    kind: "advertising",
    category: "positioning",
    position: 22,
    weight: 0,
  },
];
function mockDb(extra = {}, options = {}) {
  const rows = {
    companies: [{ id: company, organization_id: org, archived_at: null }],
    digital_diagnostics: [header()],
    digital_rubric_versions: [
      {
        version: "1.0",
        published: true,
        title: "Catálogo",
        rules: "Manual",
        created_at: at,
      },
    ],
    digital_rubric_criteria: catalogue(),
    ...extra,
  };
  const calls = [];
  const db = {
    calls,
    rows,
    rpc: async (name, args) => {
      calls.push({ rpc: name, args });
      return options.rpc
        ? options.rpc(name, args)
        : {
            data: {
              id: args.p_id ?? diagnostic,
              row_version:
                args.p_expected_version === null
                  ? 1
                  : args.p_expected_version + 1,
              status: args.p_action === "finalize" ? "finalized" : "draft",
              score: args.p_action === "finalize" ? officialFixtureScore : null,
              ...(args.p_action === "archive" ? { archived: true } : {}),
            },
            error: null,
          };
    },
    from(table) {
      const plan = {
        table,
        columns: "*",
        filters: [],
        orders: [],
        range: null,
        single: false,
      };
      const run = async () => {
        calls.push(structuredClone(plan));
        if (options.execute) return options.execute(plan);
        if (options.error)
          return { data: null, error: options.error, status: options.status };
        let data = structuredClone(rows[table] ?? []);
        for (const [op, key, value] of plan.filters)
          data = data.filter((row) =>
            op === "not" ? row[key] !== null : row[key] === value,
          );
        const count = data.length;
        for (const [column, ascending] of [...plan.orders].reverse())
          data.sort(
            (a, b) =>
              (a[column] > b[column] ? 1 : a[column] < b[column] ? -1 : 0) *
              (ascending ? 1 : -1),
          );
        if (plan.range) data = data.slice(plan.range[0], plan.range[1] + 1);
        options.onRead?.(plan, rows);
        return {
          data: plan.single ? (data[0] ?? null) : data,
          error: null,
          count,
        };
      };
      const chain = {
        select(columns) {
          plan.columns = columns;
          return chain;
        },
        eq(key, value) {
          plan.filters.push(["eq", key, value]);
          return chain;
        },
        ilike(key, value) {
          plan.filters.push(["ilike", key, value]);
          return chain;
        },
        is(key, value) {
          plan.filters.push(["is", key, value]);
          return chain;
        },
        not(key, op, value) {
          assert.equal(op, "is");
          plan.filters.push(["not", key, value]);
          return chain;
        },
        order(key, { ascending = true } = {}) {
          plan.orders.push([key, ascending]);
          return chain;
        },
        range(from, to) {
          plan.range = [from, to];
          return chain;
        },
        maybeSingle() {
          plan.single = true;
          return run();
        },
        then(resolve, reject) {
          return run().then(resolve, reject);
        },
      };
      return chain;
    },
  };
  return db;
}
const create = (payload) => ({
  action: "create",
  company_id: company,
  payload: payload ?? {},
});
const edit = (extra = {}) => ({
  action: "save",
  company_id: company,
  id: diagnostic,
  row_version: 1,
  payload: {},
  ...extra,
});
const scored = (code = "GBP-01") => ({
  code,
  evaluation: "scored",
  score: 0,
  evidence: "Evidência observada",
  observed_at: at,
});
const finding = (extra) => ({
  problem: "Problema observado",
  recommendation: "Melhoria sugerida",
  basis_note: "Base verificada",
  service_kind: "site",
  commercial_priority: "low",
  priority_reason: "Necessidade identificada",
  basis_codes: ["WEB-02"],
  ...extra,
});

test("Diagnóstico: rascunho incompleto é válido; payloads de autoridade, nota oficial e campos desconhecidos são rejeitados", () => {
  assert.equal(mutationSchema.parse(create()).payload.rubric_version, "1.0");
  for (const key of [
    "organization_id",
    "created_by",
    "role",
    "permissions",
    "score_snapshot",
    "status",
  ]) {
    assert.equal(
      mutationSchema.safeParse({ ...create(), [key]: other }).success,
      false,
    );
    assert.equal(
      mutationSchema.safeParse(create({ [key]: other })).success,
      false,
    );
  }
  assert.equal(
    mutationSchema.safeParse(edit({ row_version: 0 })).success,
    false,
  );
  assert.equal(
    mutationSchema.safeParse(edit({ row_version: Number.MAX_SAFE_INTEGER + 1 }))
      .success,
    false,
  );
  assert.equal(
    mutationSchema.safeParse(edit({ payload: { company_id: other } })).success,
    false,
  );
  assert.equal(
    mutationSchema.safeParse(create({ rubric_version: "2.0" })).success,
    false,
  );
});
test("Diagnóstico: NE/NA são distintos de zero e avaliações exigem evidência, instante e justificativa", () => {
  assert.equal(observationSchema.parse(scored()).score, 0);
  assert.equal(
    observationSchema.parse({ code: "SOC-01", evaluation: "not_evaluated" })
      .score,
    null,
  );
  assert.equal(
    observationSchema.safeParse({ ...scored(), evaluation: "not_evaluated" })
      .success,
    false,
  );
  for (const bad of [
    { score: 3 },
    { evidence: "" },
    { observed_at: null },
    { code: "GBP-99" },
    { organization_id: org },
  ])
    assert.equal(
      observationSchema.safeParse({ ...scored(), ...bad }).success,
      false,
    );
  const na = {
    ...scored("SOC-02"),
    evaluation: "not_applicable",
    score: null,
    justification: "Canal ausente confirmado",
  };
  assert.equal(observationSchema.safeParse(na).success, true);
  assert.equal(
    observationSchema.safeParse({ ...na, justification: "" }).success,
    false,
  );
  assert.equal(
    observationSchema.safeParse({ ...na, code: "WEB-01" }).success,
    false,
  );
  assert.equal(
    observationSchema.safeParse({ ...na, code: "POS-05" }).success,
    false,
  );
});
test("Diagnóstico: datas preservam offset explícito; canais ausentes, URLs e anúncios inconclusivos têm validação", () => {
  assert.equal(instantSchema.parse(at), at);
  for (const date of [
    "2026-11-12T10:30:00",
    "2026-02-30T10:30:00Z",
    "2026-11-12T25:00:00Z",
  ])
    assert.equal(instantSchema.safeParse(date).success, false);
  assert.equal(
    channelSchema.safeParse({
      channel: "web",
      presence: "not_applicable",
      evidence: "Texto",
      observed_at: at,
    }).success,
    false,
  );
  assert.equal(
    channelSchema.safeParse({
      channel: "google",
      presence: "absent",
      evidence: "Ausência confirmada",
      observed_at: at,
    }).success,
    true,
  );
  for (const url of [
    "javascript:alert(1)",
    "https://user:password@example.test",
    "https:///",
    "https://example.test/?x=@secret",
  ])
    assert.equal(
      observationSchema.safeParse({ ...scored(), source_url: url }).success,
      false,
    );
  const ad = {
    platform: "meta",
    status: "inconclusive",
    advertiser_query: "Fixture",
    region: "Brasil",
    filters: "Consulta pública",
    evidence: "Identidade incerta",
    limitation: "Homônimo",
    observed_at: at,
  };
  assert.equal(adSchema.safeParse(ad).success, true);
  assert.equal(adSchema.safeParse({ ...ad, limitation: "" }).success, false);
  assert.equal(
    adSchema.safeParse({
      ...ad,
      period_start: "2026-11-12",
      period_end: "2026-11-11",
    }).success,
    false,
  );
  assert.equal(adSchema.safeParse({ ...ad, score: 2 }).success, false);
});
test("Diagnóstico: recomendações fundamentadas e qualificação independente, sem orçamento conhecido inventado", () => {
  const parsed = findingSchema.parse(finding());
  assert.equal(parsed.budget_amount, null);
  for (const bad of [
    { basis_codes: [] },
    { basis_note: "" },
    { basis_codes: ["WEB-02", "WEB-02"] },
    { commercial_priority: "high" },
    { budget_status: "known" },
    { budget_amount: 10 },
    { pipeline_status: "sent" },
  ])
    assert.equal(findingSchema.safeParse(finding(bad)).success, false);
  assert.equal(
    findingSchema.safeParse(
      finding({
        commercial_priority: "high",
        interest: "yes",
        qualification_source: "Conversa confirmada",
      }),
    ).success,
    true,
  );
  assert.equal(
    findingSchema.safeParse(
      finding({
        budget_status: "known",
        budget_amount: 0,
        qualification_source: "Valor confirmado",
      }),
    ).success,
    true,
  );
  assert.equal(
    mutationSchema.safeParse(
      create({
        channels: [
          { channel: "google", presence: "unknown" },
          { channel: "google", presence: "unknown" },
        ],
      }),
    ).success,
    false,
  );
  assert.equal(
    mutationSchema.safeParse(
      create({ findings: Array.from({ length: 51 }, () => finding()) }),
    ).success,
    false,
  );
  assert.equal(
    mutationSchema.safeParse(
      create({
        findings: Array.from({ length: 30 }, () =>
          finding({ problem: "Á".repeat(5000) }),
        ),
      }),
    ).success,
    false,
  );
});
test("Diagnóstico: listagem limita filtros, paginação, ordenação e organização", async () => {
  for (const filters of [
    { page: 0 },
    { size: 51 },
    { sort: "created_at;delete" },
    { organization_id: other },
  ])
    assert.equal(listSchema.safeParse(filters).success, false);
  const db = mockDb();
  const repo = diagnosticRepository(db, identity);
  await repo.list(company, {
    page: 2,
    size: 10,
    status: "draft",
    archived: "archived",
  });
  const query = db.calls.find((c) => c.table === "digital_diagnostics");
  assert.deepEqual(query.range, [10, 19]);
  assert.deepEqual(query.orders, [
    ["reference_at", false],
    ["id", true],
  ]);
  assert.ok(
    query.filters.some((f) => f[1] === "organization_id" && f[2] === org),
  );
  assert.ok(
    query.filters.some((f) => f[1] === "company_id" && f[2] === company),
  );
  assert.ok(
    query.filters.some((f) => f[0] === "not" && f[1] === "archived_at"),
  );
});
test("Diagnóstico: detalhe agrega os filhos somente após vínculo empresa/tenant; histórico inclui arquivados", async () => {
  const db = mockDb();
  const repo = diagnosticRepository(db, identity);
  const detail = await repo.detail(company, diagnostic);
  assert.equal(detail.catalogue.criteria.length, 22);
  assert.deepEqual(detail.observations, []);
  for (const query of db.calls.filter((c) =>
    [
      "digital_diagnostic_channels",
      "digital_diagnostic_observations",
      "digital_diagnostic_ads",
      "digital_diagnostic_findings",
      "digital_finding_basis",
    ].includes(c.table),
  )) {
    assert.ok(
      query.filters.some((f) => f[1] === "organization_id" && f[2] === org),
    );
    assert.ok(
      query.filters.some(
        (f) => f[1] === "diagnostic_id" && f[2] === diagnostic,
      ),
    );
  }
  const callsBefore = db.calls.length;
  await assert.rejects(
    repo.detail(other, diagnostic),
    (e) => e.code === "NOT_FOUND",
  );
  assert.equal(db.calls.length, callsBefore + 1);
  await repo.history(company);
  const query = db.calls.at(-1);
  assert.ok(!query.filters.some((f) => f[1] === "archived_at"));
  assert.equal(await repo.previous(company, diagnostic), null);
});

test("Diagnóstico: pesquisa de títulos é limitada e escapa curingas sem expressões livres", async () => {
  assert.equal(listSchema.safeParse({ q: "x".repeat(121) }).success, false);
  const db = mockDb();
  await diagnosticRepository(db, identity).list(company, { q: "50%_\\teste" });
  assert.deepEqual(
    db.calls.at(-1).filters.find((f) => f[0] === "ilike"),
    ["ilike", "title", "%50\\%\\_\\\\teste%"],
  );
});
test("Diagnóstico: leitura concorrente e catálogo incompleto falham sem devolver composição parcial", async () => {
  const db = mockDb(
    {},
    {
      onRead(plan, rows) {
        if (plan.table === "digital_diagnostics")
          rows.digital_diagnostics[0].row_version = 2;
      },
    },
  );
  await assert.rejects(
    diagnosticRepository(db, identity).detail(company, diagnostic),
    (e) => e.code === "CONFLICT",
  );
  await assert.rejects(
    diagnosticRepository(
      mockDb({ digital_rubric_criteria: [] }),
      identity,
    ).catalogue(),
    (e) => e.code === "UNAVAILABLE",
  );
});
test("Diagnóstico: criação usa exclusivamente RPC e identidade do contexto, sem autor ou pontuação do cliente", async () => {
  const db = mockDb();
  const repo = diagnosticRepository(db, identity);
  assert.equal((await repo.create(company, {})).row_version, 1);
  const call = db.calls.find((c) => c.rpc);
  assert.equal(call.rpc, "mutate_digital_diagnostic");
  assert.deepEqual(call.args, {
    p_org: org,
    p_id: null,
    p_expected_version: null,
    p_action: "create",
    p_payload: { rubric_version: "1.0", company_id: company },
  });
  for (const action of ["save", "finalize", "archive"]) {
    await repo[action](
      company,
      diagnostic,
      1,
      action === "archive" ? { archive_reason: "Histórico" } : {},
    );
    const saved = db.calls.at(-1);
    assert.equal(saved.args.p_action, action);
    assert.equal(saved.args.p_expected_version, 1);
    assert.ok(!Object.hasOwn(saved.args.p_payload, "company_id"));
  }
});
test("Diagnóstico: versão, autoria, finalização e arquivamento barram RPC indevida", async () => {
  for (const [row, actor, action, code] of [
    [header({ row_version: 2 }), identity, "save", "CONFLICT"],
    [
      header({ created_by: other }),
      { ...identity, role: "comercial" },
      "save",
      "FORBIDDEN",
    ],
    [header(), { ...identity, role: "comercial" }, "archive", "FORBIDDEN"],
    [header({ status: "finalized" }), identity, "finalize", "FINALIZED"],
    [header({ archived_at: at }), identity, "save", "ARCHIVED"],
  ]) {
    const db = mockDb({ digital_diagnostics: [row] });
    const repo = diagnosticRepository(db, actor);
    await assert.rejects(
      repo[action](
        company,
        diagnostic,
        1,
        action === "archive" ? { archive_reason: "Motivo" } : {},
      ),
      (e) => e.code === code,
    );
    assert.equal(db.calls.filter((c) => c.rpc).length, 0);
  }
  const db = mockDb();
  await assert.rejects(
    diagnosticRepository(db, { ...identity, role: "operacional" }).list(
      company,
    ),
    (e) => e.code === "FORBIDDEN",
  );
  assert.equal(db.calls.length, 0);
  const archived = mockDb({
    companies: [{ id: company, organization_id: org, archived_at: at }],
  });
  await assert.rejects(
    diagnosticRepository(archived, identity).create(company, {}),
    (e) => e.code === "COMPANY_ARCHIVED",
  );
  await assert.rejects(
    diagnosticRepository(mockDb(), identity).create(other, {}),
    (e) => e.code === "NOT_FOUND",
  );
});
test("Diagnóstico: Gestor edita rascunho alheio; seções omitidas são preservadas e análise anterior exige finalização", async () => {
  const db = mockDb({ digital_diagnostics: [header({ created_by: other })] });
  const repo = diagnosticRepository(db, { ...identity, role: "gestor" });
  await repo.save(company, diagnostic, 1, { title: "Revisão" });
  assert.deepEqual(db.calls.at(-1).args.p_payload, { title: "Revisão" });
  await repo.save(company, diagnostic, 1, { findings: [] });
  assert.deepEqual(db.calls.at(-1).args.p_payload, { findings: [] });
  await assert.rejects(
    repo.create(company, { previous_diagnostic_id: diagnostic }),
    (e) => e.code === "VALIDATION",
  );
  await assert.rejects(
    repo.create(company, { previous_diagnostic_id: other }),
    (e) => e.code === "NOT_FOUND",
  );
});

test("Diagnóstico: resultado RPC incoerente não vira sucesso nem dispara repetição", async () => {
  for (const response of [
    { id: diagnostic, row_version: 1, status: "draft", score: null },
    { id: other, row_version: 2, status: "draft", score: null },
    {
      id: diagnostic,
      row_version: 2,
      status: "finalized",
      score: officialFixtureScore,
    },
  ]) {
    const db = mockDb(
      {},
      { rpc: async () => ({ data: response, error: null }) },
    );
    await assert.rejects(
      diagnosticRepository(db, identity).save(company, diagnostic, 1, {}),
      (e) => e.code === "UNEXPECTED",
    );
    assert.equal(db.calls.filter((c) => c.rpc).length, 1);
  }
});

test("Diagnóstico: erros são sanitizados e não geram repetição automática", async () => {
  const old = console.error;
  const logs = [];
  console.error = (...args) => logs.push(args);
  try {
    for (const [code, expected] of [
      ["40001", "CONFLICT"],
      ["42501", "FORBIDDEN"],
      ["23514", "VALIDATION"],
      ["PGRST301", "SESSION_EXPIRED"],
      ["PGRST202", "UNAVAILABLE"],
      ["arbitrary-secret", "CONNECTION"],
    ]) {
      assert.throws(
        () =>
          diagnosticDatabaseError(
            { code, message: "provider-secret", details: "token-secret" },
            "mutate",
          ),
        (e) => e.code === expected && !e.message.includes("secret"),
      );
    }
    const db = mockDb(
      {},
      {
        rpc: async () => ({
          data: null,
          error: { code: "40001", message: "provider-secret" },
        }),
      },
    );
    const result = await executeDiagnosticMutation(
      async () => ({
        role: "administrador",
        repo: diagnosticRepository(db, identity),
      }),
      edit(),
    );
    assert.equal(result.code, "CONFLICT");
    assert.equal(db.calls.filter((c) => c.rpc).length, 1);
    assert.ok(!JSON.stringify(logs).includes("secret"));
    const badReply = mockDb(
      {},
      {
        rpc: async () => ({ data: { internal_secret: "secret" }, error: null }),
      },
    );
    await assert.rejects(
      diagnosticRepository(badReply, identity).create(company, {}),
      (e) => e.code === "UNEXPECTED" && !e.message.includes("secret"),
    );
    const network = mockDb(
      {},
      {
        execute: async () => {
          throw new Error("token-secret");
        },
      },
    );
    await assert.rejects(
      diagnosticRepository(network, identity).list(company),
      (e) => e.code === "CONNECTION",
    );
  } finally {
    console.error = old;
  }
});
test("Diagnóstico: erros de validação no servidor retornam mensagens amigáveis sem chamar a RPC", async () => {
  const db = mockDb();
  const repo = diagnosticRepository(db, identity);
  const input = create({
    title: "",
    findings: [
      {
        problem: "",
        recommendation: "",
        basis_note: "",
        service_kind: "site",
        commercial_priority: "medium",
        priority_reason: "",
        basis_codes: [],
      },
    ],
  });
  const result = await executeDiagnosticMutation(
    async () => ({ role: "administrador", repo }),
    input,
  );
  assert.equal(result.code, "VALIDATION");
  assert.deepEqual(result.fields["payload.title"], [
    "Informe o título do diagnóstico.",
  ]);
  assert.deepEqual(result.fields["payload.findings.0.basis_codes"], [
    "Selecione pelo menos um critério avaliado que fundamenta esta recomendação.",
  ]);
  assert.ok(
    !/Demasiado|vetor|Preencha este campo/.test(JSON.stringify(result.fields)),
  );
  assert.equal(db.calls.filter((call) => call.rpc).length, 0);
});

test("Diagnóstico: controlador revalida contexto por chamada, recusa campos forjados e conserva redirects de sessão", async () => {
  const db = mockDb();
  const repo = diagnosticRepository(db, identity);
  let requests = 0;
  const context = async () => {
    requests++;
    return { role: "administrador", repo };
  };
  assert.equal(
    (await executeDiagnosticMutation(context, create())).success,
    true,
  );
  assert.equal(
    (
      await executeDiagnosticMutation(
        context,
        create({ organization_id: other }),
      )
    ).code,
    "VALIDATION",
  );
  assert.equal(requests, 2);
  assert.equal(
    (
      await executeDiagnosticMutation(
        async () => ({ role: "operacional", repo }),
        create(),
      )
    ).code,
    "FORBIDDEN",
  );
  assert.equal(
    (
      await executeDiagnosticMutation(
        async () => ({ role: "comercial", repo }),
        edit({ action: "archive", payload: { archive_reason: "Histórico" } }),
      )
    ).code,
    "FORBIDDEN",
  );
  const redirect = new Error("NEXT_REDIRECT");
  await assert.rejects(
    executeDiagnosticMutation(async () => {
      throw redirect;
    }, create()),
    (e) => e === redirect,
  );
  const safe = await executeDiagnosticMutation(
    async () => ({
      role: "administrador",
      repo: {
        create: async () => {
          throw new Error("private-token");
        },
      },
    }),
    create(),
  );
  assert.equal(safe.code, "UNEXPECTED");
  assert.ok(!safe.message.includes("private-token"));
});

test("Diagnóstico: contexto SSR e Server Action usam identidade validada e invalidam rotas apenas após sucesso", async () => {
  const db = mockDb();
  let contextCalls = 0;
  let revalidated = [];
  globalThis.__diagnosticTest = {
    membership: async (module) => {
      contextCalls++;
      assert.equal(module, "diagnostico-digital");
      return {
        supabase: db,
        user: { id: user },
        organizationId: org,
        role: "administrador",
      };
    },
    revalidate: (path) => revalidated.push(path),
  };
  const stub = (code) =>
    `data:text/javascript;base64,${Buffer.from(code).toString("base64")}`;
  try {
    const queries = await load("queries", {
      ...replacements,
      "./repository": repository.url,
      "@/features/auth/access": stub(
        "export const requireMembership=(...args)=>globalThis.__diagnosticTest.membership(...args);",
      ),
    });
    const mutations = await load("mutations", replacements);
    const actions = await load("actions", {
      "./queries": queries.url,
      "./mutations": mutations.url,
      "next/cache": stub(
        "export const revalidatePath=path=>globalThis.__diagnosticTest.revalidate(path);",
      ),
    });
    assert.equal(
      (await actions.module.mutateDiagnostic(create())).success,
      true,
    );
    assert.deepEqual(revalidated, [
      "/diagnostico-digital",
      `/leads/${company}`,
      `/diagnostico-digital/${diagnostic}`,
    ]);
    revalidated = [];
    assert.equal(
      (await actions.module.mutateDiagnostic(create({ created_by: other })))
        .success,
      false,
    );
    assert.deepEqual(revalidated, []);
    assert.equal(contextCalls, 2);
    assert.equal(
      (await queries.module.getDiagnosticCatalogue()).criteria.length,
      22,
    );
    await queries.module.listCompanyDiagnostics(company);
    await queries.module.getDiagnosticHistory(company);
    await queries.module.getPreviousDiagnostic(company, diagnostic);
    assert.equal(contextCalls, 6);
    assert.ok(db.calls.filter((c) => c.rpc).every((c) => c.args.p_org === org));
  } finally {
    delete globalThis.__diagnosticTest;
  }
});

// Adaptador de teste: somente memória; nenhuma URL, chave ou .env é utilizada.
async function memoryClient(pg) {
  const name = (v) => {
    assert.match(v, /^[a-z_][a-z_0-9]*$/);
    return `"${v}"`;
  };
  const json = (value) =>
    JSON.parse(
      JSON.stringify(value, (_k, v) => (typeof v === "bigint" ? Number(v) : v)),
    );
  return mockDb(
    {},
    {
      execute: async (plan) => {
        try {
          const args = [];
          const where = plan.filters
            .map(([op, key, value]) => {
              if (op === "is") return `${name(key)} is null`;
              if (op === "not") return `${name(key)} is not null`;
              args.push(value);
              return `${name(key)}=$${args.length}`;
            })
            .join(" and ");
          const base = `from public.${name(plan.table)}${where ? ` where ${where}` : ""}`;
          const count = Number(
            (await pg.query(`select count(*) as n ${base}`, args)).rows[0].n,
          );
          const columns = plan.columns.split(",").map(name).join(",");
          let sql = `select ${columns} ${base}`;
          if (plan.orders.length)
            sql +=
              " order by " +
              plan.orders
                .map(([key, asc]) => `${name(key)} ${asc ? "asc" : "desc"}`)
                .join(",");
          if (plan.range) {
            args.push(plan.range[1] - plan.range[0] + 1, plan.range[0]);
            sql += ` limit $${args.length - 1} offset $${args.length}`;
          }
          const rows = json((await pg.query(sql, args)).rows);
          return {
            data: plan.single ? (rows[0] ?? null) : rows,
            error: null,
            count,
          };
        } catch (e) {
          return { data: null, error: { code: e.code } };
        }
      },
      rpc: async (name, args) => {
        assert.equal(name, "mutate_digital_diagnostic");
        try {
          const rows = (
            await pg.query(
              "select public.mutate_digital_diagnostic($1,$2,$3,$4,$5::jsonb) as result",
              [
                args.p_org,
                args.p_id,
                args.p_expected_version,
                args.p_action,
                JSON.stringify(args.p_payload),
              ],
            )
          ).rows;
          return { data: json(rows[0].result), error: null };
        } catch (e) {
          return { data: null, error: { code: e.code } };
        }
      },
    },
  );
}
test("Diagnóstico: repositório executa RPC real local com RLS, ciclo completo, versão, autoria e isolamento", async () => {
  const pg = new PGlite();
  try {
    await pg.exec(`create role anon;create role authenticated;create role service_role bypassrls;
      create schema auth;create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz);
      create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
      grant usage on schema auth to anon,authenticated;grant execute on function auth.uid() to anon,authenticated;`);
    for (const path of [
      "supabase/migrations/202611030001_core.sql",
      "supabase/migrations/202611030002_access.sql",
      "supabase/proposed-migrations/202611040001_leads.sql",
      "supabase/proposed-migrations/202611090001_digital_diagnostics.sql",
    ])
      await pg.exec(
        await readFile(new URL(`../${path}`, import.meta.url), "utf8"),
      );
    for (const n of [10, 11, 12, 13, 14])
      await pg.query("insert into auth.users values($1,$2,now())", [
        id(n),
        `fixture-${n}@example.test`,
      ]);
    const orgA = (
      await pg.query(
        "select private.bootstrap_organization('Fixture A',$1) as id",
        [id(10)],
      )
    ).rows[0].id;
    const orgB = (
      await pg.query(
        "select private.bootstrap_organization('Fixture B',$1) as id",
        [id(11)],
      )
    ).rows[0].id;
    await pg.query(
      "insert into public.organization_members(organization_id,user_id,role,active) values($1,$2,'comercial',true),($1,$3,'operacional',true),($1,$4,'comercial',false)",
      [orgA, id(12), id(13), id(14)],
    );
    const companyA = (
      await pg.query(
        "insert into public.companies(organization_id,name) values($1,'Fixture A') returning id",
        [orgA],
      )
    ).rows[0].id;
    const companyB = (
      await pg.query(
        "insert into public.companies(organization_id,name) values($1,'Fixture B') returning id",
        [orgB],
      )
    ).rows[0].id;
    const asUser = async (n, organization, role) => {
      await pg.exec("reset role");
      await pg.query("select set_config('request.jwt.claim.sub',$1,false)", [
        id(n),
      ]);
      await pg.exec("set role authenticated");
      return diagnosticRepository(await memoryClient(pg), {
        organizationId: organization,
        userId: id(n),
        role,
      });
    };
    let repo = await asUser(10, orgA, "administrador");
    const made = await repo.create(companyA, {});
    assert.equal(made.row_version, 1);
    const initial = await repo.detail(companyA, made.id);
    assert.equal(initial.channels.length, 3);
    assert.equal(initial.observations.length, 20);
    assert.equal(initial.ads.length, 2);
    assert.equal(initial.catalogue.criteria.length, 22);
    assert.ok(
      initial.observations.every(
        (o) => o.evaluation === "not_evaluated" && o.score === null,
      ),
    );
    const payload = {
      title: "Avaliação completa",
      commercial_summary: "Oportunidades observadas e fundamentadas.",
      reference_at: at,
      channels: ["google", "social", "web"].map((channel) => ({
        channel,
        presence: "present",
        evidence: "Canal verificado",
        observed_at: at,
      })),
      observations: scoreCodes.map((code) => ({ ...scored(code), score: 2 })),
      ads: ["meta", "google"].map((platform) => ({
        platform,
        status: "inconclusive",
        advertiser_query: "Fixture",
        region: "Brasil",
        filters: "Consulta pública",
        evidence: "Identidade incerta",
        limitation: "Sem atribuição suficiente",
        observed_at: at,
      })),
      findings: [finding()],
    };
    const saved = await repo.save(companyA, made.id, 1, payload);
    assert.equal(saved.row_version, 2);
    const full = await repo.detail(companyA, made.id);
    assert.equal(full.findings.length, 1);
    assert.equal(full.basis.length, 1);
    assert.equal(full.diagnostic.reference_at, "2026-11-12T13:30:00.000Z");
    await assert.rejects(
      repo.save(companyA, made.id, 1, { title: "Sobrescrita" }),
      (e) => e.code === "CONFLICT",
    );
    const finalized = await repo.finalize(companyA, made.id, 2);
    assert.equal(finalized.status, "finalized");
    assert.equal(finalized.score.overall, 100);
    await assert.rejects(
      repo.save(companyA, made.id, 3, {}),
      (e) => e.code === "FINALIZED",
    );
    await repo.archive(companyA, made.id, 3, {
      archive_reason: "Análise histórica",
    });
    assert.equal((await repo.list(companyA)).count, 0);
    assert.equal((await repo.history(companyA)).count, 1);
    const next = await repo.create(companyA, {
      previous_diagnostic_id: made.id,
    });
    assert.equal((await repo.previous(companyA, next.id)).id, made.id);
    const old = console.error;
    console.error = () => {};
    try {
      await assert.rejects(
        repo.finalize(companyA, next.id, 1),
        (e) => e.code === "VALIDATION",
      );
      repo = await asUser(11, orgB, "administrador");
      await assert.rejects(
        repo.detail(companyA, next.id),
        (e) => e.code === "NOT_FOUND",
      );
      await assert.rejects(
        repo.save(companyB, next.id, 1, {}),
        (e) => e.code === "NOT_FOUND",
      );
      await assert.rejects(
        repo.create(companyA, {}),
        (e) => e.code === "NOT_FOUND",
      );
      repo = await asUser(12, orgA, "comercial");
      assert.equal(
        (await repo.detail(companyA, next.id)).diagnostic.id,
        next.id,
      );
      await assert.rejects(
        repo.save(companyA, next.id, 1, {}),
        (e) => e.code === "FORBIDDEN",
      );
      const own = await repo.create(companyA, {});
      await repo.save(companyA, own.id, 1, { title: "Rascunho próprio" });
      await assert.rejects(
        repo.archive(companyA, own.id, 2, { archive_reason: "Motivo" }),
        (e) => e.code === "FORBIDDEN",
      );
      repo = await asUser(13, orgA, "operacional");
      await assert.rejects(repo.list(companyA), (e) => e.code === "FORBIDDEN");
      // Mesmo com contexto obsoleto, RLS/RPC recusam membro inativo e JWT sem associação.
      repo = await asUser(14, orgA, "comercial");
      await assert.rejects(repo.list(companyA), (e) => e.code === "NOT_FOUND");
      repo = await asUser(11, orgA, "administrador");
      await assert.rejects(
        repo.create(companyA, {}),
        (e) => e.code === "NOT_FOUND",
      );
    } finally {
      console.error = old;
    }
    await pg.exec("reset role");
    assert.equal(
      Number(
        (
          await pg.query(
            "select count(*) as n from public.digital_diagnostics where organization_id=$1",
            [orgB],
          )
        ).rows[0].n,
      ),
      0,
    );
  } finally {
    await pg.close();
  }
});
