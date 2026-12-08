import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import ts from "typescript";
import { PGlite } from "@electric-sql/pglite";
import { activitySchema } from "../src/features/leads/schemas.ts";
const root = new URL("../", import.meta.url);
const datesUrl = new URL("src/features/leads/activity-dates.ts", root).href;
const schemasUrl = new URL("src/features/leads/schemas.ts", root).href;
async function load(name) {
  const source = (
    await readFile(new URL(`src/features/leads/${name}.ts`, root), "utf8")
  ).replaceAll('"./schemas"', JSON.stringify(schemasUrl));
  const code = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.ESNext,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText;
  return import(
    `data:text/javascript;base64,${Buffer.from(code).toString("base64")}`
  );
}
const { executeLeadMutation } = await load("mutations");
const { leadRepository } = await load("repository");
const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const form = (values) => {
  const data = new FormData();
  for (const [k, v] of Object.entries(values)) data.set(k, String(v));
  return data;
};

test("Atividades: falha do Supabase mantém código de diagnóstico sem expor payload sensível", async (t) => {
  const logs = [];
  t.mock.method(console, "error", (...args) => logs.push(args));
  for (const code of [
    "42501",
    "23503",
    "PGRST204",
    "22007",
    "sensitive-token",
  ]) {
    const db = {
      from: () => ({
        insert: () => ({
          select: async () => ({
            data: null,
            error: {
              code,
              message: "private-title",
              details: "private-email",
              hint: "private-token",
            },
          }),
        }),
      }),
    };
    const repo = leadRepository(db, uuid(1));
    await assert.rejects(
      repo.saveChild("activities", uuid(2), { title: "private-title" }),
      (error) => {
        assert.match(error.message, /Falha ao salvar a atividade/);
        assert.ok(
          error.message.includes(code === "sensitive-token" ? "UNKNOWN" : code),
        );
        assert.doesNotMatch(error.message, /private-|sensitive-token/);
        return true;
      },
    );
  }
  assert.equal(logs.length, 5);
  assert.deepEqual(logs[0], [
    "[leads.activity] database_error",
    { operation: "insert", code: "42501" },
  ]);
  assert.doesNotMatch(
    JSON.stringify(logs),
    /private-|sensitive-token|00000000/,
  );
});

test("Atividades: conversão no dispositivo mantém prazo, segundos e milissegundos em diferentes fusos", () => {
  for (const [zone, local, utc] of [
    [
      "America/Sao_Paulo",
      "2026-11-09T10:30:45.123",
      "2026-11-09T13:30:45.123Z",
    ],
    ["UTC", "2026-11-09T10:30:45.123", "2026-11-09T10:30:45.123Z"],
    ["America/New_York", "2026-07-09T10:30:45.123", "2026-07-09T14:30:45.123Z"],
  ]) {
    const script = `import {localDateInput,localDateToInstant} from ${JSON.stringify(datesUrl)};console.log(JSON.stringify({local:localDateInput(${JSON.stringify(utc)}),utc:localDateToInstant(${JSON.stringify(local)})}));`;
    const result = JSON.parse(
      execFileSync(process.execPath, ["--input-type=module", "-e", script], {
        env: { ...process.env, TZ: zone },
        encoding: "utf8",
      }),
    );
    assert.deepEqual(result, { local, utc }, zone);
  }
});
test("Atividades: datas impossíveis e horário inexistente de verão são recusados sem normalização", () => {
  const script = `import assert from 'node:assert/strict';import {localDateInput,localDateToInstant} from ${JSON.stringify(datesUrl)};
    for(const v of ['2026-02-30T10:30','2026-11-09T24:30','2026-13-09T10:30','0000-01-01T10:00','2026-03-08T02:30','texto','2026-11-09T10:30Z']) assert.throws(()=>localDateToInstant(v));
    assert.equal(localDateToInstant(''),'');assert.equal(localDateInput(null),'');assert.equal(localDateInput(undefined),'');assert.throws(()=>localDateInput('inválido'));
    assert.equal(localDateInput('2026-11-09T15:30:00Z'),'2026-11-09T10:30');
    assert.equal(localDateToInstant('2026-11-09T10:30:45.1'),'2026-11-09T15:30:45.100Z');`;
  const ambiguous = `import assert from 'node:assert/strict';import {localDateInput,localDateToInstant} from ${JSON.stringify(datesUrl)};
    const stored='2026-11-01T06:30:45.100Z';const local=localDateInput(stored);
    assert.equal(local,'2026-11-01T01:30:45.100');assert.equal(localDateToInstant(local,stored),stored);
    assert.equal(localDateToInstant('2026-11-01T01:30:45.1',stored),stored);
    assert.notEqual(localDateToInstant('2026-11-01T03:00',stored),stored);`;
  execFileSync(process.execPath, ["--input-type=module", "-e", script], {
    env: { ...process.env, TZ: "America/New_York" },
    encoding: "utf8",
  });
  execFileSync(process.execPath, ["--input-type=module", "-e", ambiguous], {
    env: { ...process.env, TZ: "America/New_York" },
    encoding: "utf8",
  });
});
test("Atividades: validação no servidor exige data com fuso e limita payload de edição", () => {
  const input = {
    title: " Follow-up ",
    description: " Conversar com cliente ",
    due_at: "2026-11-09T10:30:45.123-03:00",
    assigned_to: uuid(3),
    organization_id: uuid(99),
    completed_at: "2020-01-01T00:00:00Z",
  };
  const parsed = activitySchema.parse(input);
  assert.deepEqual(parsed, {
    title: "Follow-up",
    description: "Conversar com cliente",
    due_at: "2026-11-09T13:30:45.123Z",
    assigned_to: uuid(3),
  });
  for (const patch of [
    { title: " " },
    { description: "a".repeat(5001) },
    { title: "a".repeat(201) },
    { assigned_to: "forjado" },
    { due_at: "2026-11-09T10:30" },
    { due_at: "2026-02-30T10:30:00Z" },
  ])
    assert.equal(
      activitySchema.safeParse({ ...input, ...patch }).success,
      false,
    );
  assert.deepEqual(
    activitySchema.parse({
      title: "Sem prazo",
      description: "",
      due_at: "",
      assigned_to: "",
    }),
    { title: "Sem prazo", description: null, due_at: null, assigned_to: null },
  );
});

