import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import ts from "typescript";
import { updateOwnName } from "../src/features/profile/profile.ts";
import {
  companySchema,
  contactSchema,
  activitySchema,
  filterSchema,
  parseFilters,
  escapeLike,
  safeWebUrl,
  LeadError,
} from "../src/features/leads/schemas.ts";
const schemasUrl = new URL("../src/features/leads/schemas.ts", import.meta.url)
  .href;
async function load(name) {
  const source = (
    await readFile(
      new URL(`../src/features/leads/${name}.ts`, import.meta.url),
      "utf8",
    )
  )
    .replaceAll('"./schemas"', JSON.stringify(schemasUrl))
    .replaceAll(
      '"../auth/permissions"',
      JSON.stringify(
        new URL("../src/features/auth/permissions.ts", import.meta.url).href,
      ),
    );
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.ESNext,
      target: ts.ScriptTarget.ES2022,
    },
  });
  return import(
    `data:text/javascript;base64,${Buffer.from(outputText).toString("base64")}`
  );
}
const { executeLeadMutation } = await load("mutations");
const { leadRepository } = await load("repository");
const { assigneeLabel, assigneeOptions, defaultAssignee } =
  await load("assignees");
const id = "00000000-0000-4000-8000-000000000001";
const other = "00000000-0000-4000-8000-000000000002";
test("Responsáveis exibem nome e perfil, sem UUID no rótulo, e o padrão respeita elegibilidade", () => {
  const member = {
    user_id: id,
    full_name: " Kleber Gomes ",
    role: "administrador",
    active: true,
  };
  assert.equal(assigneeLabel(member), "Kleber Gomes (Administrador)");
  const unnamed = {
    ...member,
    user_id: other,
    full_name: " \t ",
    role: "comercial",
  };
  assert.equal(assigneeLabel(unnamed), "Usuário sem nome (Comercial)");
  const choices = assigneeOptions([member, unnamed]);
  assert.equal(choices[0].value, id);
  assert.equal(choices[1].value, other);
  for (const choice of choices) {
    assert.ok(!choice.label.includes(id));
    assert.ok(!choice.label.includes(other));
  }
  assert.equal(defaultAssignee([member, unnamed], id), id);
  assert.equal(defaultAssignee([{ ...member, active: false }], id), "");
  assert.equal(defaultAssignee([{ ...member, role: "operacional" }], id), "");
  assert.equal(defaultAssignee([member], other), "");
  assert.equal(assigneeOptions([{ ...member, active: false }]).length, 0);
  assert.match(
    assigneeOptions([{ ...member, active: false }], id)[0].label,
    /Inativo/,
  );
  assert.equal(assigneeLabel(null), "Usuário sem nome (Perfil não informado)");
});
test("Atualização de nome limita payload e usuário, valida dados e trata conflitos sem vazar erro", async () => {
  const calls = [];
  let response = { data: { id }, error: null };
  const chain = {
    update: (values) => {
      calls.push(["update", values]);
      return chain;
    },
    eq: (...args) => {
      calls.push(["eq", ...args]);
      return chain;
    },
    select: () => chain,
    maybeSingle: async () => response,
  };
  const db = {
    from: (table) => {
      assert.equal(table, "profiles");
      return chain;
    },
  };
  const valid = {
    full_name: " Kleber Gomes ",
    expected_full_name: "",
    id: other,
    user_id: other,
    role: "administrador",
  };
  assert.equal((await updateOwnName(db, id, valid)).success, true);
  assert.deepEqual(calls[0], ["update", { full_name: "Kleber Gomes" }]);
  assert.deepEqual(calls[1], ["eq", "id", id]);
  assert.deepEqual(calls[2], ["eq", "full_name", ""]);
  for (const name of [" ", "a".repeat(161), "Nome\u0000inválido"]) {
    const prior = calls.length;
    assert.equal(
      (await updateOwnName(db, id, { ...valid, full_name: name })).success,
      undefined,
    );
    assert.equal(calls.length, prior);
  }
  response = { data: null, error: null };
  assert.match((await updateOwnName(db, id, valid)).message, /Recarregue/);
  response = { data: null, error: { message: "segredo do provedor" } };
  assert.doesNotMatch((await updateOwnName(db, id, valid)).message, /segredo/);
});
const input = (extra = {}) => ({
  name: " Empresa real ",
  industry: "Serviços",
  city: "São Paulo",
  state: "SP",
  phone: "(11) 99999-9999",
  whatsapp: "",
  email: "CONTATO@EXAMPLE.TEST",
  instagram: "@empresa",
  website: "https://example.test",
  notes: "",
  priority: "alta",
  commercial_status: "novo",
  owner_id: "",
  ...extra,
});
const form = (values) => {
  const f = new FormData();
  Object.entries(values).forEach(([k, v]) => f.set(k, String(v)));
  return f;
};
function mockRepo(extra = {}) {
  return {
    company: async () => ({ id, owner_id: null }),
    assignees: async () => [],
    duplicates: async () => [],
    create: async () => id,
    updateCompany: async () => {},
    saveChild: async () => {},
    childCompany: async () => true,
    interaction: async () => {},
    ...extra,
  };
}
test("Zod valida empresas, contatos, URLs, limites, datas e normalização", () => {
  const parsed = companySchema.parse(input({ organization_id: other }));
  assert.equal(parsed.name, "Empresa real");
  assert.equal(parsed.phone, "11999999999");
  assert.equal(parsed.email, "contato@example.test");
  assert.equal(parsed.notes, null);
  assert.equal("organization_id" in parsed, false);
  for (const patch of [
    { name: " " },
    { name: "a".repeat(201) },
    { state: "XX" },
    { email: "x" },
    { website: "javascript:alert(1)" },
    { website: "https://user:secret@example.test" },
    { phone: "abc" },
    { priority: "inventada" },
    { owner_id: "forjado" },
    { instagram: "https://evil.test/profile" },
  ])
    assert.equal(companySchema.safeParse(input(patch)).success, false);
  assert.equal(
    contactSchema.safeParse({
      full_name: " ",
      email: "",
      phone: "",
      whatsapp: "",
      position: "",
      notes: "",
    }).success,
    false,
  );
  assert.equal(
    activitySchema.safeParse({
      title: "Reunião",
      description: "",
      assigned_to: "",
      due_at: "2026-11-10T10:00",
    }).success,
    false,
  );
  assert.equal(
    activitySchema.parse({
      title: "Reunião",
      description: "",
      assigned_to: "",
      due_at: "2026-11-10T10:00:00-03:00",
    }).due_at,
    "2026-11-10T13:00:00.000Z",
  );
  assert.equal(safeWebUrl("data:text/html,oi"), null);
  assert.equal(safeWebUrl("https://example.test"), "https://example.test/");
});
test("Filtros são limitados e ordenação/paginação não aceitam expressões livres", () => {
  assert.equal(
    filterSchema.safeParse({ sort: "name desc;drop" }).success,
    false,
  );
  for (const values of [
    { page: 0 },
    { page: 10001 },
    { size: 100000 },
    { owner: "org.evil" },
    { q: ["a", "b"] },
  ])
    assert.equal(parseFilters(values).invalid, true);
  assert.equal(parseFilters({ q: "x", page: "2", size: "10" }).filters.page, 2);
  assert.equal(escapeLike("50%_\\*"), "50\\%\\_\\\\\\*");
});
test("Mutações revalidam contexto e barram Operacional antes do banco", async () => {
  let calls = 0;
  let reads = 0;
  const context = async () => {
    calls++;
    return {
      role: "operacional",
      repo: mockRepo({
        company: async () => {
          reads++;
          return null;
        },
      }),
    };
  };
  const result = await executeLeadMutation(
    context,
    form({ intent: "archive", company_id: id, row_version: 1 }),
  );
  assert.match(result.message, /permissão/);
  assert.equal(calls, 1);
  assert.equal(reads, 0);
  await assert.rejects(
    executeLeadMutation(async () => {
      throw new Error("sem sessão");
    }, form({})),
    /sem sessão/,
  );
});
test("Cadastro e edição usam payload permitido, transação RPC e controle de versão", async () => {
  let created = 0,
    updated = 0;
  const repo = mockRepo({
    create: async (company, contact) => {
      created++;
      assert.equal(company.organization_id, undefined);
      assert.equal(company.created_by, undefined);
      assert.equal(company.name, "Empresa real");
      assert.equal(contact.full_name, "Pessoa");
      return id;
    },
    updateCompany: async (companyId, version, company) => {
      updated++;
      assert.equal(companyId, id);
      assert.equal(version, 7);
      assert.equal(company.organization_id, undefined);
    },
  });
  const context = async () => ({ role: "comercial", repo });
  let result = await executeLeadMutation(
    context,
    form({
      intent: "company-create",
      ...input(),
      organization_id: other,
      created_by: other,
      contact_full_name: "Pessoa",
    }),
  );
  assert.equal(result.success, true);
  assert.equal(created, 1);
  assert.match(result.destination, new RegExp(id));
  result = await executeLeadMutation(
    context,
    form({
      intent: "company-update",
      ...input(),
      id,
      row_version: 7,
      organization_id: other,
    }),
  );
  assert.equal(result.success, true);
  assert.equal(updated, 1);
  result = await executeLeadMutation(
    context,
    form({ intent: "company-update", ...input(), id: "outro", row_version: 7 }),
  );
  assert.equal(result.success, undefined);
  assert.equal(updated, 1);
});
test("Duplicidades exigem confirmação, responsável externo é rejeitado e conflito não sobrescreve", async () => {
  let created = 0;
  const repo = mockRepo({
    duplicates: async () => [{ id: other, name: "Possível duplicidade" }],
    create: async () => {
      created++;
      return id;
    },
  });
  const context = async () => ({ role: "gestor", repo });
  let result = await executeLeadMutation(
    context,
    form({ intent: "company-create", ...input() }),
  );
  assert.equal(result.duplicates.length, 1);
  assert.equal(created, 0);
  result = await executeLeadMutation(
    context,
    form({ intent: "company-create", ...input(), confirm_duplicates: "yes" }),
  );
  assert.equal(result.success, true);
  assert.equal(created, 1);
  result = await executeLeadMutation(
    context,
    form({ intent: "company-create", ...input({ owner_id: other }) }),
  );
  assert.match(result.message, /responsável ativo/);
  repo.updateCompany = async () => {
    throw new LeadError("Registro atualizado por outra pessoa.");
  };
  result = await executeLeadMutation(
    context,
    form({
      intent: "company-update",
      ...input(),
      id,
      row_version: 1,
      confirm_duplicates: "yes",
    }),
  );
  assert.match(result.message, /outra pessoa/);
});
test("Contatos, atividades, histórico e arquivamento não aceitam identidade forjada", async () => {
  const writes = [];
  const repo = mockRepo({
    saveChild: async (...args) => writes.push(args),
    interaction: async (...args) => writes.push(args),
    updateCompany: async (...args) => writes.push(args),
  });
  const context = async () => ({ role: "administrador", repo });
  let result = await executeLeadMutation(
    context,
    form({
      intent: "contact",
      company_id: id,
      full_name: "Contato",
      position: "",
      email: "",
      phone: "",
      whatsapp: "",
      notes: "",
      organization_id: other,
    }),
  );
  assert.equal(result.success, true);
  assert.equal(writes[0][2].organization_id, undefined);
  result = await executeLeadMutation(
    context,
    form({
      intent: "interaction",
      company_id: id,
      kind: "nota",
      summary: "Histórico",
      contact_id: "",
      created_by: other,
    }),
  );
  assert.equal(result.success, true);
  assert.equal(writes[1][1].created_by, undefined);
  repo.childCompany = async () => false;
  result = await executeLeadMutation(
    context,
    form({
      intent: "interaction",
      company_id: id,
      kind: "nota",
      summary: "Histórico",
      contact_id: other,
    }),
  );
  assert.match(result.message, /Contato indisponível/);
  result = await executeLeadMutation(
    context,
    form({ intent: "complete", company_id: id, id: other, row_version: 3 }),
  );
  assert.equal(result.success, true);
  assert.ok(writes[2][2].completed_at);
  result = await executeLeadMutation(
    context,
    form({ intent: "archive", company_id: id, row_version: 2 }),
  );
  assert.equal(result.success, true);
  assert.ok(writes[3][2].archived_at);
  repo.company = async () => null;
  result = await executeLeadMutation(
    context,
    form({ intent: "restore", company_id: other, row_version: 1 }),
  );
  assert.match(result.message, /indisponível/);
  assert.equal(writes.length, 4);
  repo.company = async () => {
    throw new Error("senha interna do provedor");
  };
  result = await executeLeadMutation(
    context,
    form({ intent: "archive", company_id: id, row_version: 1 }),
  );
  assert.doesNotMatch(result.message, /senha/);
});
test("Repositório aplica tenant em leituras e escritas, paginação estável e versão", async () => {
  const calls = [];
  const db = {
    from: (table) => {
      const ops = [["table", table]];
      calls.push(ops);
      const chain = {
        then: (resolve, reject) =>
          Promise.resolve({ data: [], error: null, count: 0 }).then(
            resolve,
            reject,
          ),
      };
      for (const method of [
        "select",
        "eq",
        "ilike",
        "neq",
        "is",
        "not",
        "order",
        "range",
        "limit",
        "update",
        "insert",
        "maybeSingle",
      ])
        chain[method] = (...args) => {
          ops.push([method, ...args]);
          return chain;
        };
      return chain;
    },
    rpc: async (name, args) => {
      calls.push([["rpc", name, args]]);
      return { data: id, error: null };
    },
  };
  const repo = leadRepository(db, id);
  await repo.list(filterSchema.parse({ q: "a,b)%", page: 2, sort: "name" }));
  assert.ok(
    calls[0].some(
      (c) => c[0] === "eq" && c[1] === "organization_id" && c[2] === id,
    ),
  );
  assert.deepEqual(
    calls[0].find((c) => c[0] === "range"),
    ["range", 25, 49],
  );
  assert.deepEqual(
    calls[0].filter((c) => c[0] === "order").map((c) => c[1]),
    ["name", "id"],
  );
  assert.equal(
    calls[0].some((c) => c[0] === "or"),
    false,
  );
  await repo.duplicates(companySchema.parse(input()), other);
  await repo.detail(other, "activities", 2);
  await assert.rejects(
    repo.saveChild("contacts", other, { full_name: "Pessoa" }, other, 8),
    /atualizado/,
  );
  const update = calls.at(-1);
  assert.ok(
    update.some(
      (c) => c[0] === "eq" && c[1] === "company_id" && c[2] === other,
    ),
  );
  assert.ok(
    update.some((c) => c[0] === "eq" && c[1] === "row_version" && c[2] === 8),
  );
  for (const call of calls)
    assert.ok(
      call.some(
        (c) => c[0] === "eq" && c[1] === "organization_id" && c[2] === id,
      ),
    );
  await repo.create(companySchema.parse(input()), null);
  assert.equal(calls.at(-1)[0][2].p_org, id);
});
