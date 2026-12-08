import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");
const proposal = await read(
  "supabase/proposed-migrations/202611090001_digital_diagnostics.sql",
);
const preflight = await read(
  "supabase/review/05_digital_diagnostics_preflight_readonly.sql",
);
const postflight = await read(
  "supabase/review/06_digital_diagnostics_postflight_readonly.sql",
);
const constraintsDetails = await read(
  "supabase/review/07_digital_dependencies_constraints_readonly.sql",
);
const defaultsDetails = await read(
  "supabase/review/08_digital_default_privileges_readonly.sql",
);
const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

for (const autoExpose of [true, false])
  test(`Diagnóstico Digital: integridade, pontuação e acesso (exposição automática ${autoExpose})`, async (t) => {
    const db = new PGlite();
    const query = async (sql, args = []) => (await db.query(sql, args)).rows;
    const scalar = async (sql, args = []) =>
      Object.values((await query(sql, args))[0])[0];
    const asUser = async (n) => {
      await db.exec("reset role");
      await query("select set_config('request.jwt.claim.sub',$1,false)", [
        n ? uuid(n) : "",
      ]);
      await db.exec(n ? "set role authenticated" : "set role anon");
    };
    const mutate = (org, id, version, action, payload = {}) =>
      scalar("select public.mutate_digital_diagnostic($1,$2,$3,$4,$5::jsonb)", [
        org,
        id,
        version,
        action,
        JSON.stringify(payload),
      ]);
    const readonly = async (script) => {
      await db.exec("begin read only");
      try {
        return await query(script);
      } finally {
        await db.exec("rollback");
      }
    };
    try {
      await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
        create schema auth; create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz);
        create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
        grant usage on schema auth to anon,authenticated; grant execute on function auth.uid() to anon,authenticated;
        alter default privileges in schema public grant all on tables to anon,authenticated,service_role;
        alter default privileges in schema public grant execute on functions to anon,authenticated,service_role;`);
      for (const path of [
        "supabase/migrations/202611030001_core.sql",
        "supabase/migrations/202611030002_access.sql",
        "supabase/proposed-migrations/202611040001_leads.sql",
      ]) {
        await db.exec(await read(path));
        if (path.endsWith("202611030002_access.sql")) {
          const incomplete = await readonly(preflight);
          assert.ok(incomplete[2].resultado.some((x) => !x.present));
          await assert.rejects(db.exec(proposal));
          await db.exec("rollback");
          assert.equal(
            await scalar("select to_regclass('public.digital_diagnostics')"),
            null,
          );
        }
      }
      for (let n = 1; n <= 7; n++)
        await query("insert into auth.users values($1,$2,now())", [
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
      await query(
        "insert into public.organization_members(organization_id,user_id,role,active) values($1,$2,'comercial',true),($1,$3,'operacional',true),($1,$4,'gestor',true),($1,$5,'comercial',false),($1,$6,'comercial',true)",
        [a, uuid(3), uuid(4), uuid(5), uuid(6), uuid(7)],
      );
      const ca = await scalar(
        "insert into public.companies(organization_id,name) values($1,'Fixture A') returning id",
        [a],
      );
      const cb = await scalar(
        "insert into public.companies(organization_id,name) values($1,'Fixture B') returning id",
        [b],
      );
      const baseline = await query(
        "select schemaname,tablename,policyname,qual,with_check from pg_policies order by 1,2,3",
      );
      const existingFunctions = await query(
        "select n.nspname,p.proname,pg_get_functiondef(p.oid) as definition,p.proacl from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in ('public','private','auth') order by 1,2",
      );
      const oldTables = await query(
        "select n.nspname,c.relname,c.relacl,c.relrowsecurity from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname in ('public','auth') and c.relkind='r' order by 1,2",
      );
      const oldTriggers = await query(
        "select n.nspname,c.relname,t.tgname,pg_get_triggerdef(t.oid) as definition from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace where not t.tgisinternal and n.nspname in ('public','auth') order by 1,2,3",
      );
      // Um grant default para papel adicional, herdado pelos papeis da API,
      // nao desaparece apenas com REVOKE dos nomes anon/authenticated/service_role.
      await db.exec(`create role digital_extra_acl;
        grant digital_extra_acl to anon,authenticated,service_role;
        alter default privileges in schema public grant all on tables to digital_extra_acl;
        alter default privileges in schema public grant execute on functions to digital_extra_acl;
        alter default privileges in schema private grant execute on functions to digital_extra_acl;`);
      if (!autoExpose)
        await db.exec(`alter default privileges in schema public revoke all on tables from anon,authenticated,service_role;
        alter default privileges in schema public revoke execute on functions from anon,authenticated,service_role;`);
      const before = await readonly(preflight);
      assert.equal(before.length, 9);
      assert.deepEqual(before[3].resultado, []);
      assert.deepEqual(before[4].resultado, []);
      assert.ok(before[2].resultado.every((c) => c.present));
      const constraintResult = await readonly(constraintsDetails);
      assert.equal(constraintResult.length, 1);
      assert.equal(constraintResult[0].resultado.constraint_count, 7);
      assert.ok(
        constraintResult[0].resultado.constraints.some(
          (c) =>
            c.table_name === "companies" &&
            ["p", "u"].includes(c.constraint_type) &&
            c.columns.map((x) => x.name).join(",") === "organization_id,id" &&
            c.supporting_index_unique &&
            c.supporting_index_valid,
        ),
      );
      assert.ok(
        constraintResult[0].resultado.constraints.some(
          (c) =>
            c.table_name === "organization_members" &&
            c.constraint_type === "p" &&
            c.columns.map((x) => x.name).join(",") ===
              "organization_id,user_id",
        ),
      );
      const defaultResult = await readonly(defaultsDetails);
      assert.equal(defaultResult.length, 1);
      assert.equal(
        defaultResult[0].resultado.authenticated_private_usage,
        true,
      );
      assert.equal(defaultResult[0].resultado.anon_private_usage, false);
      assert.ok(
        defaultResult[0].resultado.default_privileges.some((d) =>
          d.grants.some((g) => g.grantee === "digital_extra_acl"),
        ),
      );
      assert.equal(defaultResult[0].resultado.api_roles.length, 3);
      const oldDefaults = await query(
        "select d.defaclrole,d.defaclnamespace,d.defaclobjtype,d.defaclacl from pg_default_acl d order by 1,2,3",
      );
      await db.exec(proposal);
      assert.deepEqual(
        await query(
          "select d.defaclrole,d.defaclnamespace,d.defaclobjtype,d.defaclacl from pg_default_acl d order by 1,2,3",
        ),
        oldDefaults,
      );
      const after = await readonly(postflight);
      assert.equal(after.length, 7);
      assert.equal(after[0].resultado.length, 8);
      assert.equal(after[1].resultado[0].criteria, 20);
      assert.equal(after[1].resultado[0].advertising, 2);
      assert.equal(after[1].resultado[0].categories, 4);
      assert.equal(after[3].resultado.length, 8);
      assert.equal(after[4].resultado.length, 8);
      assert.ok(
        after[0].resultado.every(
          (x) =>
            x.rls &&
            x.authenticated_select &&
            !x.anon_select &&
            !x.authenticated_insert &&
            !x.authenticated_update &&
            !x.authenticated_delete &&
            !x.authenticated_truncate &&
            !x.service_insert &&
            x.unexpected_acl_entries === 0,
        ),
      );
      assert.ok(
        after[2].resultado.every(
          (x) =>
            !x.anon_execute &&
            !x.service_execute &&
            x.unexpected_acl_entries === 0 &&
            x.authenticated_execute ===
              (x.name === "mutate_digital_diagnostic"),
        ),
      );
      assert.equal(after[2].resultado.filter((x) => x.definer).length, 1);
      assert.equal(after[2].resultado.length, 6);
      assert.equal(after[5].resultado.owned_sequences, 0);
      assert.equal(
        await scalar(
          "select has_table_privilege('digital_extra_acl','public.digital_diagnostics','TRUNCATE')",
        ),
        false,
      );
      assert.equal(
        await scalar(
          "select has_function_privilege('digital_extra_acl','public.mutate_digital_diagnostic(uuid,uuid,bigint,text,jsonb)','EXECUTE')",
        ),
        false,
      );
      assert.equal(
        await scalar(
          "select has_function_privilege('digital_extra_acl','private.digital_score(uuid)','EXECUTE')",
        ),
        false,
      );
      assert.ok(
        after[2].resultado.every((x) => x.config?.includes('search_path=""')),
      );
      assert.deepEqual(
        await query(
          "select schemaname,tablename,policyname,qual,with_check from pg_policies where tablename not like 'digital_%' order by 1,2,3",
        ),
        baseline,
      );
      const newFunctions = await query(
        "select n.nspname,p.proname,pg_get_functiondef(p.oid) as definition,p.proacl from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in ('public','private','auth') and p.proname not like 'digital_%' and p.proname<>'mutate_digital_diagnostic' order by 1,2",
      );
      assert.deepEqual(newFunctions, existingFunctions);
      assert.deepEqual(
        await query(
          "select n.nspname,c.relname,c.relacl,c.relrowsecurity from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname in ('public','auth') and c.relkind='r' and c.relname not like 'digital_%' order by 1,2",
        ),
        oldTables,
      );
      assert.deepEqual(
        await query(
          "select n.nspname,c.relname,t.tgname,pg_get_triggerdef(t.oid) as definition from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace where not t.tgisinternal and n.nspname in ('public','auth') and c.relname not like 'digital_%' order by 1,2,3",
        ),
        oldTriggers,
      );
      const criteria = await query(
        "select code,category,weight from public.digital_rubric_criteria where kind='score' order by position",
      );
      assert.deepEqual(
        criteria.map((x) => x.code),
        ["GBP", "SOC", "WEB", "POS"].flatMap((prefix) =>
          Array.from({ length: 5 }, (_, i) => `${prefix}-0${i + 1}`),
        ),
      );
      assert.ok(criteria.every((x) => Number(x.weight) === 1));
      assert.equal(
        await scalar(
          "select count(*) from public.audit_events where action like 'digital.%'",
        ),
        0,
      );

      await t.test(
        "catálogo publicado imutável e sem escrita direta",
        async () => {
          await assert.rejects(
            db.exec(
              "update public.digital_rubric_criteria set weight=50 where code='GBP-01'",
            ),
          );
          await assert.rejects(
            db.exec(
              "update public.digital_rubric_versions set published=false",
            ),
          );
          await assert.rejects(
            db.exec(
              "insert into public.digital_rubric_criteria select rubric_version,'EXTRA',kind,category,question,score_0,score_1,score_2,not_evaluated_when,not_applicable_when,evidence_guidance,weight,99 from public.digital_rubric_criteria limit 1",
            ),
          );
          await asUser(3);
          assert.equal(
            await scalar("select count(*) from public.digital_rubric_criteria"),
            22,
          );
          await assert.rejects(
            db.exec("update public.digital_rubric_criteria set weight=10"),
          );
          await assert.rejects(
            db.exec("truncate public.digital_diagnostic_ads"),
            (e) => e.code === "42501",
          );
          await assert.rejects(
            db.exec(
              "insert into public.digital_diagnostics(organization_id,company_id,rubric_version,title,company_snapshot) values('" +
                a +
                "','" +
                ca +
                "','1.0','Forjado','{}')",
            ),
          );
          await assert.rejects(
            db.exec("select private.digital_score(gen_random_uuid())"),
          );
        },
      );

      let draft;
      await t.test(
        "rascunho rápido cria contexto, 20 pendências, dois anúncios e preserva empresa",
        async () => {
          draft = await mutate(a, null, null, "create", {
            company_id: ca,
            title: "Diagnóstico local",
          });
          assert.equal(draft.row_version, 1);
          assert.equal(draft.status, "draft");
          assert.equal(draft.score, null);
          assert.equal(
            await scalar(
              "select count(*) from public.digital_diagnostic_observations where diagnostic_id=$1 and evaluation='not_evaluated' and score is null",
              [draft.id],
            ),
            20,
          );
          assert.equal(
            await scalar(
              "select count(*) from public.digital_diagnostic_ads where diagnostic_id=$1",
              [draft.id],
            ),
            2,
          );
          await assert.rejects(mutate(a, draft.id, 1, "finalize"));
          await assert.rejects(
            mutate(a, null, null, "create", { company_id: cb }),
          );
          await assert.rejects(
            mutate(a, null, null, "create", {
              company_id: ca,
              created_by: uuid(1),
            }),
          );
          await assert.rejects(
            mutate(a, draft.id, 1, "save", { company_id: cb }),
          );
          await assert.rejects(
            mutate(a, draft.id, 1, "save", {
              score_snapshot: { overall: 100 },
            }),
          );
        },
      );

      const now = new Date().toISOString();
      const values = [
        2, 1, 2, 1, 1, 2, 1, 2, 1, 1, 2, 1, 1, 1, 0, 2, 1, 2, 1, 1,
      ];
      const complete = {
        commercial_summary: "Síntese de evidências exclusivamente locais.",
        channels: ["google", "social", "web"].map((channel) => ({
          channel,
          presence: "present",
          evidence: "Canal confirmado no fixture",
          observed_at: now,
        })),
        observations: criteria.map((c, i) => ({
          code: c.code,
          evaluation: "scored",
          score: values[i],
          observed_value: "Observação sintética",
          evidence: `E${i + 1}: fixture local`,
          observed_at: now,
        })),
        ads: ["meta", "google"].map((platform) => ({
          platform,
          status: "inconclusive",
          advertiser_query: "Fixture",
          region: "BR",
          filters: "Todos; identidade incerta",
          evidence: "Consulta sintética",
          limitation: "Fixture inconclusivo",
          observed_at: now,
        })),
      };
      const finding = {
        problem: "Link incorreto observado",
        recommendation: "Conferir e corrigir destino",
        basis_note: "Evidência E2",
        service_kind: "google_profile",
        commercial_priority: "medium",
        priority_reason: "Problema observado; interesse desconhecido",
        basis_codes: ["GBP-02"],
        proposed_title: "Sugestão não enviada",
      };

      await t.test(
        "validação, fundamentação, prioridade e rollback atômico",
        async () => {
          const invalids = [
            { reference_at: "2026-11-09T10:30" },
            { observations: [{ ...complete.observations[0], score: 3 }] },
            {
              observations: [
                {
                  ...complete.observations[0],
                  evaluation: "not_evaluated",
                  score: 0,
                },
              ],
            },
            {
              observations: [
                {
                  ...complete.observations[0],
                  evaluation: "not_applicable",
                  score: null,
                  justification: "",
                },
              ],
            },
            {
              observations: [
                { ...complete.observations[0], code: "ADS-META-01" },
              ],
            },
            {
              observations: [
                {
                  ...complete.observations[0],
                  source_url: "javascript:alert(1)",
                },
              ],
            },
            {
              observations: [
                { ...complete.observations[0], source_url: "https:///" },
              ],
            },
            {
              observations: [
                {
                  ...complete.observations[0],
                  observed_at: "2026-11-09T10:30",
                },
              ],
            },
            {
              observations: [
                {
                  ...complete.observations[0],
                  observed_at: "2026-02-30T10:30:00Z",
                },
              ],
            },
            {
              observations: [
                {
                  ...complete.observations[0],
                  observed_at: "2026-11-09T24:30:00Z",
                },
              ],
            },
            {
              observations: [
                { ...complete.observations[0], organization_id: b },
              ],
            },
            {
              observations: [
                complete.observations[0],
                complete.observations[0],
              ],
            },
            {
              observations: [
                {
                  code: "WEB-01",
                  evaluation: "not_applicable",
                  score: null,
                  justification: "Tentativa indevida",
                  evidence: "Fixture",
                  observed_at: now,
                },
              ],
            },
            { findings: [{ ...finding, basis_codes: [] }] },
            { ads: [{ ...complete.ads[0], limitation: "" }] },
          ];
          for (const bad of invalids)
            await assert.rejects(mutate(a, draft.id, 1, "save", bad));
          assert.equal(
            await scalar(
              "select row_version from public.digital_diagnostics where id=$1",
              [draft.id],
            ),
            1,
          );
          await assert.rejects(
            mutate(a, draft.id, 1, "save", {
              ...complete,
              findings: [{ ...finding, commercial_priority: "high" }],
            }),
          );
          assert.equal(
            await scalar(
              "select count(*) from public.digital_diagnostic_observations where diagnostic_id=$1 and evaluation='scored'",
              [draft.id],
            ),
            0,
          );
          const saved = await mutate(a, draft.id, 1, "save", {
            ...complete,
            findings: [finding],
          });
          assert.equal(saved.row_version, 2);
          // Uma escrita manual privilegiada em rascunho nao pode introduzir
          // conclusao sem vinculos e depois obter finalizacao pela RPC.
          await db.exec("reset role");
          const unfounded = await scalar(
            "insert into public.digital_diagnostic_findings(organization_id,diagnostic_id,problem,recommendation,basis_note,service_kind,commercial_priority,priority_reason) values($1,$2,'Fixture','Fixture','Fixture','site','medium','Fixture') returning id",
            [a, draft.id],
          );
          await asUser(3);
          await assert.rejects(mutate(a, draft.id, 2, "finalize"));
          await db.exec("reset role");
          await query(
            "delete from public.digital_diagnostic_findings where id=$1",
            [unfounded],
          );
          await asUser(3);
          await assert.rejects(
            mutate(a, draft.id, 2, "save", {
              observations: [{ code: "GBP-02", evaluation: "not_evaluated" }],
            }),
          );
          await assert.rejects(
            mutate(a, draft.id, 2, "save", {
              findings: [{ ...finding, proposed_owner_id: uuid(2) }],
            }),
          );
          await assert.rejects(
            mutate(a, draft.id, 2, "save", {
              findings: [
                { ...finding, budget_status: "unknown", budget_amount: 100 },
              ],
            }),
          );
        },
      );

      await t.test(
        "autoria, tenant, perfis, ausência de sessão e membros inativos",
        async () => {
          for (const user of [2, 4, 6, 7]) {
            await asUser(user);
            await assert.rejects(
              mutate(a, draft.id, 2, "save", { title: "Ataque" }),
            );
            await assert.rejects(mutate(a, draft.id, 2, "finalize"));
            if ([2, 4, 6].includes(user))
              assert.equal(
                await scalar(
                  "select count(*) from public.digital_diagnostics where id=$1",
                  [draft.id],
                ),
                0,
              );
          }
          await asUser(4);
          assert.equal(
            await scalar("select count(*) from public.digital_rubric_criteria"),
            0,
          );
          await asUser(0);
          await assert.rejects(mutate(a, draft.id, 2, "save"));
          await assert.rejects(
            db.exec("select * from public.digital_diagnostics"),
          );
          await asUser(3);
          await assert.rejects(
            mutate(a, draft.id, 2, "archive", {
              archive_reason: "Não permitido",
            }),
          );
          await asUser(5);
          const saved = await mutate(a, draft.id, 2, "save", {
            title: "Revisado pelo gestor",
          });
          assert.equal(saved.row_version, 3);
        },
      );

      let finished;
      await t.test(
        "pontuação oficial da ficha 65, concorrência otimista e anúncios inconclusivos",
        async () => {
          await asUser(3);
          await assert.rejects(
            mutate(a, draft.id, 2, "save", { title: "Versão antiga" }),
          );
          finished = await mutate(a, draft.id, 3, "finalize");
          assert.equal(finished.row_version, 4);
          assert.equal(finished.score.overall, 65);
          assert.equal(finished.score.evaluated, 20);
          assert.deepEqual(
            Object.fromEntries(
              Object.entries(finished.score.categories).map(([k, v]) => [
                k,
                v.score,
              ]),
            ),
            { google: 70, social: 70, web: 50, positioning: 70 },
          );
          await assert.rejects(mutate(a, draft.id, 3, "finalize"));
          await assert.rejects(
            mutate(a, draft.id, 4, "save", { title: "Não alterar" }),
          );
          await asUser(1);
          await assert.rejects(
            mutate(a, draft.id, 4, "save", {
              title: "Admin também não altera",
            }),
          );
        },
      );

      await t.test(
        "imutabilidade no banco e arquivamento sem alterar conteúdo",
        async () => {
          await db.exec("reset role");
          for (const sql of [
            "update public.digital_diagnostics set commercial_summary='Forjado' where id=$1",
            "delete from public.digital_diagnostics where id=$1",
            "update public.digital_diagnostic_observations set score=2 where diagnostic_id=$1",
            "delete from public.digital_diagnostic_ads where diagnostic_id=$1",
            "update public.digital_diagnostic_findings set problem='Forjado' where diagnostic_id=$1",
            "delete from public.digital_finding_basis where diagnostic_id=$1",
          ])
            await assert.rejects(query(sql, [draft.id]));
          await asUser(1);
          await assert.rejects(mutate(a, draft.id, 4, "archive", {}));
          const archived = await mutate(a, draft.id, 4, "archive", {
            archive_reason: "Preservar histórico",
          });
          assert.equal(archived.row_version, 5);
          assert.equal(
            await scalar(
              "select score_snapshot->>'overall' from public.digital_diagnostics where id=$1",
              [draft.id],
            ),
            "65.00",
          );
          await assert.rejects(mutate(a, draft.id, 5, "save", {}));
        },
      );

      await t.test(
        "múltiplas análises, canal ausente, NA e denominadores",
        async () => {
          await asUser(3);
          const next = await mutate(a, null, null, "create", {
            company_id: ca,
            previous_diagnostic_id: draft.id,
          });
          const absent = structuredClone(complete);
          absent.channels.find((x) => x.channel === "web").presence = "absent";
          absent.observations = absent.observations.map((o) =>
            o.code.startsWith("WEB-")
              ? o.code === "WEB-01"
                ? { ...o, score: 0 }
                : {
                    ...o,
                    evaluation: "not_applicable",
                    score: null,
                    justification: "Página ausente confirmada",
                  }
              : o,
          );
          const saved = await mutate(a, next.id, 1, "save", absent);
          const result = await mutate(
            a,
            next.id,
            saved.row_version,
            "finalize",
          );
          assert.equal(result.score.categories.web.score, 0);
          assert.equal(result.score.excluded, 4);
          assert.equal(result.score.overall, 52.5);
          assert.equal(
            await scalar(
              "select count(*) from public.digital_diagnostics where company_id=$1",
              [ca],
            ),
            2,
          );
          await asUser(2);
          await assert.rejects(
            mutate(b, null, null, "create", {
              company_id: cb,
              previous_diagnostic_id: draft.id,
            }),
          );
          await asUser(1);
          const na = await mutate(a, null, null, "create", { company_id: ca });
          const excluded = structuredClone(complete);
          excluded.channels.find((x) => x.channel === "google").presence =
            "not_applicable";
          excluded.observations = excluded.observations.map((o) =>
            o.code.startsWith("GBP-")
              ? {
                  ...o,
                  evaluation: "not_applicable",
                  score: null,
                  justification: "Negócio sem atuação local no fixture",
                }
              : o,
          );
          const r = await mutate(a, na.id, 1, "save", excluded);
          const f = await mutate(a, na.id, r.row_version, "finalize");
          assert.equal(f.score.categories.google.score, null);
          assert.equal(f.score.overall, 63.33);
        },
      );

      await t.test(
        "finalização atômica, notas independentes de anúncios e prioridade",
        async () => {
          await asUser(1);
          const first = await mutate(a, null, null, "create", {
            company_id: ca,
          });
          await assert.rejects(
            mutate(a, first.id, 1, "finalize", {
              ...complete,
              commercial_summary: "",
            }),
          );
          const altered = structuredClone(complete);
          altered.ads = altered.ads.map((x) => ({
            ...x,
            status: "not_found_in_scope",
          }));
          altered.findings = [
            {
              ...finding,
              commercial_priority: "high",
              interest: "yes",
              qualification_source: "Interesse confirmado no fixture",
              budget_status: "known",
              budget_amount: 1000,
              proposed_owner_id: uuid(3),
            },
          ];
          const f = await mutate(a, first.id, 1, "finalize", altered);
          assert.equal(f.row_version, 2);
          assert.equal(f.score.overall, 65);
          assert.equal(
            await scalar(
              "select count(*) from public.digital_diagnostic_findings where diagnostic_id=$1 and commercial_priority='high' and pipeline_status='not_sent' and currency='BRL'",
              [first.id],
            ),
            1,
          );
          const second = await mutate(a, null, null, "create", {
            company_id: ca,
          });
          const contradiction = structuredClone(complete);
          contradiction.channels.find((x) => x.channel === "web").presence =
            "absent";
          await assert.rejects(
            mutate(a, second.id, 1, "finalize", contradiction),
          );
          await assert.rejects(
            mutate(a, null, null, "create", {
              company_id: ca,
              previous_diagnostic_id: second.id,
            }),
          );
          assert.equal(
            await scalar(
              "select row_version from public.digital_diagnostics where id=$1",
              [second.id],
            ),
            1,
          );
        },
      );

      await t.test(
        "duas requisições com a mesma versão não sobrescrevem dados",
        async () => {
          await asUser(3);
          const d = await mutate(a, null, null, "create", { company_id: ca });
          // PGlite serializa as consultas; não substitui teste MVCC com conexões hospedadas.
          const outcomes = await Promise.allSettled([
            mutate(a, d.id, 1, "save", { title: "Primeira" }),
            mutate(a, d.id, 1, "save", { title: "Segunda" }),
          ]);
          assert.equal(
            outcomes.filter((x) => x.status === "fulfilled").length,
            1,
          );
          assert.equal(
            outcomes.filter((x) => x.status === "rejected").length,
            1,
          );
          assert.equal(
            await scalar(
              "select row_version from public.digital_diagnostics where id=$1",
              [d.id],
            ),
            2,
          );
        },
      );

      await t.test(
        "RLS de todos os filhos e desativação de membro são respeitadas",
        async () => {
          for (const user of [2, 4, 6]) {
            await asUser(user);
            for (const table of [
              "digital_diagnostic_channels",
              "digital_diagnostic_observations",
              "digital_diagnostic_ads",
              "digital_diagnostic_findings",
              "digital_finding_basis",
            ])
              assert.equal(
                await scalar(
                  `select count(*) from public.${table} where organization_id=$1`,
                  [a],
                ),
                0,
              );
            if ([4, 6].includes(user))
              await assert.rejects(
                mutate(a, null, null, "create", { company_id: ca }),
              );
          }
          await asUser(1);
          await query("select public.change_member($1,$2,'comercial',false)", [
            a,
            uuid(3),
          ]);
          await asUser(3);
          await assert.rejects(
            mutate(a, null, null, "create", { company_id: ca }),
          );
          assert.equal(
            await scalar(
              "select count(*) from public.digital_diagnostics where organization_id=$1",
              [a],
            ),
            0,
          );
          await asUser(1);
          await query("select public.change_member($1,$2,'comercial',true)", [
            a,
            uuid(3),
          ]);
          await db.exec("reset role");
          await query(
            "update public.companies set archived_at=now() where id=$1",
            [ca],
          );
          await asUser(3);
          await assert.rejects(
            mutate(a, null, null, "create", { company_id: ca }),
          );
        },
      );
      await db.exec("reset role");
      const verified = await readonly(postflight);
      assert.equal(verified[5].resultado.official_total_mismatches, 0);
      assert.equal(verified[5].resultado.unfounded_findings, 0);
      assert.equal(verified[5].resultado.finalized_pending, 0);
      assert.equal(await scalar("select count(*) from public.deals"), 0);
      assert.equal(await scalar("select count(*) from public.activities"), 0);
      assert.ok(
        await scalar(
          "select count(*)>0 from public.audit_events where action='digital.finalize'",
        ),
      );
    } finally {
      await db.close();
    }
  });