// Adapter mínimo do protocolo usado pelo repositório. Executa SQL real com RLS,
// não replica as regras comerciais nem utiliza rede/credenciais do Supabase.
function sqlClient(db) {
  const identifier = (value) => {
    assert.match(value, /^[a-z_]+$/);
    return `"${value}"`;
  };
  return {
    from(table) {
      let payload,
        operation = "select",
        columns = "id";
      const filters = [];
      const builder = {
        select(value) {
          columns = value;
          return builder;
        },
        eq(name, value) {
          filters.push([name, value]);
          return builder;
        },
        insert(value) {
          operation = "insert";
          payload = value;
          return builder;
        },
        update(value) {
          operation = "update";
          payload = value;
          return builder;
        },
        async maybeSingle() {
          const result = await run();
          return { ...result, data: result.data?.[0] ?? null };
        },
        then(resolve, reject) {
          return run().then(resolve, reject);
        },
      };
      async function run() {
        try {
          const args = [];
          const parameter = (value) => {
            args.push(value);
            return `$${args.length}`;
          };
          const list = columns.split(",").map(identifier).join(",");
          let sql;
          if (operation === "insert") {
            const entries = Object.entries(payload);
            sql = `insert into public.${identifier(table)} (${entries.map(([k]) => identifier(k)).join(",")}) values (${entries.map(([, v]) => parameter(v)).join(",")}) returning ${list}`;
          } else {
            const set =
              operation === "update"
                ? Object.entries(payload)
                    .map(([k, v]) => `${identifier(k)}=${parameter(v)}`)
                    .join(",")
                : null;
            const where = filters
              .map(([k, v]) => `${identifier(k)}=${parameter(v)}`)
              .join(" and ");
            sql =
              operation === "update"
                ? `update public.${identifier(table)} set ${set} where ${where} returning ${list}`
                : `select ${list} from public.${identifier(table)} where ${where}`;
          }
          return { data: (await db.query(sql, args)).rows, error: null };
        } catch (error) {
          return { data: null, error: { code: error.code } };
        }
      }
      return builder;
    },
    async rpc(name, args) {
      assert.equal(name, "lead_assignees");
      try {
        return {
          data: (
            await db.query("select * from public.lead_assignees($1,$2)", [
              args.p_org,
              args.p_include_inactive,
            ])
          ).rows,
          error: null,
        };
      } catch (error) {
        return { data: null, error: { code: error.code } };
      }
    },
  };
}

test("Atividades: ciclo real local pelo serviço/repositório preserva dados, versão e isolamento RLS", async () => {
  const db = new PGlite();
  const rows = async (sql, args = []) => (await db.query(sql, args)).rows;
  const scalar = async (sql, args = []) =>
    Object.values((await rows(sql, args))[0])[0];
  const asUser = async (n) => {
    await db.exec("reset role");
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [
      n ? uuid(n) : "",
    ]);
    await db.exec(n ? "set role authenticated" : "set role anon");
  };
  try {
    await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;
      create schema auth;create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz);
      create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
      grant usage on schema auth to anon,authenticated;grant execute on function auth.uid() to anon,authenticated;`);
    for (const path of [
      "supabase/migrations/202611030001_core.sql",
      "supabase/migrations/202611030002_access.sql",
      "supabase/proposed-migrations/202611040001_leads.sql",
    ])
      await db.exec(await readFile(new URL(path, root), "utf8"));
    for (let n = 1; n <= 6; n++)
      await db.query("insert into auth.users values($1,$2,now())", [
        uuid(n),
        `fixture-${n}@example.test`,
      ]);
    const a = await scalar(
      "select private.bootstrap_organization('Fixture A',$1)",
      [uuid(1)],
    );
    const b = await scalar(
      "select private.bootstrap_organization('Fixture B',$1)",
      [uuid(2)],
    );
    await db.query(
      "insert into public.organization_members(organization_id,user_id,role,active) values($1,$2,'comercial',true),($1,$3,'operacional',true),($1,$4,'gestor',true),($1,$5,'comercial',false)",
      [a, uuid(3), uuid(4), uuid(5), uuid(6)],
    );
    const ca = await scalar(
      "insert into public.companies(organization_id,name) values($1,'Fixture empresa A') returning id",
      [a],
    );
    const ca2 = await scalar(
      "insert into public.companies(organization_id,name) values($1,'Fixture empresa A2') returning id",
      [a],
    );
    const cb = await scalar(
      "insert into public.companies(organization_id,name) values($1,'Fixture empresa B') returning id",
      [b],
    );
    const client = sqlClient(db);
    const repo = leadRepository(client, a);
    let contextCalls = 0;
    const context = async () => {
      contextCalls++;
      return { role: "comercial", repo };
    };
    const mutate = (values) => executeLeadMutation(context, form(values));
    const get = async (id) =>
      (await rows("select * from public.activities where id=$1", [id]))[0];
    const snapshot = (row) =>
      Object.fromEntries(
        [
          "id",
          "organization_id",
          "company_id",
          "title",
          "description",
          "assigned_to",
          "due_at",
          "created_at",
        ].map((k) => [
          k,
          row[k] instanceof Date ? row[k].toISOString() : row[k],
        ]),
      );
    for (const [user, role] of [
      [1, "administrador"],
      [5, "gestor"],
      [3, "comercial"],
    ]) {
      await asUser(user);
      const result = await executeLeadMutation(
        async () => ({ role, repo }),
        form({
          intent: "activity",
          company_id: ca,
          title: `Permitida ${role}`,
          description: "",
          due_at: "",
          assigned_to: "",
        }),
      );
      assert.equal(result.success, true, role);
    }
    await asUser(3);
    const input = {
      intent: "activity",
      company_id: ca,
      title: " Follow-up local ",
      description: " Descrição preservada ",
      due_at: "2026-11-09T10:30:45.123-03:00",
      assigned_to: uuid(3),
      organization_id: b,
      completed_at: "2000-01-01T00:00:00Z",
    };
    assert.equal((await mutate(input)).success, true);
    const original = (
      await rows(
        "select * from public.activities where title='Follow-up local'",
      )
    )[0];
    const id = original.id;
    assert.equal(original.organization_id, a);
    assert.equal(original.company_id, ca);
    assert.equal(original.completed_at, null);
    assert.equal(Number(original.row_version), 1);
    assert.equal(
      new Date(original.due_at).toISOString(),
      "2026-11-09T13:30:45.123Z",
    );
    const base = snapshot(original);
    const start = Date.now();
    assert.equal(
      (
        await mutate({
          intent: "complete",
          company_id: ca,
          id,
          row_version: 1,
          title: "Forjado",
          description: "Forjada",
          due_at: "",
          assigned_to: uuid(2),
        })
      ).success,
      true,
    );
    let current = await get(id);
    assert.deepEqual(snapshot(current), base);
    assert.equal(Number(current.row_version), 2);
    assert.ok(
      new Date(current.completed_at).getTime() >= start &&
        new Date(current.completed_at).getTime() <= Date.now(),
    );
    const completed = new Date(current.completed_at).toISOString();
    assert.notEqual(
      (await mutate({ intent: "reopen", company_id: ca, id, row_version: 1 }))
        .success,
      true,
    );
    assert.equal(
      new Date((await get(id)).completed_at).toISOString(),
      completed,
    );
    assert.equal(
      (
        await mutate({
          intent: "reopen",
          company_id: ca,
          id,
          row_version: 2,
          title: "Forjado",
        })
      ).success,
      true,
    );
    current = await get(id);
    assert.equal(current.completed_at, null);
    assert.equal(Number(current.row_version), 3);
    assert.deepEqual(snapshot(current), base);
    const edit = {
      ...input,
      id,
      row_version: 3,
      title: "Título editado",
      description: "Descrição editada",
      due_at: "2026-11-10T11:45:30.321-03:00",
      assigned_to: uuid(1),
    };
    assert.equal((await mutate(edit)).success, true);
    current = await get(id);
    assert.equal(current.title, edit.title);
    assert.equal(current.description, edit.description);
    assert.equal(current.assigned_to, uuid(1));
    assert.equal(
      new Date(current.due_at).toISOString(),
      "2026-11-10T14:45:30.321Z",
    );
    assert.equal(Number(current.row_version), 4);
    assert.notEqual(
      (await mutate({ ...edit, title: "Sobrescrita antiga" })).success,
      true,
    );
    assert.equal((await get(id)).title, edit.title);
    assert.equal(
      (await mutate({ intent: "complete", company_id: ca, id, row_version: 4 }))
        .success,
      true,
    );
    const completedAgain = new Date((await get(id)).completed_at).toISOString();
    assert.equal(
      (
        await mutate({
          ...edit,
          row_version: 5,
          title: "Edição concluída",
          completed_at: "",
        })
      ).success,
      true,
    );
    current = await get(id);
    assert.equal(new Date(current.completed_at).toISOString(), completedAgain);
    assert.equal(Number(current.row_version), 6);
    const editedSnapshot = snapshot(current);
    assert.equal(
      (await mutate({ intent: "reopen", company_id: ca, id, row_version: 6 }))
        .success,
      true,
    );
    current = await get(id);
    assert.equal(current.completed_at, null);
    assert.deepEqual(snapshot(current), editedSnapshot);
    assert.equal(Number(current.row_version), 7);
    for (const version of ["", 0, -1, 1.2, "inválida"])
      assert.notEqual(
        (
          await mutate({
            intent: "complete",
            company_id: ca,
            id,
            row_version: version,
          })
        ).success,
        true,
      );
    for (const intent of ["complete", "reopen", "activity"])
      assert.notEqual(
        (await mutate({ ...edit, intent, company_id: ca2, row_version: 7 }))
          .success,
        true,
      );
    assert.equal(Number((await get(id)).row_version), 7);
    for (const assignee of [uuid(2), uuid(6), uuid(4)])
      assert.notEqual(
        (await mutate({ ...input, assigned_to: assignee })).success,
        true,
      );
    assert.notEqual((await mutate({ ...input, company_id: cb })).success, true);
    assert.notEqual(
      (await mutate({ ...input, id: "inválido", row_version: 7 })).success,
      true,
    );
    assert.notEqual(
      (await mutate({ ...input, title: " ", due_at: "inválido" })).success,
      true,
    );
    assert.equal(
      (await rows("select id from public.activities where id=$1", [id])).length,
      1,
    );
    assert.ok(contextCalls > 10);

    await asUser(2);
    assert.equal(await get(id), undefined);
    assert.equal(
      (
        await rows(
          "update public.activities set completed_at=now() where id=$1 returning id",
          [id],
        )
      ).length,
      0,
    );
    await assert.rejects(
      db.query(
        "insert into public.activities(organization_id,company_id,title) values($1,$2,'Ataque')",
        [a, ca],
      ),
    );
    const otherRepo = leadRepository(client, b);
    for (const intent of ["complete", "reopen", "activity"])
      assert.notEqual(
        (
          await executeLeadMutation(
            async () => ({ role: "administrador", repo: otherRepo }),
            form({ ...edit, intent, row_version: 7 }),
          )
        ).success,
        true,
      );

    await asUser(4);
    for (const intent of ["activity", "complete", "reopen"])
      assert.match(
        (
          await executeLeadMutation(
            async () => ({ role: "operacional", repo }),
            form({ ...input, intent, id, row_version: 7 }),
          )
        ).message,
        /permissão/,
      );
    assert.equal(await get(id), undefined);
    assert.equal(
      (
        await rows(
          "update public.activities set completed_at=null where id=$1 returning id",
          [id],
        )
      ).length,
      0,
    );
    await assert.rejects(
      db.query(
        "insert into public.activities(organization_id,company_id,assigned_to,title) values($1,$2,$3,'Ataque operacional')",
        [a, ca, uuid(4)],
      ),
    );
    await db.query(
      "insert into public.activities(organization_id,assigned_to,title) values($1,$2,'Operacional sem vínculo comercial')",
      [a, uuid(4)],
    );
    assert.equal((await rows("select id from public.activities")).length, 1);
    await asUser(0);
    await assert.rejects(db.query("select * from public.activities"));
    await assert.rejects(
      executeLeadMutation(async () => {
        throw new Error("Sem sessão");
      }, form(input)),
      /Sem sessão/,
    );
    await asUser(1);
    await db.query("select public.change_member($1,$2,'comercial',false)", [
      a,
      uuid(3),
    ]);
    await asUser(3);
    assert.notEqual(
      (await mutate({ ...input, id, row_version: 7 })).success,
      true,
    );
    assert.equal((await rows("select id from public.activities")).length, 0);
  } finally {
    await db.close();
  }
});
